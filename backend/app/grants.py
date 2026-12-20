"""Short-lived, browser- and wallet-bound demo credentials."""
import hashlib
import secrets
import time

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import Column, Integer, String
from sqlalchemy.orm import Session

from app.database import Base, get_db
from app.demo import require_profile

router = APIRouter(prefix="/api")


class Grant(Base):
    __tablename__ = "demo_grants"
    digest = Column(String(64), primary_key=True)
    demo = Column(String(64), nullable=False)
    wallet = Column(String(42), nullable=False)
    purpose = Column(String, nullable=False)
    expires = Column(Integer, nullable=False, index=True)


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def issue(db, wallet, purpose="session"):
    token = secrets.token_hex(32)
    now = int(time.time())
    db.query(Grant).filter(Grant.expires <= now).delete(synchronize_session=False)
    db.add(Grant(digest=digest(token), demo=db.info["demo_id"], wallet=wallet,
                 purpose=purpose, expires=now + (1800 if purpose == "session" else 180)))
    db.commit()
    return token


def require_session(db, wallet):
    user = require_profile(db, wallet)
    grant = db.get(Grant, digest(db.info["session"]))
    if not grant or grant.demo != db.info["demo_id"] or grant.wallet != wallet or (
        grant.purpose != "session" or grant.expires <= time.time()
    ):
        raise HTTPException(401, "Please log in again to access your wallet.")
    return user


def consume(db, wallet, purpose, token):
    count = db.query(Grant).filter_by(
        digest=digest(token), demo=db.info["demo_id"], wallet=wallet, purpose=purpose
    ).filter(Grant.expires > int(time.time())).delete(synchronize_session=False)
    if count != 1:
        raise HTTPException(409, "Transfer details changed or expired. Start a new transfer.")
    db.commit()


@router.post("/logout")
def logout(db: Session = Depends(get_db)):
    db.query(Grant).filter_by(demo=db.info["demo_id"], digest=digest(db.info["session"])).delete()
    db.commit()
    return {"ok": True}
