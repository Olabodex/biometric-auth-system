"""Wallet access is scoped before any biometric, log or chain operation."""
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.db_models import User


def profiles(db: Session):
    return db.query(User).filter(User.demo_id == db.info["demo_id"])


def require_profile(db: Session, wallet: str) -> User:
    user = profiles(db).filter(User.wallet_address == wallet).first()
    if not user:
        raise HTTPException(404, "Wallet is not registered in this demo.")
    return user
