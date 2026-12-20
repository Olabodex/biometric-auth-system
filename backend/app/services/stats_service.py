"""Recognition-rate statistics over logged biometric attempts.

This module is the single source of truth for how the system's accuracy is
computed and reported. It exists so the arithmetic lives in one auditable
place rather than being spread across route handlers or, worse, recomputed
in the frontend.

THE FORMULA
-----------
Let N be the number of *biometrically decisive* attempts and F the number
that failed for a biometric reason. Then:

    rejection_rate  = F / N * 100
    recognition_rate = (N - F) / N * 100 = 100 - rejection_rate

Worked example (1000 attempts, 3 biometric rejections):

    rejection_rate   = 3 / 1000 * 100   = 0.3%
    recognition_rate = 997 / 1000 * 100 = 99.7%

Note that `3 / 1000 * 100` gives the REJECTION rate (0.3%), not the
recognition rate. The recognition rate is its complement. Both are
reported so the relationship is explicit and independently checkable.

WHAT COUNTS IN N
----------------
Only attempts where the biometric system made the call. Attempts rejected
for non-biometric reasons (insufficient balance, RPC failure) are excluded
from N entirely: the face was recognised correctly, so counting them as
recognition failures would understate accuracy. They are still reported,
under `non_biometric_rejections`, so no attempt is silently dropped and
the totals always reconcile:

    total_attempts = successful + biometric_failures + non_biometric_rejections
"""

from typing import Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.demo import profiles
from app.models.db_models import User
from app.models.db_models import AuthAttempt

# Stable slugs. Free-text reasons embed float distances, so grouping by
# them yields one bucket per attempt; these give a fixed breakdown.
CAT_FACE_MISMATCH = "face_mismatch"
CAT_LIVENESS_FAILED = "liveness_failed"
CAT_INSUFFICIENT_BALANCE = "insufficient_balance"
CAT_ONCHAIN_REJECTED = "onchain_rejected"
CAT_SYSTEM_ERROR = "system_error"

# Human-readable labels and whether each category reflects biometric
# judgement. `biometric=True` categories are the only ones counted
# against the recognition rate.
FAILURE_CATEGORIES: dict[str, dict] = {
    CAT_FACE_MISMATCH: {
        "label": "Face did not match enrolled template",
        "biometric": True,
        "explanation": (
            "The presented face's Euclidean distance from the enrolled "
            "128-d descriptor exceeded the match threshold."
        ),
    },
    CAT_LIVENESS_FAILED: {
        "label": "Liveness check failed (spoofing / replay)",
        "biometric": True,
        "explanation": (
            "No live blink was detected, indicating a photo or video "
            "replay rather than a live subject."
        ),
    },
    CAT_INSUFFICIENT_BALANCE: {
        "label": "Insufficient balance",
        "biometric": False,
        "explanation": (
            "Biometrics passed; the smart contract rejected the transfer "
            "because the sender's on-chain balance was too low."
        ),
    },
    CAT_ONCHAIN_REJECTED: {
        "label": "Rejected on-chain (hash mismatch)",
        "biometric": False,
        "explanation": (
            "The contract's stored template hash did not match the hash "
            "presented by the backend."
        ),
    },
    CAT_SYSTEM_ERROR: {
        "label": "System / network error",
        "biometric": False,
        "explanation": "An RPC, database, or unexpected backend error occurred.",
    },
}


def _round(value: float) -> float:
    """Two decimals — enough for 99.7%-style figures without false precision."""
    return round(value + 0.0, 2)


