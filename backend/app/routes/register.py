import hashlib

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.db_models import User
from app.models.schemas import RegisterRequest, RegisterResponse
from app.services.blockchain_service import blockchain_service
from app.services.encryption_service import encryption_service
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

    existing_email = db.query(User).filter(User.email == payload.email).first()
    if existing_email:
        raise HTTPException(status_code=409, detail="A user with this email already exists.")

    existing_wallet = db.query(User).filter(User.wallet_address == payload.wallet_address).first()
    if existing_wallet:
        raise HTTPException(status_code=409, detail="This wallet address is already registered.")

    if blockchain_service.is_registered(payload.wallet_address):
        raise HTTPException(
            status_code=409, detail="This wallet address is already registered on-chain."
        )

    # --- Step 1: encrypt the biometric template -----------------------
    # Chapter 3 data flow: "Biometric features are extracted and a
    # template is generated" -> "Template is encrypted and stored in IPFS"
    encrypted_template = encryption_service.encrypt_template(payload.face_descriptor)

    # --- Step 2: store the ENCRYPTED template off-chain (mock-IPFS) ----
    cid = ipfs_service.add(encrypted_template)
    template_uri = ipfs_service.to_uri(cid)

    # --- Step 3: hash the encrypted template for on-chain registration -
    # We hash the ENCRYPTED bytes (not the raw descriptor) so the on-chain
    # hash can be deterministically recomputed by re-fetching from
    # mock-IPFS without ever exposing the raw biometric vector anywhere
    # outside this one encrypt step.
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
        raise HTTPException(status_code=502, detail=f"Blockchain registration failed: {exc}")

    # --- Step 5: persist off-chain profile metadata ---------------------
    user = User(
        full_name=payload.full_name,
        email=payload.email,
        wallet_address=payload.wallet_address,
        template_uri=template_uri,
        template_hash=template_hash_hex,
        is_registered_onchain=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    return RegisterResponse(
        user_id=user.id,
        wallet_address=user.wallet_address,
        template_uri=template_uri,
        template_hash=template_hash_hex,
        tx_hash=tx_hash,
        message="Registration successful. Biometric template encrypted, stored off-chain, and hash anchored on-chain.",
    )
