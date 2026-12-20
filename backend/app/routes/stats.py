"""Recognition-rate statistics endpoint.

Read-only aggregation over the auth_attempts table. All arithmetic lives in
services/stats_service.py; this module only handles request scoping.
"""

from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.models.db_models import AuthAttempt
from app.grants import require_session
from app.database import get_db
from app.models.schemas import StatsResponse
from app.services.stats_service import compute_stats

router = APIRouter(prefix="/api/stats", tags=["statistics"])


@router.get("/recent/{wallet}")
def recent(wallet: str, db: Session = Depends(get_db)):
    require_session(db, wallet)
    rows = db.query(AuthAttempt).filter_by(wallet_address=wallet).order_by(AuthAttempt.created_at.desc()).limit(10)
    return [{"type": row.attempt_type, "success": row.success, "category": row.failure_category,
             "distance": row.face_match_distance, "threshold": row.threshold,
             "time": row.created_at.isoformat() + "Z"} for row in rows]


@router.get("", response_model=StatsResponse)
def get_stats(wallet_address: Optional[str] = None, db: Session = Depends(get_db)):
    if wallet_address is not None:
        require_session(db, wallet_address)
    system = compute_stats(db)
    user = compute_stats(db, wallet_address=wallet_address) if wallet_address else None
    return StatsResponse(system=system, user=user)