def compute_stats(db: Session, wallet_address: Optional[str] = None) -> dict:
    """Aggregate recognition statistics.

    Passing `wallet_address` scopes to a single user; omitting it gives the
    system-wide figure. Aggregation runs in SQL rather than by loading rows
    into Python, so this stays cheap as the attempt log grows.
    """
    wallets = profiles(db).with_entities(User.wallet_address)
    q = db.query(AuthAttempt).filter(AuthAttempt.wallet_address.in_(wallets))
    if wallet_address:
        q = q.filter(AuthAttempt.wallet_address == wallet_address)

    total = q.count()
    successful = q.filter(AuthAttempt.success.is_(True)).count()
    biometric_failures = q.filter(
        AuthAttempt.success.is_(False),
        AuthAttempt.is_biometric_failure.is_(True),
    ).count()
    non_biometric = q.filter(
        AuthAttempt.success.is_(False),
        AuthAttempt.is_biometric_failure.is_(False),
    ).count()

    # The denominator: biometrically decisive attempts only.
    decisive = successful + biometric_failures

    if decisive > 0:
        recognition_rate = _round(successful / decisive * 100)
        rejection_rate = _round(biometric_failures / decisive * 100)
    else:
        # No attempts yet. 0.0 (not 100.0) avoids implying a perfect
        # system on an empty dataset; `has_data` lets the UI say so.
        recognition_rate = 0.0
        rejection_rate = 0.0

    # Per-category counts in one grouped query.
    rows = (
        q.filter(AuthAttempt.success.is_(False))
        .with_entities(AuthAttempt.failure_category, func.count(AuthAttempt.id))
        .group_by(AuthAttempt.failure_category)
        .all()
    )
    counts = {cat: n for cat, n in rows if cat}

    breakdown = []
    for slug, meta in FAILURE_CATEGORIES.items():
        count = counts.get(slug, 0)
        if count == 0:
            continue
        breakdown.append({
            "category": slug,
            "label": meta["label"],
            "explanation": meta["explanation"],
            "is_biometric": meta["biometric"],
            "count": count,
            # Share of all attempts, so the column sums to 100% with the
            # success share — not a share of failures only.
            "percentage_of_total": _round(count / total * 100) if total else 0.0,
        })
    breakdown.sort(key=lambda r: r["count"], reverse=True)

    # Any category slug not in FAILURE_CATEGORIES (e.g. written by an older
    # build) would vanish from the breakdown above; surface it rather than
    # letting the numbers quietly fail to add up.
    unknown = sum(n for slug, n in counts.items() if slug not in FAILURE_CATEGORIES)
    if unknown:
        breakdown.append({
            "category": "other",
            "label": "Other / uncategorised",
            "explanation": "Recorded before failure categories were introduced.",
            "is_biometric": False,
            "count": unknown,
            "percentage_of_total": _round(unknown / total * 100) if total else 0.0,
        })

    by_type = dict(
        q.with_entities(AuthAttempt.attempt_type, func.count(AuthAttempt.id))
        .group_by(AuthAttempt.attempt_type)
        .all()
    )

    avg_distance = (
        q.filter(
            AuthAttempt.success.is_(True),
            AuthAttempt.face_match_distance.isnot(None),
        )
        .with_entities(func.avg(AuthAttempt.face_match_distance))
        .scalar()
    )

    return {
        "scope": wallet_address or "system",
        "has_data": total > 0,
        "total_attempts": total,
        "successful_attempts": successful,
        "failed_attempts": total - successful,
        "biometric_failures": biometric_failures,
        "non_biometric_rejections": non_biometric,
        "decisive_attempts": decisive,
        "recognition_rate": recognition_rate,
        "rejection_rate": rejection_rate,
        # Rendered in the UI so the figure is checkable, not just asserted.
        "formula": (
            f"({successful} / {decisive}) x 100 = {recognition_rate}%"
            if decisive
            else "No biometric attempts recorded yet."
        ),
        "rejection_formula": (
            f"({biometric_failures} / {decisive}) x 100 = {rejection_rate}%"
            if decisive
            else "No biometric attempts recorded yet."
        ),
        "login_attempts": by_type.get("login", 0),
        "transaction_attempts": by_type.get("transaction", 0),
        "average_match_distance": _round(avg_distance) if avg_distance is not None else None,
        "failure_breakdown": breakdown,
    }
