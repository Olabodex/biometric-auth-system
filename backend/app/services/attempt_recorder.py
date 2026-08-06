"""Helper for writing AuthAttempt rows from route handlers.

Kept separate from stats_service (which reads) so the write path has one
obvious entry point and route handlers don't each re-derive whether a
failure category counts as biometric.
"""

from typing import Optional

from sqlalchemy.orm import Session

from app.models.db_models import AuthAttempt
from app.services.stats_service import FAILURE_CATEGORIES


def record_attempt(
    db: Session,
    *,
    wallet_address: str,
    attempt_type: str,
    success: bool,
    failure_category: Optional[str] = None,
    face_match_distance: Optional[float] = None,
    threshold: Optional[float] = None,
    commit: bool = True,
) -> None:
    """Log one biometric attempt.

    `is_biometric_failure` is derived from the category rather than passed
    in, so the classification can never drift between call sites.

    Stats logging must never break authentication itself, so a failure here
    is swallowed: a lost row skews a percentage, whereas a raised exception
    would deny a legitimate user. Callers inside a larger transaction can
    pass commit=False to join the enclosing commit.
    """
    meta = FAILURE_CATEGORIES.get(failure_category or "")
    is_biometric = bool(meta and meta["biometric"]) if not success else False

    attempt = AuthAttempt(
        wallet_address=wallet_address,
        attempt_type=attempt_type,
        success=success,
        failure_category=failure_category,
        is_biometric_failure=is_biometric,
        face_match_distance=face_match_distance,
        threshold=threshold,
    )
    try:
        db.add(attempt)
        if commit:
            db.commit()
    except Exception:
        if commit:
            db.rollback()
