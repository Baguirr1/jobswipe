"""Fits the swipe-fit pipeline on exported JobSwipe swipes and saves a joblib bundle.

Usage (from jobswipe/):
    npx supabase db query --remote --read-only -f ml/export_swipes.sql > ml/data/swipes_raw.json
    python ml/build_pipeline.py                 # global model -> pipeline.joblib (/predict)
    python ml/build_pipeline.py --per-user      # one model per job seeker and per recruiter
    DATABASE_URL=... python ml/build_pipeline.py --per-user --from-db   # what Modal runs nightly

Per-user models (--per-user): every job seeker and every recruiter with enough swipes
gets their own copy of the same pipeline (JobFitFeatures -> StandardScaler ->
LogisticRegression), trained only on their own swipes. Each one is checked against
plain gte-small similarity on that person's most recent swipes (a time split, so
the model is always tested on swipes it never saw), and is switched on only if
it ranks them better (higher ROC AUC). Otherwise that person keeps gte-small
order until a later nightly run shows their model winning. The result is
user_models.json: plain numbers (scaler and coefficients) the app scores with,
so no pickle and no Modal call is needed per deck.
"""
import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.calibration import CalibratedClassifierCV
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score, brier_score_loss, f1_score, log_loss, roc_auc_score
from sklearn.model_selection import GroupKFold, StratifiedGroupKFold
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from pipeline_def import INPUT_COLUMNS, JobFitFeatures

HERE = Path(__file__).resolve().parent
DATA_PATH = HERE / "data" / "swipes_raw.json"
OUTPUT_PATH = HERE / "pipeline.joblib"
USER_MODELS_PATH = HERE / "data" / "user_models.json"
EXPORT_SQL = HERE / "export_swipes.sql"
SEED = 42


def load_rows(path=DATA_PATH):
    """Every exported row (both sides) as a DataFrame."""
    raw = json.loads(Path(path).read_text(encoding="utf-8"))
    rows = raw["rows"] if isinstance(raw, dict) else raw
    return _normalize(pd.DataFrame(rows))


def fetch_rows(database_url):
    """Run export_swipes.sql against the database (read-only), as the nightly job does."""
    import psycopg
    from psycopg.rows import dict_row

    with psycopg.connect(database_url, row_factory=dict_row) as conn:
        conn.execute("set transaction read only")
        rows = conn.execute(EXPORT_SQL.read_text(encoding="utf-8")).fetchall()
    return _normalize(pd.DataFrame(rows))


def _normalize(df):
    # Older exports have no source/side columns: every row is a seeker's legacy join.
    if "source" not in df:
        df["source"] = "legacy"
    if "side" not in df:
        df["side"] = "seeker"
    if "user_key" not in df:
        df["user_key"] = df["candidate_key"]
    return df


def load_data(events_only=False, df=None):
    df = load_rows() if df is None else df
    # The global /predict model is about job seekers' swipes only.
    df = df[df["side"] == "seeker"].reset_index(drop=True)
    print("Rows by source:", df["source"].value_counts().to_dict())
    if events_only:
        df = df[df["source"] == "event"].reset_index(drop=True)
        if df.empty:
            raise SystemExit("No point-in-time events exported yet; rerun without --events-only.")
    sources = df["source"].value_counts().to_dict()
    return df[INPUT_COLUMNS], df["swiped_right"].astype(int), df["candidate_key"], df.get("created_at"), sources


def build_pipeline():
    return Pipeline(
        steps=[
            # Salary and missing-similarity features stay off; see JobFitFeatures.
            ("job_fit", JobFitFeatures(include_salary=False, include_missing_flag=False)),
            ("scale", StandardScaler()),
            # Right swipes are rare (~1 in 5), so weight the classes evenly.
            # C=0.3: mild extra regularization for a 176-row dataset.
            ("classifier", LogisticRegression(class_weight="balanced", C=0.3, max_iter=1000)),
        ]
    )


