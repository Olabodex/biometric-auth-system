"""Wallet access is scoped before any biometric, log or chain operation."""
from fastapi import HTTPException
from sqlalchemy.orm import Session

from datetime import datetime, timezone
from app.models.db_models import Expiry, User


def profiles(db: Session):
    expired = db.query(Expiry.wallet).filter(Expiry.expires <= datetime.now(timezone.utc))
    return db.query(User).filter(User.demo_id == db.info["demo_id"], ~User.wallet_address.in_(expired))


def require_profile(db: Session, wallet: str) -> User:
    user = profiles(db).filter(User.wallet_address == wallet).first()
    if not user:
        raise HTTPException(404, "Wallet is not registered in this demo.")
    return user
