import hashlib
import re

from fastapi import Header, HTTPException, Response
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

from app.config import settings

# SQLite needs check_same_thread=False to work with FastAPI's threaded
# request handling; Postgres (and most other real databases) don't use
# or accept that argument at all, so we only pass it when actually
# running against SQLite (local development / no DATABASE_URL set).
connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}

engine = create_engine(settings.database_url, connect_args=connect_args)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db(response: Response, authorization: str = Header(default=""), x_session: str = Header(default="", max_length=128)):
    # A browser holds the random bearer secret. Only its digest is persisted.
    if not re.fullmatch(r"Bearer [0-9a-f]{64}", authorization):
        raise HTTPException(401, "Refresh this page to start a private demo.")
    response.headers["Cache-Control"] = "private, no-store"
    demo_id = hashlib.sha256(authorization[7:].encode()).hexdigest()
    db = SessionLocal(info={"demo_id": demo_id, "session": x_session})
    try:
        yield db
    finally:
        db.close()