def grouped_splits(X, y, users):
    """Require both labels on each side, without ever splitting a candidate."""
    count = min(5, users.nunique(), int(y.value_counts().min()))
    if count < 5:
        print(f"WARNING: using at most {count} group folds ({users.nunique()} users).")
    if y.nunique() != 2 or count < 2:
        raise ValueError("Need at least two users and enough labels for group-aware calibration.")
    for n in range(count, 1, -1):
        for cv in (StratifiedGroupKFold(n_splits=n, shuffle=True, random_state=SEED),
                   GroupKFold(n_splits=n)):
            splits = list(cv.split(X, y, groups=users))
            if all(y.iloc[a].nunique() == 2 and y.iloc[b].nunique() == 2 for a, b in splits):
                if n != 5 or isinstance(cv, GroupKFold):
                    print(f"WARNING: selected {type(cv).__name__} with {n} folds.")
                return splits
    raise ValueError("No group-disjoint folds with both labels; collect more candidates/labels.")


def fit_calibrated(X, y, users):
    # Explicit indices keep calibration group-aware on sklearn versions that do
    # not forward groups through CalibratedClassifierCV.fit().
    model = CalibratedClassifierCV(build_pipeline(), method="sigmoid",
                                   cv=grouped_splits(X, y, users), ensemble=False)
    return model.fit(X, y)


def metrics(y, probabilities):
    predictions = probabilities >= 0.5
    both = y.nunique() == 2
    return {
        "roc_auc": float(roc_auc_score(y, probabilities)) if both else None,
        "balanced_accuracy": float(balanced_accuracy_score(y, predictions)) if both else None,
        "f1": float(f1_score(y, predictions, zero_division=0)),
        "brier_score": float(brier_score_loss(y, probabilities)),
        "log_loss": float(log_loss(y, probabilities, labels=[0, 1])),
    }


def evaluate(X, y, users):
    results = []
    try:
        splits = grouped_splits(X, y, users)
    except ValueError as exc:
        print(f"WARNING: CV unavailable: {exc}")
        return {"status": "unavailable", "reason": str(exc)}
    for train, test in splits:
        try:
            model = fit_calibrated(X.iloc[train], y.iloc[train], users.iloc[train])
        except ValueError as exc:
            print(f"WARNING: nested CV unavailable: {exc}")
            return {"status": "unavailable", "reason": str(exc)}
        results.append(metrics(y.iloc[test], model.predict_proba(X.iloc[test])[:, 1]))
    return {"n_splits": len(results), **{
        name: {"mean": round(float(np.mean([r[name] for r in results])), 3),
               "std": round(float(np.std([r[name] for r in results])), 3)}
        for name in results[0]
    }}


def evaluate_time_holdout(X, y, users, created_at):
    if created_at is None:
        return {"status": "unavailable", "reason": "created_at absent"}
    times = pd.to_datetime(created_at, utc=True, errors="coerce")
    if times.isna().any() or len(X) < 2:
        return {"status": "unavailable", "reason": "missing/invalid timestamps or too few rows"}
    order = np.argsort(times.to_numpy(), kind="stable")
    cutoff = times.iloc[order[min(len(X) - 1, max(1, int(len(X) * 0.8)))]]
    # Keep equal timestamps together: no training event can postdate a test event.
    train = np.flatnonzero((times < cutoff).to_numpy())
    test = np.flatnonzero((times >= cutoff).to_numpy())
    if not len(train) or not len(test):
        return {"status": "unavailable", "reason": "no distinct timestamp boundary"}
    try:
        model = fit_calibrated(X.iloc[train], y.iloc[train], users.iloc[train])
    except ValueError as exc:
        return {"status": "unavailable", "reason": str(exc)}
    return {"n_train": len(train), "n_test": len(test), "cutoff": cutoff.isoformat(),
            "candidate_overlap": int(len(set(users.iloc[train]) & set(users.iloc[test]))),
            "metrics": metrics(y.iloc[test], model.predict_proba(X.iloc[test])[:, 1])}


# --- per-user models ----------------------------------------------------------------------

MIN_USER_SWIPES = 20   # fewer than this: too little to train and test one person's model
MIN_EACH_LABEL = 3     # right AND left swipes needed, overall
TEST_SHARE = 0.3       # the newest 30% of a person's swipes test their model...
MIN_TEST = 6           # ...and never fewer than 6
CHANCE_AUC = 0.5       # a model must also beat a coin flip, not just a weak gte-small
LOGISTIC, GTE_SMALL = "logistic", "gte_small"


