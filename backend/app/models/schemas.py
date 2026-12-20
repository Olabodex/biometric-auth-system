from datetime import datetime
from typing import Optional

from pydantic import BaseModel, EmailStr, Field


class RegisterRequest(BaseModel):
    temporary: bool = False
    full_name: str = Field(..., min_length=2, max_length=100)
    email: EmailStr
    wallet_address: str = Field(..., pattern=r"^0x[a-fA-F0-9]{40}$")
    face_descriptor: list[float] = Field(
        ..., description="128-d face embedding vector from face-api.js"
    )
    liveness_passed: bool = Field(
        ..., description="Result of client-side liveness check (e.g. blink detection)"
    )


class RegisterResponse(BaseModel):
    session_token: str
    user_id: str
    wallet_address: str
    template_uri: str
    template_hash: str
    tx_hash: str
    message: str


class VerifyRequest(BaseModel):
    wallet_address: str = Field(..., pattern=r"^0x[a-fA-F0-9]{40}$")
    face_descriptor: list[float]
    liveness_passed: bool


class VerifyResponse(BaseModel):
    session_token: Optional[str] = None
    matched: bool
    distance: float
    threshold: float
    message: str


class TransferIntent(BaseModel):
    from_wallet: str = Field(..., pattern=r"^0x[a-fA-F0-9]{40}$")
    to_wallet: str = Field(..., pattern=r"^0x[a-fA-F0-9]{40}$")
    amount: float = Field(..., ge=0.01, le=1000000, allow_inf_nan=False)


class TransactionRequest(TransferIntent):
    assertion: Optional[dict] = None
    intent: str = Field(default="", max_length=128)
    face_descriptor: list[float]
    liveness_passed: bool


class TransactionResponse(BaseModel):
    success: bool
    message: str
    tx_hash: Optional[str] = None
    # Block-explorer link for tx_hash. None on local chains (Hardhat), which
    # have no public explorer — the UI hides the link in that case.
    explorer_url: Optional[str] = None
    face_match_distance: Optional[float] = None
    new_balance: Optional[float] = None


class DepositRequest(BaseModel):
    wallet_address: str = Field(..., pattern=r"^0x[a-fA-F0-9]{40}$")
    amount: float = Field(..., ge=0.01, le=1000000, allow_inf_nan=False)


class BalanceResponse(BaseModel):
    passkey_enabled: bool = False
    wallet_address: str
    balance: float


class TransactionHistoryItem(BaseModel):
    to_wallet: str
    amount: float
    success: bool
    reason: Optional[str] = None
    tx_hash: Optional[str] = None
    explorer_url: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


class UserProfile(BaseModel):
    full_name: str
    email: str
    wallet_address: str
    is_registered_onchain: bool
    created_at: datetime

    class Config:
        from_attributes = True


class DeleteProfileRequest(BaseModel):
    """Deleting a profile requires a live biometric match, so the payload is
    the same evidence a login needs — the account owner must be present."""

    wallet_address: str = Field(..., pattern=r"^0x[a-fA-F0-9]{40}$")
    face_descriptor: list[float]
    liveness_passed: bool


class DeleteProfileResponse(BaseModel):
    success: bool
    message: str
    wallet_address: str
    face_match_distance: Optional[float] = None
    # Counts of what was removed, so the UI can report the actual effect.
    deleted_transaction_logs: int = 0
    deleted_auth_attempts: int = 0
    template_deleted: bool = False
    # True when the wallet remains registered on-chain — always the case,
    # since BiometricAuth.sol has no deregister function.
    still_registered_onchain: bool = False


class FailureBreakdownItem(BaseModel):
    category: str
    label: str
    explanation: str
    is_biometric: bool
    count: int
    percentage_of_total: float


class RecognitionStats(BaseModel):
    """Recognition-rate statistics. See services/stats_service.py for the
    formula and for why non-biometric rejections are excluded from the rate."""

    scope: str
    has_data: bool

    total_attempts: int
    successful_attempts: int
    failed_attempts: int
    biometric_failures: int
    non_biometric_rejections: int
    # Denominator of the rate: successful + biometric_failures.
    decisive_attempts: int

    recognition_rate: float
    rejection_rate: float
    # Human-readable arithmetic, rendered in the UI so the figure can be
    # verified by eye rather than taken on trust.
    formula: str
    rejection_formula: str

    login_attempts: int
    transaction_attempts: int
    average_match_distance: Optional[float] = None

    failure_breakdown: list[FailureBreakdownItem]


class StatsResponse(BaseModel):
    system: RecognitionStats
    user: Optional[RecognitionStats] = None
