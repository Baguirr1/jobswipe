"""Tests for per-user swipe-fit models (build_pipeline.py --per-user and GET /user-model).

From jobswipe/:  python -m pytest ml/tests -q
Regenerate the app parity fixture after changing JobFitFeatures:
    REGENERATE_PARITY=1 python -m pytest ml/tests -q -k parity
"""
import json
import os
import random
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

ML = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ML))

from build_pipeline import (  # noqa: E402
    GTE_SMALL, LOGISTIC, MIN_USER_SWIPES, build_pipeline, evaluate_user, export_params,
    load_data, train_user_models, write_user_models,
)
from pipeline_def import INPUT_COLUMNS, JobFitFeatures  # noqa: E402

FIXTURE = ML.parent / "tests" / "fixtures" / "swipe_fit_parity.json"


def swipe(i, right, *, sim=0.88, skills=("sql",), job_skills=("sql",), title="Data Analyst",
          job_title="Data Analyst", remote=False, side="seeker", user="u1"):
    return {
        "target_title": title, "candidate_skills": list(skills), "target_salary_min": None,
        "target_salary_max": None, "job_title": job_title, "job_skills": list(job_skills),
        "is_remote": remote, "job_salary_min": None, "job_salary_max": None,
        "embedding_similarity": sim, "swiped_right": int(right),
        "created_at": f"2026-11-{1 + i // 24:02d}T{i % 24:02d}:00:00Z",
        "source": "event", "side": side, "user_key": user, "candidate_key": user,
    }


def frame(rows):
    return pd.DataFrame(rows)


def skills_driven_user(n=40, seed=0, **kw):
    """Likes jobs that list SQL; similarity is pure noise, so gte-small can't tell."""
    rng = random.Random(seed)
    rows = []
    for i in range(n):
        has_sql = rng.random() < 0.5
        rows.append(swipe(i, has_sql, sim=rng.uniform(0.82, 0.94),
                          skills=("sql", "python"),
                          job_skills=("sql", "excel") if has_sql else ("photoshop",), **kw))
    return rows


def similarity_driven_user(n=40, seed=1):
    """Likes exactly the most similar jobs: gte-small is already perfect."""
    rng = random.Random(seed)
    rows = []
    for i in range(n):
        sim = rng.uniform(0.80, 0.96)
        rows.append(swipe(i, sim > 0.88, sim=sim, job_skills=rng.choice([("sql",), ("excel",)])))
    return rows


# --- per-user decision -----------------------------------------------------------------


def test_too_few_swipes_stays_on_gte_small():
    out = evaluate_user(frame(skills_driven_user(n=MIN_USER_SWIPES - 1)))
    assert out["active"] == GTE_SMALL
    assert f"({MIN_USER_SWIPES - 1} so far)" in out["reason"]
    assert "params" not in out


def test_needs_both_likes_and_passes():
    rows = [swipe(i, True) for i in range(30)]
    out = evaluate_user(frame(rows))
    assert out["active"] == GTE_SMALL and "likes" in out["reason"]


def test_one_direction_recent_swipes_cannot_be_compared():
    rows = [swipe(i, i % 2 == 0) for i in range(20)] + [swipe(20 + i, False) for i in range(10)]
    out = evaluate_user(frame(rows))
    assert out["active"] == GTE_SMALL and "one direction" in out["reason"]


def test_model_that_beats_gte_small_is_switched_on():
    out = evaluate_user(frame(skills_driven_user()))
    assert out["active"] == LOGISTIC
    assert out["auc_logistic"] > out["auc_gte_small"]
    assert out["n_test"] == 12  # newest 30% of 40
    assert set(out["params"]) == {"feature_names", "similarity_fill", "mean", "scale",
                                  "coef", "intercept"}


def test_model_that_only_ties_gte_small_is_not_used():
    out = evaluate_user(frame(similarity_driven_user()))
    assert out["auc_gte_small"] == 1.0
    assert out["active"] == GTE_SMALL  # a tie is not "better"
    assert "params" not in out


def test_beating_a_worse_than_chance_gte_small_is_not_enough(monkeypatch):
    """0.45 beats gte-small's 0.30, but it's still worse than a coin flip."""
    import build_pipeline

    scores = iter([0.45, 0.30])  # _auc is called for the model first, then gte-small
    monkeypatch.setattr(build_pipeline, "_auc", lambda y, s: next(scores))
    out = evaluate_user(frame(skills_driven_user()))
    assert (out["auc_logistic"], out["auc_gte_small"]) == (0.45, 0.30)
    assert out["active"] == GTE_SMALL and "chance" in out["reason"]
    assert "params" not in out


def test_exactly_chance_is_not_enough(monkeypatch):
    import build_pipeline

    scores = iter([0.5, 0.2])
    monkeypatch.setattr(build_pipeline, "_auc", lambda y, s: next(scores))
    assert evaluate_user(frame(skills_driven_user()))["active"] == GTE_SMALL


def test_test_swipes_are_the_newest_ones():
    """The model is tested only on swipes made after everything it trained on."""
    rows = skills_driven_user()
    random.Random(3).shuffle(rows)  # arrival order must not matter
    a = evaluate_user(frame(rows))
    b = evaluate_user(frame(skills_driven_user()))
    assert (a["auc_logistic"], a["auc_gte_small"]) == (b["auc_logistic"], b["auc_gte_small"])


def test_exported_numbers_reproduce_the_pipeline_score():
    df = frame(skills_driven_user())
    pipe = build_pipeline().fit(df[INPUT_COLUMNS], df["swiped_right"])
    p = export_params(pipe)
    # All 9 features, then pick the ones the model uses by name, as the app does.
    full = JobFitFeatures(include_salary=True, include_missing_flag=True)
    full.similarity_fill_ = p["similarity_fill"]
    X = full.transform(df[INPUT_COLUMNS])
    cols = [ALL_FEATURES.index(n) for n in p["feature_names"]]
    manual = ((X[:, cols] - p["mean"]) / p["scale"]) @ np.array(p["coef"]) + p["intercept"]
    assert np.allclose(manual, pipe.decision_function(df[INPUT_COLUMNS]))


