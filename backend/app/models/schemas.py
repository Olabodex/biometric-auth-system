from datetime import datetime
from typing import Optional

from pydantic import BaseModel, EmailStr, Field


class RegisterRequest(BaseModel):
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
    matched: bool
    distance: float
    threshold: float
    message: str


class TransactionRequest(BaseModel):
    from_wallet: str = Field(..., pattern=r"^0x[a-fA-F0-9]{40}$")
    to_wallet: str = Field(..., pattern=r"^0x[a-fA-F0-9]{40}$")
    amount: float = Field(..., gt=0)
    face_descriptor: list[float]
    liveness_passed: bool


class TransactionResponse(BaseModel):
    success: bool
    message: str
    tx_hash: Optional[str] = None
    face_match_distance: Optional[float] = None
    new_balance: Optional[float] = None


class DepositRequest(BaseModel):
    wallet_address: str = Field(..., pattern=r"^0x[a-fA-F0-9]{40}$")
    amount: float = Field(..., gt=0)


class BalanceResponse(BaseModel):
    wallet_address: str
    balance: float


class TransactionHistoryItem(BaseModel):
    to_wallet: str
    amount: float
    success: bool
    reason: Optional[str] = None
    tx_hash: Optional[str] = None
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
