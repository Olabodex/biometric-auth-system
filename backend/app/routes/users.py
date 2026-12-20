from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.demo import profiles, require_profile
from app.passkeys import Passkey
from app.grants import Grant
from app.database import get_db
from app.models.db_models import AuthAttempt, TransactionLog, User, Expiry, BlobObject
from app.models.schemas import DeleteProfileRequest, DeleteProfileResponse, UserProfile
from app.services.blockchain_service import blockchain_service
from app.services.encryption_service import encryption_service
from app.services.face_match_service import face_match_service
from app.services.ipfs_service import ipfs_service

router = APIRouter(prefix="/api/users", tags=["users"])


@router.get("", response_model=list[UserProfile])
def list_users(db: Session = Depends(get_db)):
    # Sweep opted-in profiles in bounded batches on access.
    expired = db.query(User).join(Expiry, Expiry.wallet == User.wallet_address).filter(
        Expiry.expires <= datetime.now(timezone.utc)
    ).limit(20).all()
    for user in expired:
        erase_profile(db, user)
    return profiles(db).all()


@router.get("/{wallet_address}", response_model=UserProfile)
def get_user(wallet_address: str, db: Session = Depends(get_db)):
    user = require_profile(db, wallet_address)
    return user


@router.post("/{wallet_address}/delete", response_model=DeleteProfileResponse)
def delete_user(
    wallet_address: str,
    payload: DeleteProfileRequest,
    db: Session = Depends(get_db),
):
    """Deletes a profile, but only after a LIVE biometric match proving the
    account's owner is present.

    The authorisation model mirrors transaction authorisation: possession of
    a wallet address is not enough, because addresses are public and appear
    in the user list. Deletion is destructive and irreversible, so it
    demands the same evidence as spending — liveness plus a face match
    against this user's own enrolled template.

    POST rather than DELETE: the biometric proof is a 128-float descriptor,
    and request bodies on DELETE are poorly supported across HTTP stacks.

    SCOPE — what this cannot do. BiometricAuth.sol has no deregister
    function and registerUser() enforces `require(!registered)`, so the
    wallet stays registered on-chain permanently and that address can never
    enrol again. This removes the off-chain profile, the encrypted template,
    and the local history. The response says so explicitly rather than
    implying a complete erasure.
    """
    if wallet_address != payload.wallet_address:
        raise HTTPException(
            status_code=400,
            detail="Wallet address in the URL does not match the request body.",
        )

    if len(payload.face_descriptor) != 128:
        raise HTTPException(status_code=400, detail="Expected a 128-dimensional face descriptor.")

    user = require_profile(db, wallet_address)

    # --- Gate 1: liveness ------------------------------------------------
    # Checked before the template is even fetched: a photo or replayed video
    # must never reach the matcher.
    if not payload.liveness_passed:
        raise HTTPException(
            status_code=403,
            detail=(
                "Liveness check failed. Profile deletion requires a live camera "
                "feed, not a photo or recording."
            ),
        )

    if not user.template_uri:
        raise HTTPException(
            status_code=409,
            detail=(
                "This profile has no enrolled biometric template, so ownership "
                "cannot be verified and it cannot be deleted from the UI."
            ),
        )

    # --- Gate 2: face match against THIS user's enrolled template --------
    try:
        cid = ipfs_service.cid_from_uri(user.template_uri)
        encrypted_template = ipfs_service.get(cid)
        stored_descriptor = encryption_service.decrypt_template(encrypted_template)
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Could not read the enrolled biometric template: {exc}",
        )

    matched, distance = face_match_service.is_match(stored_descriptor, payload.face_descriptor)
    if not matched:
        # 403, not 404: the profile exists, the caller just isn't its owner.
        raise HTTPException(
            status_code=403,
            detail=(
                "Face did not match this profile's enrolled biometric "
                f"(distance {round(distance, 4)}, threshold {face_match_service.threshold}). "
                "Only the enrolled owner can delete this profile."
            ),
        )

    deleted_logs, deleted_attempts, template_deleted = erase_profile(db, user)
    try:
        still_onchain = blockchain_service.is_registered(wallet_address)
    except Exception:
        # Chain unreachable — the on-chain record is unaffected by this
        # endpoint regardless, so report the true state conservatively.
        still_onchain = True

    return DeleteProfileResponse(
        success=True,
        message=(
            "Profile, biometric template, and local history deleted. "
            "Note that the wallet remains registered on-chain and cannot be "
            "re-enrolled; a new registration will need a new wallet address."
        ),
        wallet_address=wallet_address,
        face_match_distance=round(distance, 4),
        deleted_transaction_logs=deleted_logs,
        deleted_auth_attempts=deleted_attempts,
        template_deleted=template_deleted,
        still_registered_onchain=still_onchain,
    )


def erase_profile(db, user):
    wallet_address = user.wallet_address
    cid = ipfs_service.cid_from_uri(user.template_uri)
    # --- Verified: remove off-chain data ---------------------------------
    # Ordered so nothing is left dangling: dependent rows, then the template,
    # then the profile itself, in one transaction.
    deleted_logs = (
        db.query(TransactionLog)
        .filter(
            (TransactionLog.from_wallet == wallet_address)
            | (TransactionLog.to_wallet == wallet_address)
        )
        .delete(synchronize_session=False)
    )
    deleted_attempts = (
        db.query(AuthAttempt)
        .filter(AuthAttempt.wallet_address == wallet_address)
        .delete(synchronize_session=False)
    )

    # Only delete the template if no OTHER user references the same CID.
    # Templates are content-addressed, so two identical enrolments share one
    # file — deleting it blindly would destroy a surviving user's biometric.
    others = (
        db.query(User)
        .filter(User.template_uri == user.template_uri, User.id != user.id)
        .count()
    )
    template_deleted = False
    if others == 0:
        if db.bind.dialect.name == "sqlite":
            template_deleted = ipfs_service.delete(cid)
        else:
            template_deleted = bool(db.query(BlobObject).filter_by(cid=cid).delete())

    db.query(Expiry).filter_by(wallet=wallet_address).delete()
    db.query(Passkey).filter_by(wallet=wallet_address).delete()
    db.query(Grant).filter_by(wallet=wallet_address).delete()
    db.delete(user)
    db.commit()
    return deleted_logs, deleted_attempts, template_deleted
