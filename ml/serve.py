"""FastAPI service exposing the JobSwipe swipe-fit pipeline.

    GET  /health, /info      the global model (pipeline.joblib)
    POST /predict            global model probabilities for 1-100 pairs
    GET  /user-model?side=seeker|recruiter
                             the caller's own per-user model from the nightly run
                             (user_models.json), or which ranker to use and why.
                             Needs Authorization: Bearer <Supabase access token>.

The app fetches /user-model about once a day and scores decks on the device, so
a deck load never waits on this service.
"""
import hashlib
import json
import os
import time
from pathlib import Path
from typing import Callable, Optional

import joblib
import pandas as pd
from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

# Import required so joblib can unpickle the custom transformer.
from pipeline_def import INPUT_COLUMNS, JobFitFeatures  # noqa: F401

ARTIFACT_PATH = Path(__file__).resolve().parent / "pipeline.joblib"
USER_MODELS_PATH = Path(os.environ.get(
    "USER_MODELS_PATH", Path(__file__).resolve().parent / "data" / "user_models.json"))
USER_MODELS_TTL = 300  # seconds between checks for a newer nightly file
# modal_serve.py sets this to volume.reload so a running container sees the nightly file.
before_user_models_read: Optional[Callable[[], None]] = None

# Loaded exactly once, at import time.
try:
    _bundle = joblib.load(ARTIFACT_PATH)
    _load_error = None
except Exception as exc:  # noqa: BLE001 - want to capture any load failure
    _bundle = None
    _load_error = str(exc)

app = FastAPI(title="JobSwipe Swipe-Fit Service")

# Lets the Expo web build (Vercel, a different origin) call this API.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class Pair(BaseModel):
    """One candidate profile / job listing pair. Only fit-related fields: no PII."""

    target_title: Optional[str] = Field(None, max_length=200)
    candidate_skills: list[str] = Field(default_factory=list, max_length=100)
    target_salary_min: Optional[int] = Field(None, ge=0)
    target_salary_max: Optional[int] = Field(None, ge=0)
    job_title: str = Field(..., min_length=1, max_length=300)
    job_skills: list[str] = Field(default_factory=list, max_length=100)
    is_remote: bool = False
    job_salary_min: Optional[int] = Field(None, ge=0)
    job_salary_max: Optional[int] = Field(None, ge=0)
    embedding_similarity: Optional[float] = Field(None, ge=-1, le=1)


class PredictRequest(BaseModel):
    pairs: list[Pair] = Field(..., min_length=1, max_length=100)


def _get_bundle():
    if _bundle is None:
        raise HTTPException(status_code=503, detail=f"Model artifact unavailable: {_load_error}")
    return _bundle


@app.get("/health")
def health():
    return {"ok": _bundle is not None}


@app.get("/info")
def info():
    bundle = _get_bundle()
    per_user = load_user_models()
    return {"metadata": bundle["metadata"], "example_request": {"pairs": bundle["examples"]},
            # Counts only: how many people use their own model vs gte-small.
            "per_user": None if per_user is None else {
                "built_at": per_user.get("built_at"), "rule": per_user.get("rule"),
                "settings": per_user.get("settings"), "summary": per_user.get("summary")}}


_user_models = {"checked": 0.0, "mtime": None, "data": None}


def load_user_models():
    """user_models.json from the nightly run, re-read when it changes (checked every 5 min)."""
    now = time.monotonic()
    if _user_models["data"] is None or now - _user_models["checked"] > USER_MODELS_TTL:
        _user_models["checked"] = now
        try:
            if before_user_models_read:
                before_user_models_read()
            mtime = USER_MODELS_PATH.stat().st_mtime
            if mtime != _user_models["mtime"]:
                _user_models["data"] = json.loads(USER_MODELS_PATH.read_text(encoding="utf-8"))
                _user_models["mtime"] = mtime
        except FileNotFoundError:
            pass
        except Exception:  # noqa: BLE001 - keep serving the last good file
            pass
    return _user_models["data"]


def user_key(user_id: str) -> str:
    """Same key as export_swipes.sql: left(md5(id::text), 8)."""
    return hashlib.md5(user_id.encode()).hexdigest()[:8]


def current_user_id(authorization: Optional[str] = Header(None)) -> str:
    """The caller's Supabase user id, checked with Supabase Auth."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Sign in to load your model.")
    url, key = os.environ.get("SUPABASE_URL"), os.environ.get("SUPABASE_ANON_KEY")
    if not url or not key:
        raise HTTPException(503, "Per-user models aren't configured on this server.")
    import httpx

    try:
        r = httpx.get(f"{url}/auth/v1/user", timeout=8,
                      headers={"apikey": key, "Authorization": authorization})
    except httpx.HTTPError:
        raise HTTPException(502, "Couldn't reach the account service.")
    if r.status_code in (401, 403):
        raise HTTPException(401, "Your session expired. Sign in again.")
    if r.status_code != 200:
        raise HTTPException(502, "Couldn't check your session.")
    return r.json()["id"]


@app.get("/user-model")
def user_model(side: str = Query(..., pattern="^(seeker|recruiter)$"),
               user_id: str = Depends(current_user_id)):
    data = load_user_models()
    if data is None:
        return {"active": "gte_small", "reason": "no nightly model run yet", "built_at": None}
    record = data["users"].get(f"{side}:{user_key(user_id)}")
    if record is None:
        return {"active": "gte_small", "reason": "no swipes in the last training run",
                "built_at": data.get("built_at")}
    return {**record, "built_at": data.get("built_at")}


@app.post("/predict")
def predict(request: PredictRequest):
    pipeline = _get_bundle()["pipeline"]
    frame = pd.DataFrame([p.model_dump() for p in request.pairs], columns=INPUT_COLUMNS)
    try:
        proba = pipeline.predict_proba(frame)[:, 1]
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=f"Prediction failed: {exc}")

    return {
        "predictions": [
            {"swipe_right_probability": float(p), "likely_right_swipe": bool(p >= 0.5)}
            for p in proba
        ]
    }