def _auc(y, scores):
    return float(roc_auc_score(y, scores))


def export_params(pipeline):
    """The fitted pipeline as plain numbers: score = coef . (x - mean) / scale + intercept,
    with x computed by JobFitFeatures. The app (src/lib/swipeFit.ts) recomputes the
    same features and score, so serving needs neither sklearn nor Modal."""
    job_fit, scale = pipeline.named_steps["job_fit"], pipeline.named_steps["scale"]
    clf = pipeline.named_steps["classifier"]
    return {
        "feature_names": job_fit.get_feature_names_out().tolist(),
        "similarity_fill": float(job_fit.similarity_fill_),
        "mean": [float(v) for v in scale.mean_],
        "scale": [float(v) for v in scale.scale_],
        "coef": [float(v) for v in clf.coef_[0]],
        "intercept": float(clf.intercept_[0]),
    }


def evaluate_user(rows):
    """Train and test one person's model; decide whether it replaces gte-small for them.

    rows: that person's swipes (INPUT_COLUMNS + swiped_right + created_at).
    The newest swipes are held out, the model is fit on the earlier ones, and both
    rankers score the held-out swipes: the logistic model by its decision function,
    gte-small by the embedding similarity itself. The model is used only if its
    ROC AUC is strictly higher than gte-small's AND above 0.5 (chance); a tie, or a
    "win" over a gte-small that was itself worse than chance, keeps gte-small.
    """
    rows = rows.assign(_t=pd.to_datetime(rows["created_at"], utc=True, errors="coerce"))
    rows = rows.sort_values("_t", kind="stable").reset_index(drop=True)
    y = rows["swiped_right"].astype(int)
    n, n_right = len(rows), int(y.sum())
    out = {"n_swipes": n, "n_right": n_right, "active": GTE_SMALL,
           "auc_logistic": None, "auc_gte_small": None, "n_test": 0}

    if n < MIN_USER_SWIPES:
        out["reason"] = f"needs {MIN_USER_SWIPES} swipes to train ({n} so far)"
        return out
    if min(n_right, n - n_right) < MIN_EACH_LABEL:
        out["reason"] = f"needs at least {MIN_EACH_LABEL} likes and {MIN_EACH_LABEL} passes"
        return out

    n_test = max(MIN_TEST, int(round(n * TEST_SHARE)))
    train, test = rows.iloc[: n - n_test], rows.iloc[n - n_test:]
    y_train, y_test = y.iloc[: n - n_test], y.iloc[n - n_test:]
    out["n_test"] = int(n_test)
    if y_train.nunique() < 2 or y_test.nunique() < 2:
        out["reason"] = "recent swipes are all one direction, so the two can't be compared yet"
        return out

    model = build_pipeline().fit(train[INPUT_COLUMNS], y_train)
    logistic_scores = model.decision_function(test[INPUT_COLUMNS])
    # gte-small ranks by similarity; a missing one gets the same fill the model uses.
    fill = model.named_steps["job_fit"].similarity_fill_
    gte_scores = pd.to_numeric(test["embedding_similarity"], errors="coerce").fillna(fill)
    out["auc_logistic"] = round(_auc(y_test, logistic_scores), 4)
    out["auc_gte_small"] = round(_auc(y_test, gte_scores), 4)

    if out["auc_logistic"] <= CHANCE_AUC:
        out["reason"] = "your model isn't better than chance on your recent swipes yet"
    elif out["auc_logistic"] > out["auc_gte_small"]:
        out["active"] = LOGISTIC
        out["reason"] = "your model ranked your recent swipes better than gte-small"
        # Serve a model fit on all of this person's swipes, newest included.
        out["params"] = export_params(build_pipeline().fit(rows[INPUT_COLUMNS], y))
    else:
        out["reason"] = "your model isn't better than gte-small on your recent swipes yet"
    return out


