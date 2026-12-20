import hashlib
from datetime import datetime

from app.passkeys import HIGH_VALUE, Passkey, check_transfer, transfer_options
from fastapi import Header, APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.grants import consume, issue, require_session
from app.demo import require_profile
from app.models.db_models import TransactionLog
from app.models.schemas import (
    BalanceResponse,
    DepositRequest,
    TransactionHistoryItem,
    TransferIntent,
    TransactionRequest,
    TransactionResponse,
)
from app.services.attempt_recorder import record_attempt
from app.services.blockchain_service import blockchain_service
from app.services.encryption_service import encryption_service
from app.services.face_match_service import face_match_service
from app.services.ipfs_service import ipfs_service
from app.services.stats_service import (
    CAT_FACE_MISMATCH,
    CAT_INSUFFICIENT_BALANCE,
    CAT_LIVENESS_FAILED,
    CAT_ONCHAIN_REJECTED,
    CAT_SYSTEM_ERROR,
)

router = APIRouter(prefix="/api/transaction", tags=["transactions"])

SCALE = 100


@router.post("/deposit", response_model=BalanceResponse)
def deposit(payload: DepositRequest, db: Session = Depends(get_db)):
    require_session(db, payload.wallet_address)
    if not blockchain_service.is_registered(payload.wallet_address):
        raise HTTPException(status_code=404, detail="Wallet is not registered on-chain.")
    if round(payload.amount, 2) != payload.amount:
        raise HTTPException(400, "Use up to two decimal places.")
    amount_scaled = int(round(payload.amount * SCALE))
    try:
        blockchain_service.deposit(payload.wallet_address, amount_scaled)
    except Exception as exc:
        raise HTTPException(status_code=502, detail="Deposit could not be confirmed. Check the balance before retrying.")
    balance_scaled = blockchain_service.get_balance(payload.wallet_address)
    return BalanceResponse(wallet_address=payload.wallet_address, balance=balance_scaled / SCALE)


@router.get("/balance/{wallet_address}", response_model=BalanceResponse)
def get_balance(wallet_address: str, db: Session = Depends(get_db)):
    require_session(db, wallet_address)
    if not blockchain_service.is_registered(wallet_address):
        raise HTTPException(status_code=404, detail="Wallet is not registered on-chain.")
    balance_scaled = blockchain_service.get_balance(wallet_address)
    return BalanceResponse(passkey_enabled=db.get(Passkey, wallet_address) is not None, wallet_address=wallet_address, balance=balance_scaled / SCALE)


# The contract credits any nonzero recipient. This reserved sink can only
# receive simulated BIO. No private profile or real ETH is involved.
DEMO_RECIPIENT = "0x000000000000000000000000000000000000dEaD"


def transfer_purpose(db, payload):
    if payload.to_wallet != DEMO_RECIPIENT:
        require_profile(db, payload.to_wallet)
    if payload.from_wallet == payload.to_wallet:
        raise HTTPException(400, "Choose another recipient.")
    if round(payload.amount, 2) != payload.amount:
        raise HTTPException(400, "Use up to two decimal places.")
    return f"send:{hashlib.sha256(db.info['session'].encode()).hexdigest()}:{payload.to_wallet}:{round(payload.amount * SCALE)}"


@router.post("/intent")
def prepare_transfer(payload: TransferIntent, origin: str = Header(default=""), db: Session = Depends(get_db)):
    require_session(db, payload.from_wallet)
    purpose = transfer_purpose(db, payload)
    token = issue(db, payload.from_wallet, purpose)
    options = transfer_options(db, payload.from_wallet, token, origin) if payload.amount >= HIGH_VALUE else None
    return {"intent": token, "options": options}


