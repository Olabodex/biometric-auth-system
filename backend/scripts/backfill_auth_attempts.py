"""Backfill auth_attempts from existing TransactionLog rows.

Transaction attempts were logged before auth_attempts existed, so the
recognition-rate panel would otherwise start empty despite real history.
This maps each historical TransactionLog to an AuthAttempt, inferring the
failure category from its free-text `reason`.

Only "transaction" attempts can be recovered — logins were never persisted,
so pre-existing login history is genuinely unavailable.

Idempotent: it aborts if any transaction-type attempts already exist, so
re-running can't double-count. Run from the backend directory:

    ./venv/Scripts/python.exe scripts/backfill_auth_attempts.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database import Base, SessionLocal, engine  # noqa: E402
from app.models.db_models import AuthAttempt, TransactionLog  # noqa: E402
from app.services.stats_service import (  # noqa: E402
    CAT_FACE_MISMATCH,
    CAT_INSUFFICIENT_BALANCE,
    CAT_LIVENESS_FAILED,
    CAT_ONCHAIN_REJECTED,
    FAILURE_CATEGORIES,
)


def categorise(reason: str, liveness_passed: bool) -> str:
    """Infer a stable category from a historical free-text reason."""
    text = (reason or "").lower()
    if not liveness_passed or "liveness" in text:
        return CAT_LIVENESS_FAILED
    if "face match failed" in text or "did not match the enrolled" in text:
        return CAT_FACE_MISMATCH
    if "insufficient" in text:
        return CAT_INSUFFICIENT_BALANCE
    # Remaining on-chain rejections, including the old combined
    # "hash mismatch or insufficient balance" message.
    return CAT_ONCHAIN_REJECTED


def main() -> None:
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        existing = (
            db.query(AuthAttempt)
            .filter(AuthAttempt.attempt_type == "transaction")
            .count()
        )
        if existing:
            print(f"Aborting: {existing} transaction attempt(s) already recorded.")
            return

        logs = db.query(TransactionLog).order_by(TransactionLog.created_at).all()
        if not logs:
            print("No TransactionLog rows to backfill.")
            return

        created = 0
        for log in logs:
            category = None if log.success else categorise(log.reason, log.liveness_passed)
            meta = FAILURE_CATEGORIES.get(category or "")
            db.add(
                AuthAttempt(
                    wallet_address=log.from_wallet,
                    attempt_type="transaction",
                    success=log.success,
                    failure_category=category,
                    is_biometric_failure=bool(meta and meta["biometric"]) if not log.success else False,
                    face_match_distance=log.face_match_distance,
                    # Historical rows predate threshold logging.
                    threshold=None,
                    # Preserve original timing rather than stamping "now".
                    created_at=log.created_at,
                )
            )
            created += 1

        db.commit()
        print(f"Backfilled {created} attempt(s) from TransactionLog.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