def train_user_models(df):
    """One evaluated model per (side, user). Returns the user_models.json payload."""
    users, summary = {}, {}
    for (side, user_key), rows in df.groupby(["side", "user_key"], sort=True):
        result = evaluate_user(rows)
        users[f"{side}:{user_key}"] = {"side": side, **result}
        s = summary.setdefault(side, {"users": 0, LOGISTIC: 0, GTE_SMALL: 0})
        s["users"] += 1
        s[result["active"]] += 1
    return {
        "built_at": datetime.now(timezone.utc).isoformat(),
        "model": "per-user swipe-fit: JobFitFeatures -> StandardScaler -> LogisticRegression",
        "rule": "logistic is used only if its ROC AUC beats both gte-small similarity and "
                "0.5 (chance) on the person's newest swipes; otherwise gte-small",
        "settings": {"min_user_swipes": MIN_USER_SWIPES, "min_each_label": MIN_EACH_LABEL,
                     "test_share": TEST_SHARE, "min_test": MIN_TEST, "chance_auc": CHANCE_AUC},
        "summary": summary,
        "sklearn_version": sklearn.__version__,
        "users": users,
    }


def write_user_models(payload, path=USER_MODELS_PATH):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload, indent=1), encoding="utf-8")
    tmp.replace(path)  # readers never see a half-written file


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUTPUT_PATH,
                        help="Bundle destination (use a temporary path for local verification).")
    parser.add_argument("--events-only", action="store_true",
                        help="Train only on point-in-time swipe_events rows (drop legacy joins).")
    parser.add_argument("--per-user", action="store_true",
                        help="Train one model per job seeker and recruiter -> user_models.json.")
    parser.add_argument("--user-models-output", type=Path, default=USER_MODELS_PATH)
    parser.add_argument("--from-db", action="store_true",
                        help="Read swipes with export_swipes.sql over $DATABASE_URL instead of the JSON export.")
    args = parser.parse_args()

    if args.from_db:
        import os
        df = fetch_rows(os.environ["DATABASE_URL"])
    else:
        df = load_rows()

    if args.per_user:
        payload = train_user_models(df)
        write_user_models(payload, args.user_models_output)
        print(json.dumps(payload["summary"], indent=2))
        print(f"Saved {len(payload['users'])} per-user models to {args.user_models_output}")
        return

    X, y, users, created_at, sources = load_data(events_only=args.events_only, df=df)
    print(f"{len(X)} swipes from {users.nunique()} users; {int(y.sum())} right, {int((1 - y).sum())} left")

    cv_metrics = evaluate(X, y, users)
    print("Candidate-group CV (nested calibration):", cv_metrics)
    time_holdout = evaluate_time_holdout(X, y, users, created_at)
    print("Time holdout:", time_holdout)

    calibrated = fit_calibrated(X, y, users)
    pipeline = build_pipeline().fit(X, y)  # descriptive coefficients only

    feature_names = pipeline.named_steps["job_fit"].get_feature_names_out().tolist()
    coefs = pipeline.named_steps["classifier"].coef_[0]
    coefficients = {n: round(float(c), 4) for n, c in zip(feature_names, coefs)}
    print("Coefficients (standardized):", coefficients)

    # A couple of training rows, so /info shows a ready-made /predict body.
    # to_json turns NaN into null, so the examples are valid request bodies.
    picks = [int(np.argmax(y.values)), int(np.argmin(y.values))]  # one right, one left
    examples = json.loads(X.iloc[picks].to_json(orient="records"))

    metadata = {
        "model": "swipe-fit: P(candidate swipes right | profile, job)",
        "steps": [name for name, _ in pipeline.steps],
        "input_columns": INPUT_COLUMNS,
        "feature_names": feature_names,
        "similarity_fill": pipeline.named_steps["job_fit"].similarity_fill_,
        "coefficients": coefficients,
        "cv_metrics": cv_metrics,
        "time_holdout": time_holdout,
        "calibrated": True,
        "calibration_method": "sigmoid",
        "rows_by_source": {k: int(v) for k, v in sources.items()},
        "n_train": int(len(X)),
        "n_right": int(y.sum()),
        "n_users": int(users.nunique()),
        "built_at": datetime.now(timezone.utc).isoformat(),
        "sklearn_version": sklearn.__version__,
    }

    joblib.dump({"pipeline": calibrated, "metadata": metadata, "examples": examples}, args.output)
    print(f"Saved pipeline bundle to {args.output}")


if __name__ == "__main__":
    main()
