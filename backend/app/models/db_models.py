import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, Float, Integer, LargeBinary, String, UniqueConstraint

from app.database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


class User(Base):
    """Off-chain user profile metadata.

    IMPORTANT: No raw biometric data is ever stored here. This table only
    holds: the user's wallet address, a display name/email for the demo UI,
    and a pointer to the off-chain (mock-IPFS) location of their *encrypted*
    biometric template. The hash of that encrypted template is what's
    actually stored on-chain (see BiometricAuth.sol registerUser()).
    """

    # Unscoped legacy profiles stay in users and cannot be claimed by a visitor.
    __tablename__ = "demo_users"
    __table_args__ = (UniqueConstraint("demo_id", "email"),)
    demo_id = Column(String(64), nullable=False, index=True)

    id = Column(String, primary_key=True, default=_uuid)
    full_name = Column(String, nullable=False)
    email = Column(String, nullable=False)
    wallet_address = Column(String, unique=True, nullable=False, index=True)
    template_uri = Column(String, nullable=True)  # mock-ipfs://<cid> pointer
    template_hash = Column(String, nullable=True)  # cached copy of on-chain hash (hex)
    is_registered_onchain = Column(Boolean, default=False)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))


class TransactionLog(Base):
    """Off-chain mirror of transaction attempts, for the dashboard/analytics.

    The on-chain contract is the source of truth for whether a transaction
    actually succeeded; this table exists so the frontend can quickly query
    history and so we can log richer context (e.g. face-match confidence
    score, liveness check result) that doesn't belong on-chain.
    """

    __tablename__ = "transaction_logs"

    id = Column(String, primary_key=True, default=_uuid)
    from_wallet = Column(String, nullable=False, index=True)
    to_wallet = Column(String, nullable=False)
    amount = Column(Float, nullable=False)
    success = Column(Boolean, nullable=False)
    reason = Column(String, nullable=True)  # populated on failure
    face_match_distance = Column(Float, nullable=True)
    liveness_passed = Column(Boolean, nullable=True)
    tx_hash = Column(String, nullable=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))


class AuthAttempt(Base):
    """Every biometric authentication attempt, for recognition-rate stats.

    This is the evaluation dataset behind the dashboard's recognition-rate
    figure (see services/stats_service.py). TransactionLog deliberately
    doesn't serve this purpose: it only covers transactions, so dashboard
    logins — the bulk of real authentication events — would be invisible.

    The key field is `failure_category`, a STABLE enum-like slug. Free-text
    `reason` strings embed distances and thresholds, so grouping by them
    would produce one bucket per attempt and no usable breakdown.

    Biometric vs non-biometric matters for the arithmetic: only failures
    where the biometric system itself misjudged should count against the
    recognition rate. An insufficient-balance rejection is a wallet
    problem — the face was recognised correctly — so it is recorded here
    but excluded from the rate's denominator.
    """

    __tablename__ = "auth_attempts"

    id = Column(String, primary_key=True, default=_uuid)
    wallet_address = Column(String, nullable=False, index=True)
    # "login" (routes/verify.py) or "transaction" (routes/transaction.py)
    attempt_type = Column(String, nullable=False, index=True)
    success = Column(Boolean, nullable=False, index=True)
    # None on success; one of stats_service.FAILURE_CATEGORIES otherwise.
    failure_category = Column(String, nullable=True, index=True)
    # True when the failure reflects biometric judgement (match/liveness);
    # False for wallet/chain errors. Always False for successes.
    is_biometric_failure = Column(Boolean, nullable=False, default=False)
    face_match_distance = Column(Float, nullable=True)
    threshold = Column(Float, nullable=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))


class Expiry(Base):
    """Only profiles explicitly enrolled as temporary receive an expiry."""
    __tablename__ = "demo_expiry"
    wallet = Column(String(42), primary_key=True)
    expires = Column(DateTime, index=True, nullable=False)


class BlobObject(Base):
    """DB-backed replacement for local-disk mock-IPFS storage.

    Hosting platforms with ephemeral/non-persistent filesystems (e.g.
    Render's free tier) wipe local files on every restart or redeploy, so
    storing encrypted biometric templates as plain files on disk (the
    original local-development approach) would silently lose all
    enrolled users' templates in production. This table gives the same
    content-addressed "mock-IPFS" behavior (see services/ipfs_service.py)
    but persists in the same database as everything else, which on
    Render's free Postgres tier survives restarts/redeploys normally.
    """

    __tablename__ = "blob_objects"

    cid = Column(String, primary_key=True)  # content-addressed id (sha256 of data)
    data = Column(LargeBinary, nullable=False)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))
