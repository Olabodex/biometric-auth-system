"""Additional user verification for high-value simulated transfers."""
import json
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy import Column, Integer, LargeBinary, String
from sqlalchemy.orm import Session
from webauthn import (
    generate_authentication_options, generate_registration_options, options_to_json,
    verify_authentication_response, verify_registration_response,
)
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria, PublicKeyCredentialDescriptor, UserVerificationRequirement,
)

from app.database import Base, get_db
from app.grants import consume, digest, issue, require_session

router = APIRouter(prefix="/api/passkeys")
ORIGIN = "https://biometric-auth-system.vercel.app"
HIGH_VALUE = 100


class Passkey(Base):
    __tablename__ = "demo_passkeys"
    wallet = Column(String(42), primary_key=True)
    credential = Column(LargeBinary, nullable=False, unique=True)
    public_key = Column(LargeBinary, nullable=False)
    counter = Column(Integer, nullable=False)


def relying_party(origin):
    if origin not in (ORIGIN, "http://localhost:5173"):
        raise HTTPException(400, "Use the demo website to access passkeys.")
    return urlparse(origin).hostname


@router.post("/{wallet}/start")
def start(wallet: str, origin: str = Header(default=""), db: Session = Depends(get_db)):
    user = require_session(db, wallet)
    rp = relying_party(origin)
    if db.get(Passkey, wallet):
        raise HTTPException(409, "This wallet already has a passkey.")
    token = issue(db, wallet, "enroll:" + digest(db.info["session"]))
    options = generate_registration_options(
        rp_id=rp, rp_name="BioChain demo", user_name="Demo " + wallet[-8:],
        user_id=user.id.encode(), challenge=bytes.fromhex(token),
        authenticator_selection=AuthenticatorSelectionCriteria(user_verification=UserVerificationRequirement.REQUIRED),
    )
    return {"token": token, "options": json.loads(options_to_json(options))}


@router.post("/{wallet}/finish")
def finish(wallet: str, body: dict, origin: str = Header(default=""), db: Session = Depends(get_db)):
    require_session(db, wallet)
    rp = relying_party(origin)
    token = str(body.get("token", ""))
    consume(db, wallet, "enroll:" + digest(db.info["session"]), token)
    if db.get(Passkey, wallet):
        raise HTTPException(409, "This wallet already has a passkey.")
    try:
        result = verify_registration_response(
            credential=body["credential"], expected_challenge=bytes.fromhex(token),
            expected_rp_id=rp, expected_origin=origin, require_user_verification=True,
        )
    except Exception as exc:
        raise HTTPException(400, "Passkey registration failed.") from exc
    db.add(Passkey(wallet=wallet, credential=result.credential_id,
                   public_key=result.credential_public_key, counter=result.sign_count))
    db.commit()
    return {"ok": True}


def transfer_options(db, wallet, token, origin):
    key = db.get(Passkey, wallet)
    if not key:
        raise HTTPException(403, "Add a passkey for transfers of 100 BIO or more.")
    options = generate_authentication_options(
        rp_id=relying_party(origin), challenge=bytes.fromhex(token),
        allow_credentials=[PublicKeyCredentialDescriptor(id=key.credential)],
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    return json.loads(options_to_json(options))


def check_transfer(db, payload, origin):
    key = db.get(Passkey, payload.from_wallet)
    rp = relying_party(origin)
    if not key or not payload.assertion:
        raise HTTPException(403, "Passkey verification required.")
    try:
        result = verify_authentication_response(
            credential=payload.assertion, expected_challenge=bytes.fromhex(payload.intent),
            expected_rp_id=rp, expected_origin=origin, credential_public_key=key.public_key,
            credential_current_sign_count=key.counter, require_user_verification=True,
        )
    except Exception as exc:
        raise HTTPException(403, "Passkey verification failed.") from exc
    if result.credential_id != key.credential:
        raise HTTPException(403, "Passkey does not belong to this wallet.")
    key.counter = result.new_sign_count
    db.commit()
