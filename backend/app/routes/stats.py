"""Recognition-rate statistics endpoint.

Read-only aggregation over the auth_attempts table. All arithmetic lives in
services/stats_service.py; this module only handles request scoping.
"""

from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.demo import require_profile
from app.database import get_db
from app.models.schemas import StatsResponse
from app.services.stats_service import compute_stats

router = APIRouter(prefix="/api/stats", tags=["statistics"])


@router.get("", response_model=StatsResponse)
def get_stats(wallet_address: Optional[str] = None, db: Session = Depends(get_db)):
    if wallet_address is not None:
        require_profile(db, wallet_address)
    system = compute_stats(db)
    user = compute_stats(db, wallet_address=wallet_address) if wallet_address else None
    return StatsResponse(system=system, user=user)
