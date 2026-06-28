from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.db_models import User
from app.models.schemas import UserProfile

router = APIRouter(prefix="/api/users", tags=["users"])


@router.get("", response_model=list[UserProfile])
def list_users(db: Session = Depends(get_db)):
    """Lists registered users — used by the frontend to populate a
    'send to' recipient picker in the demo. In a production system this
    would never expose a full user list; acceptable here since this is an
    academic prototype demonstrating the auth flow, not a public product."""
    return db.query(User).all()


@router.get("/{wallet_address}", response_model=UserProfile)
def get_user(wallet_address: str, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.wallet_address == wallet_address).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    return user