def test_seekers_and_recruiters_get_separate_models():
    rows = (skills_driven_user(user="aaaa1111")
            + skills_driven_user(seed=5, side="recruiter", user="bbbb2222")
            + skills_driven_user(n=5, user="cccc3333"))
    payload = train_user_models(frame(rows))
    assert set(payload["users"]) == {"seeker:aaaa1111", "recruiter:bbbb2222", "seeker:cccc3333"}
    assert payload["summary"]["seeker"] == {"users": 2, LOGISTIC: 1, GTE_SMALL: 1}
    assert payload["summary"]["recruiter"]["users"] == 1


def test_global_model_still_trains_on_seeker_swipes_only():
    rows = skills_driven_user() + skills_driven_user(seed=5, side="recruiter", user="r1")
    X, y, users, created_at, sources = load_data(df=frame(rows))
    assert len(X) == 40


# --- API ----------------------------------------------------------------------------------


@pytest.fixture
def client(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    import serve

    path = tmp_path / "user_models.json"
    monkeypatch.setattr(serve, "USER_MODELS_PATH", path)
    monkeypatch.setattr(serve, "_user_models", {"checked": 0.0, "mtime": None, "data": None})
    serve.app.dependency_overrides[serve.current_user_id] = lambda: "user-123"
    yield TestClient(serve.app), path, serve
    serve.app.dependency_overrides.clear()


def test_user_model_before_any_nightly_run(client):
    c, _, _ = client
    r = c.get("/user-model", params={"side": "seeker"})
    assert r.status_code == 200 and r.json()["active"] == GTE_SMALL


def test_user_model_returns_only_the_callers_record(client):
    c, path, serve = client
    key = serve.user_key("user-123")
    payload = train_user_models(frame(skills_driven_user(user=key)
                                      + skills_driven_user(seed=9, user="someone")))
    write_user_models(payload, path)
    data = c.get("/user-model", params={"side": "seeker"}).json()
    assert data["active"] == LOGISTIC and "params" in data
    assert data["n_swipes"] == 40 and data["built_at"]
    # Same person, other side: nothing trained there.
    other = c.get("/user-model", params={"side": "recruiter"}).json()
    assert other["active"] == GTE_SMALL


def test_user_model_requires_a_login():
    from fastapi.testclient import TestClient

    import serve

    serve.app.dependency_overrides.clear()
    assert TestClient(serve.app).get("/user-model", params={"side": "seeker"}).status_code == 401


def test_user_key_matches_the_sql_export():
    import serve

    # Postgres: select left(md5('00000000-0000-0000-0000-000000000000'), 8) -> 9f89c84a
    assert serve.user_key("00000000-0000-0000-0000-000000000000") == "9f89c84a"


# --- app parity fixture -------------------------------------------------------------------

PARITY_PAIRS = [
    {"target_title": "Senior Data Analyst II", "candidate_skills": [" SQL ", "Python", "Power  BI"],
     "target_salary_min": 70000, "target_salary_max": None, "job_title": "Data Analyst Intern",
     "job_skills": ["sql", "excel", "power bi"], "is_remote": True, "job_salary_min": 60000,
     "job_salary_max": 90000, "embedding_similarity": 0.913},
    {"target_title": None, "candidate_skills": [], "target_salary_min": None,
     "target_salary_max": None, "job_title": "Registered Nurse", "job_skills": [],
     "is_remote": False, "job_salary_min": None, "job_salary_max": None,
     "embedding_similarity": None},
    {"target_title": "C# / .NET Developer", "candidate_skills": ["C#", "SQL"],
     "target_salary_min": None, "target_salary_max": 120000, "job_title": "Lead .NET Engineer (Remote)",
     "job_skills": ["C#", "Azure"], "is_remote": False, "job_salary_min": 0,
     "job_salary_max": None, "embedding_similarity": 0.80},
]
ALL_FEATURES = ["skill_coverage", "skills_matched", "has_job_skills", "title_overlap",
                "log_salary_ratio", "salary_known", "embedding_similarity",
                "similarity_missing", "is_remote"]


def build_parity_fixture():
    df = frame(skills_driven_user())
    pipe = build_pipeline().fit(df[INPUT_COLUMNS], df["swiped_right"])
    params = export_params(pipe)
    pairs = pd.DataFrame(PARITY_PAIRS)[INPUT_COLUMNS]
    full = JobFitFeatures(include_salary=True, include_missing_flag=True)
    full.similarity_fill_ = params["similarity_fill"]
    feats = full.transform(pairs)
    return {
        "note": "Generated by ml/tests/test_user_models.py; checked by tests/swipe-fit.test.mjs",
        "params": params,
        "pairs": PARITY_PAIRS,
        "features": [dict(zip(ALL_FEATURES, map(float, row))) for row in feats],
        "scores": [float(s) for s in pipe.decision_function(pairs)],
    }


def test_parity_fixture_is_current():
    fresh = build_parity_fixture()
    if os.environ.get("REGENERATE_PARITY") or not FIXTURE.exists():
        FIXTURE.parent.mkdir(parents=True, exist_ok=True)
        FIXTURE.write_text(json.dumps(fresh, indent=1))
    stored = json.loads(FIXTURE.read_text())
    for a, b in zip(stored["features"], fresh["features"], strict=True):
        assert a == pytest.approx(b)
    assert stored["scores"] == pytest.approx(fresh["scores"])