@router.post("/authorize", response_model=TransactionResponse)
def authorize_transaction(payload: TransactionRequest, origin: str = Header(default=""), db: Session = Depends(get_db)):
    if len(payload.face_descriptor) != 128:
        raise HTTPException(status_code=400, detail="Expected a 128-dimensional face descriptor.")

    user = require_session(db, payload.from_wallet)
    purpose = transfer_purpose(db, payload)
    consume(db, payload.from_wallet, purpose, payload.intent)
    if payload.amount >= HIGH_VALUE:
        check_transfer(db, payload, origin)
    if payload.to_wallet != DEMO_RECIPIENT and not blockchain_service.is_registered(payload.to_wallet):
        raise HTTPException(
            status_code=404, detail="Recipient wallet is not a registered user of this system."
        )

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
        record_attempt(
            db,
            wallet_address=payload.from_wallet,
            attempt_type="transaction",
            success=False,
            failure_category=CAT_LIVENESS_FAILED,
            commit=False,
        )
        db.commit()
        return TransactionResponse(
            success=False,
            message="Transaction blocked: liveness check failed.",
        )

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
        record_attempt(
            db,
            wallet_address=payload.from_wallet,
            attempt_type="transaction",
            success=False,
            failure_category=CAT_FACE_MISMATCH,
            face_match_distance=distance,
            threshold=face_match_service.threshold,
            commit=False,
        )
        db.commit()
        return TransactionResponse(
            success=False,
            message="Transaction blocked: biometric verification failed. Face did not match the enrolled identity.",
            face_match_distance=round(distance, 4),
        )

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
        # Biometrics passed but the chain call failed. Recorded as a
        # non-biometric rejection so it doesn't count against the
        # recognition rate.
        record_attempt(
            db,
            wallet_address=payload.from_wallet,
            attempt_type="transaction",
            success=False,
            failure_category=CAT_SYSTEM_ERROR,
            face_match_distance=distance,
            threshold=face_match_service.threshold,
        )
        raise HTTPException(status_code=502, detail="Transfer could not be confirmed. Check your balance before retrying.")

    if not onchain_success:
        # authorizeTransaction returns a bare bool, so the two rejection
        # paths (template-hash mismatch, insufficient balance) are only
        # distinguishable via events. Comparing the on-chain balance
        # recovers which one it was, giving an accurate failure category
        # instead of the previous "one or the other" guess.
        try:
            insufficient = blockchain_service.get_balance(payload.from_wallet) < amount_scaled
        except Exception:
            insufficient = False

        if insufficient:
            category = CAT_INSUFFICIENT_BALANCE
            reason = "On-chain authorization rejected: insufficient balance."
            message = "Transaction rejected by the smart contract: insufficient balance."
        else:
            category = CAT_ONCHAIN_REJECTED
            reason = "On-chain authorization rejected: biometric template hash mismatch."
            message = (
                "Transaction rejected by the smart contract: the stored biometric "
                "template hash did not match."
            )

        log = TransactionLog(
            from_wallet=payload.from_wallet,
            to_wallet=payload.to_wallet,
            amount=payload.amount,
            success=False,
            reason=reason,
            face_match_distance=distance,
            liveness_passed=True,
            tx_hash=tx_hash,
        )
        db.add(log)
        record_attempt(
            db,
            wallet_address=payload.from_wallet,
            attempt_type="transaction",
            success=False,
            failure_category=category,
            face_match_distance=distance,
            threshold=face_match_service.threshold,
            commit=False,
        )
        db.commit()
        return TransactionResponse(
            success=False,
            message=message,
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
    record_attempt(
        db,
        wallet_address=payload.from_wallet,
        attempt_type="transaction",
        success=True,
        face_match_distance=distance,
        threshold=face_match_service.threshold,
        commit=False,
    )
    db.commit()

    new_balance_scaled = blockchain_service.get_balance(payload.from_wallet)
    return TransactionResponse(
        success=True,
        message="Transaction authorized and recorded on-chain.",
        tx_hash=tx_hash,
        explorer_url=blockchain_service.explorer_tx_url(tx_hash),
        face_match_distance=round(distance, 4),
        new_balance=new_balance_scaled / SCALE,
    )


@router.get("/history/{wallet_address}")
def get_history(wallet_address: str, db: Session = Depends(get_db)):
    """Returns both sent AND received transactions for a wallet,
    ordered by most recent first, with a 'direction' field on each."""
    require_session(db, wallet_address)
    sent = (
        db.query(TransactionLog)
        .filter(TransactionLog.from_wallet == wallet_address)
        .all()
    )
    received = (
        db.query(TransactionLog)
        .filter(
            TransactionLog.to_wallet == wallet_address,
            TransactionLog.success == True,
        )
        .all()
    )

    def to_dict(log, direction):
        return {
            "from_wallet": log.from_wallet,
            "to_wallet": log.to_wallet,
            "amount": log.amount,
            "success": log.success,
            "reason": log.reason,
            "tx_hash": log.tx_hash,
            "explorer_url": blockchain_service.explorer_tx_url(log.tx_hash),
            "created_at": log.created_at.isoformat(),
            "direction": direction,
        }

    all_logs = (
        [to_dict(l, "sent") for l in sent] +
        [to_dict(l, "received") for l in received]
    )
    all_logs.sort(key=lambda x: x["created_at"], reverse=True)
    return all_logs
