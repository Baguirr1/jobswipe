"""Modal deployment for the JobSwipe swipe-fit FastAPI service, plus the nightly
per-user training run.

Deploy (from jobswipe/ml/):  modal deploy modal_serve.py
Library versions are pinned to the ones used to build pipeline.joblib, so the
deployed model computes exactly what the local one does.

Per-user models (build_pipeline.py --per-user) are retrained once a day at
4:00 a.m. Eastern, before the 5 a.m. job imports, and written to the
`jobswipe-user-models` Volume. The web endpoint reads that file and serves each
person their own model at GET /user-model. Training is slow-ish on Modal, so it
never runs per request.

One-time setup in the Modal workspace (read-only connection string, session pooler):
    modal secret create jobswipe-db DATABASE_URL=postgresql://...pooler.supabase.com:5432/postgres
    modal secret create jobswipe-supabase-public SUPABASE_URL=https://<ref>.supabase.co SUPABASE_ANON_KEY=<anon key>
Run the training once right away instead of waiting for 4 a.m.:
    modal run modal_serve.py::train_user_models
"""
import modal

app = modal.App("jobswipe-swipe-fit")

image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install(
        "scikit-learn==1.9.0",
        "numpy==2.4.6",
        "pandas==3.0.5",
        "joblib==1.5.3",
        "fastapi==0.141.1",
        "pydantic",
        "httpx==0.28.1",
        "psycopg[binary]==3.2.10",
    )
    .add_local_file("pipeline_def.py", "/root/pipeline_def.py")
    .add_local_file("pipeline.joblib", "/root/pipeline.joblib")
    .add_local_file("serve.py", "/root/serve.py")
    .add_local_file("build_pipeline.py", "/root/build_pipeline.py")
    .add_local_file("export_swipes.sql", "/root/export_swipes.sql")
)

user_models = modal.Volume.from_name("jobswipe-user-models", create_if_missing=True)
USER_MODELS_FILE = "/models/user_models.json"


@app.function(image=image, volumes={"/models": user_models},
              secrets=[modal.Secret.from_name("jobswipe-supabase-public")],
              env={"USER_MODELS_PATH": USER_MODELS_FILE})
@modal.asgi_app()
def fastapi_app():
    import serve

    # Pick up the nightly commit without restarting the container.
    serve.before_user_models_read = user_models.reload
    return serve.app


@app.function(image=image, volumes={"/models": user_models}, timeout=900,
              secrets=[modal.Secret.from_name("jobswipe-db")],
              schedule=modal.Cron("0 4 * * *", timezone="America/New_York"))
def train_user_models():
    import os

    from build_pipeline import fetch_rows, train_user_models as train, write_user_models

    payload = train(fetch_rows(os.environ["DATABASE_URL"]))
    write_user_models(payload, USER_MODELS_FILE)
    user_models.commit()
    print(payload["summary"])
    return payload["summary"]
