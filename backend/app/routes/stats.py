"""Recognition-rate statistics endpoint.

Read-only aggregation over the auth_attempts table. All arithmetic lives in
services/stats_service.py; this module only handles request scoping.
"""

from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.schemas import StatsResponse
from app.services.stats_service import compute_stats

router = APIRouter(prefix="/api/stats", tags=["statistics"])


@router.get("", response_model=StatsResponse)
def get_stats(wallet_address: Optional[str] = None, db: Session = Depends(get_db)):
    """System-wide recognition statistics, plus per-user when a wallet is given.

    Both scopes are returned together so the dashboard can offer a
    system/mine toggle without a second round trip. The system figure is
    the one that answers "how accurate is this system" — a single user's
    handful of attempts is too small a sample to mean much.
    """
    system = compute_stats(db)
    user = compute_stats(db, wallet_address=wallet_address) if wallet_address else None
    return StatsResponse(system=system, user=user)
