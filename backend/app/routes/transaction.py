import hashlib

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.db_models import TransactionLog, User
from app.models.schemas import (
    BalanceResponse,
    DepositRequest,
    TransactionHistoryItem,
    TransactionRequest,
    TransactionResponse,
)
from app.services.blockchain_service import blockchain_service
from app.services.encryption_service import encryption_service
from app.services.face_match_service import face_match_service
from app.services.ipfs_service import ipfs_service

router = APIRouter(prefix="/api/transaction", tags=["transactions"])

# Simulated demo currency uses 2 decimal places represented as integer
# "cents" on-chain, so 10.50 units == 1050 wei-equivalent for our contract.
SCALE = 100


@router.post("/deposit", response_model=BalanceResponse)
def deposit(payload: DepositRequest):
    """Top up a registered user's simulated on-chain balance — this models
    a faucet so the demo wallet has funds to send, since this is a
    prototype (Chapter 1.5 Scope: 'demonstration prototype rather than a
    production ready platform')."""
    if not blockchain_service.is_registered(payload.wallet_address):
        raise HTTPException(status_code=404, detail="Wallet is not registered on-chain.")

    amount_scaled = int(round(payload.amount * SCALE))
    try:
        blockchain_service.deposit(payload.wallet_address, amount_scaled)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Deposit failed: {exc}")

    balance_scaled = blockchain_service.get_balance(payload.wallet_address)
    return BalanceResponse(wallet_address=payload.wallet_address, balance=balance_scaled / SCALE)


@router.get("/balance/{wallet_address}", response_model=BalanceResponse)
def get_balance(wallet_address: str):
    if not blockchain_service.is_registered(wallet_address):
        raise HTTPException(status_code=404, detail="Wallet is not registered on-chain.")
    balance_scaled = blockchain_service.get_balance(wallet_address)
    return BalanceResponse(wallet_address=wallet_address, balance=balance_scaled / SCALE)


@router.post("/authorize", response_model=TransactionResponse)
def authorize_transaction(payload: TransactionRequest, db: Session = Depends(get_db)):
    """The core flow this whole project is about (Chapter 3.3.3
    'Authentication and Transaction Authorization'):

      1. User initiates a transaction from the wallet dashboard.        [frontend]
      2. System prompts for biometric verification.                    [frontend]
      3. User provides a live biometric sample.                        [frontend]
      4. Liveness detection confirms a live sample.                     <- checked here
      5. System extracts features, generates a template, and compares
         it against the ENROLLED template fetched from off-chain
         storage.                                                       <- checked here
      6. Only if it matches do we compute the same hash that was
         registered at enrolment time and submit it to the smart
         contract's authorizeTransaction(), which independently
         re-verifies the hash matches on-chain before moving funds.     <- on-chain check
      7. Transaction is executed on blockchain.
      8. User receives a transaction confirmation.
    """
    if len(payload.face_descriptor) != 128:
        raise HTTPException(status_code=400, detail="Expected a 128-dimensional face descriptor.")

    user = db.query(User).filter(User.wallet_address == payload.from_wallet).first()
    if not user:
        raise HTTPException(status_code=404, detail="Sender wallet is not registered.")

    if not blockchain_service.is_registered(payload.to_wallet):
        raise HTTPException(
            status_code=404, detail="Recipient wallet is not a registered user of this system."
        )

    # --- Liveness gate ---------------------------------------------------
    if not payload.liveness_passed:
        log = TransactionLog(
            from_wallet=payload.from_wallet,
            to_wallet=payload.to_wallet,
            amount=payload.amount,
            success=False,
            reason="Liveness check failed (possible spoofing/replay attempt).",
            liveness_passed=False,
        )
        db.add(log)
        db.commit()
        return TransactionResponse(
            success=False,
            message="Transaction blocked: liveness check failed. This looks like a spoofed biometric sample.",
        )

    # --- Off-chain face match against the enrolled template --------------
    encrypted_template = ipfs_service.get(ipfs_service.cid_from_uri(user.template_uri))
    stored_descriptor = encryption_service.decrypt_template(encrypted_template)
    matched, distance = face_match_service.is_match(stored_descriptor, payload.face_descriptor)

    if not matched:
        log = TransactionLog(
            from_wallet=payload.from_wallet,
            to_wallet=payload.to_wallet,
            amount=payload.amount,
            success=False,
            reason=f"Face match failed (distance={distance:.4f}, threshold={face_match_service.threshold}).",
            face_match_distance=distance,
            liveness_passed=True,
        )
        db.add(log)
        db.commit()
        return TransactionResponse(
            success=False,
            message="Transaction blocked: biometric verification failed. Face did not match the enrolled identity.",
            face_match_distance=round(distance, 4),
        )

    # --- Biometric verified off-chain — now bind it on-chain --------------
    # Recompute the SAME hash that was registered, by re-hashing the
    # encrypted template we just fetched (the contract never sees the raw
    # descriptor, only this hash).
    presented_hash_hex = "0x" + hashlib.sha256(encrypted_template).hexdigest()

    amount_scaled = int(round(payload.amount * SCALE))

    try:
        tx_hash, onchain_success = blockchain_service.authorize_transaction(
            from_wallet=payload.from_wallet,
            to_wallet=payload.to_wallet,
            amount_wei=amount_scaled,
            presented_hash_hex=presented_hash_hex,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Blockchain transaction failed: {exc}")

    if not onchain_success:
        log = TransactionLog(
            from_wallet=payload.from_wallet,
            to_wallet=payload.to_wallet,
            amount=payload.amount,
            success=False,
            reason="On-chain authorization rejected (hash mismatch or insufficient balance).",
            face_match_distance=distance,
            liveness_passed=True,
            tx_hash=tx_hash,
        )
        db.add(log)
        db.commit()
        return TransactionResponse(
            success=False,
            message="Transaction rejected by the smart contract (insufficient balance or hash mismatch).",
            tx_hash=tx_hash,
            face_match_distance=round(distance, 4),
        )

    log = TransactionLog(
        from_wallet=payload.from_wallet,
        to_wallet=payload.to_wallet,
        amount=payload.amount,
        success=True,
        face_match_distance=distance,
        liveness_passed=True,
        tx_hash=tx_hash,
    )
    db.add(log)
    db.commit()

    new_balance_scaled = blockchain_service.get_balance(payload.from_wallet)

    return TransactionResponse(
        success=True,
        message="Transaction authorized and recorded on-chain.",
        tx_hash=tx_hash,
        face_match_distance=round(distance, 4),
        new_balance=new_balance_scaled / SCALE,
    )


@router.get("/history/{wallet_address}", response_model=list[TransactionHistoryItem])
def get_history(wallet_address: str, db: Session = Depends(get_db)):
    logs = (
        db.query(TransactionLog)
        .filter(TransactionLog.from_wallet == wallet_address)
        .order_by(TransactionLog.created_at.desc())
        .all()
    )
    return logs
