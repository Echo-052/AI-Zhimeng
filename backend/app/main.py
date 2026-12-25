from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .api.routes import router
from .core.config import settings
from .core.database import Base, engine
from .models import entities  # noqa: F401

Path(settings.storage_dir).resolve().mkdir(parents=True, exist_ok=True)
Path(settings.database_url.replace("sqlite:///", "")).parent.mkdir(parents=True, exist_ok=True) if settings.database_url.startswith("sqlite:///") else None
Base.metadata.create_all(bind=engine)

app = FastAPI(title="AI织梦 API", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=[settings.frontend_origin, "http://127.0.0.1:5173"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
app.include_router(router)


@app.get("/")
def root():
    return {"name":"AI织梦 API","docs":"/docs","status":"ok"}
