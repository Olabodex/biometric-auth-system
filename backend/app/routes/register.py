import hashlib
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.demo import profiles
from app.config import settings
from app.grants import issue
from app.database import get_db
from app.models.db_models import Expiry, User
from app.models.schemas import RegisterRequest, RegisterResponse
from app.services.blockchain_service import blockchain_service
from app.services.encryption_service import encryption_service
from app.services.face_match_service import face_match_service
from app.services.ipfs_service import ipfs_service

router = APIRouter(prefix="/api/register", tags=["registration"])


@router.post("", response_model=RegisterResponse)
def register_user(payload: RegisterRequest, db: Session = Depends(get_db)):
    # --- Step 0: basic validation -------------------------------------
    if len(payload.face_descriptor) != 128:
        raise HTTPException(
            status_code=400,
            detail=f"Expected a 128-dimensional face descriptor, got {len(payload.face_descriptor)}.",
        )
    if not payload.liveness_passed:
        raise HTTPException(
            status_code=400,
            detail="Liveness check did not pass. Please retry enrolment with a live camera feed.",
        )

    existing_name = (
        profiles(db)
        .filter(User.full_name.ilike(payload.full_name.strip()))
        .first()
    )
    if existing_name:
        raise HTTPException(
            status_code=409,
            detail=(
                f"A user named '{existing_name.full_name}' already exists. "
                "If this is you, please log in instead of registering again. "
                "If you're a different person, please use a distinguishing name "
                "(e.g. add a surname or initial)."
            ),
        )

    existing_email = profiles(db).filter(User.email == payload.email).first()
    if existing_email:
        raise HTTPException(status_code=409, detail="A user with this email already exists.")

    existing_wallet = profiles(db).filter(User.wallet_address == payload.wallet_address).first()
    if existing_wallet:
        raise HTTPException(status_code=409, detail="This wallet address is already registered.")

    if blockchain_service.is_registered(payload.wallet_address):
        raise HTTPException(
            status_code=409, detail="This wallet address is already registered on-chain."
        )

    # --- Step 0b: face uniqueness check within this demo -----
    # Security property: one face = one identity. Prevent someone from
    # registering a profile using a face already enrolled under a
    # different account, which would let that face authorize transactions
    # from the wrong wallet.
    #
    # Disabled via ENFORCE_FACE_UNIQUENESS=false so a single developer can
    # enrol several test profiles with their own face. Off, the property
    # above does not hold — keep it enabled for any real demo or evaluation,
    # since it is the control that stops one face owning several wallets.
    if settings.enforce_face_uniqueness:
        all_users = profiles(db).filter(User.template_uri.isnot(None)).all()
        for existing_user in all_users:
            try:
                encrypted = ipfs_service.get(ipfs_service.cid_from_uri(existing_user.template_uri))
                stored_descriptor = encryption_service.decrypt_template(encrypted)
                matched, distance = face_match_service.is_match(
                    stored_descriptor, payload.face_descriptor
                )
                if matched:
                    raise HTTPException(
                        status_code=409,
                        detail=(
                            "This face is already enrolled under a different account. "
                            "Each person may only have one registered identity. "
                            "If you already have an account, please log in instead."
                        ),
                    )
            except HTTPException:
                raise
            except Exception:
                # If we can't read a stored template for any reason, skip
                # that user rather than blocking a legitimate new registration.
                continue

    # --- Step 1: encrypt the biometric template -----------------------
    encrypted_template = encryption_service.encrypt_template(payload.face_descriptor)

    # --- Step 2: store the ENCRYPTED template off-chain (mock-IPFS) ----
    cid = ipfs_service.add(encrypted_template)
    template_uri = ipfs_service.to_uri(cid)

    # --- Step 3: hash the encrypted template for on-chain registration -
    template_hash_bytes = hashlib.sha256(encrypted_template).digest()
    template_hash_hex = "0x" + template_hash_bytes.hex()

    # --- Step 4: register hash + wallet address on the blockchain ------
    try:
        tx_hash = blockchain_service.register_user(
            wallet_address=payload.wallet_address,
            template_hash_hex=template_hash_hex,
            template_uri=template_uri,
        )
    except Exception as exc:
        ipfs_service.delete(cid)
        raise HTTPException(502, "Blockchain registration failed. Please retry shortly.") from exc

    # --- Step 5: persist off-chain profile metadata ---------------------
    user = User(
        demo_id=db.info["demo_id"],
        full_name=payload.full_name,
        email=payload.email,
        wallet_address=payload.wallet_address,
        template_uri=template_uri,
        template_hash=template_hash_hex,
        is_registered_onchain=True,
    )
    db.add(user)
    if payload.temporary:
        db.add(Expiry(wallet=user.wallet_address, expires=datetime.now(timezone.utc) + timedelta(hours=24)))
    db.commit()
    db.refresh(user)

    return RegisterResponse(
        session_token=issue(db, user.wallet_address),
        user_id=user.id,
        wallet_address=user.wallet_address,
        template_uri=template_uri,
        template_hash=template_hash_hex,
        tx_hash=tx_hash,
        message="Registration successful. Biometric template encrypted, stored off-chain, and hash anchored on-chain.",
    )
