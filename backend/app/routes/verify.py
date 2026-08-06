from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.db_models import User
from app.models.schemas import VerifyRequest, VerifyResponse
from app.services.attempt_recorder import record_attempt
from app.services.encryption_service import encryption_service
from app.services.face_match_service import face_match_service
from app.services.ipfs_service import ipfs_service
from app.services.stats_service import CAT_FACE_MISMATCH, CAT_LIVENESS_FAILED

router = APIRouter(prefix="/api/verify", tags=["verification"])


@router.post("", response_model=VerifyResponse)
def verify_user(payload: VerifyRequest, db: Session = Depends(get_db)):
    """Standalone biometric verification — used for 'login' to the
    dashboard. This does NOT touch the blockchain; it only confirms the
    presented face matches the enrolled template. Blockchain-bound
    verification happens at transaction time (see routes/transaction.py),
    where the matched template hash is what actually gets checked
    on-chain against the registered hash.

    Every outcome is recorded as an AuthAttempt so login attempts appear
    in the dashboard's recognition-rate statistics.
    """
    if len(payload.face_descriptor) != 128:
        raise HTTPException(status_code=400, detail="Expected a 128-dimensional face descriptor.")

    if not payload.liveness_passed:
        record_attempt(
            db,
            wallet_address=payload.wallet_address,
            attempt_type="login",
            success=False,
            failure_category=CAT_LIVENESS_FAILED,
        )
        return VerifyResponse(
            matched=False,
            distance=-1,
            threshold=face_match_service.threshold,
            message="Liveness check failed. Possible spoofing attempt (photo/video replay).",
        )

    user = db.query(User).filter(User.wallet_address == payload.wallet_address).first()
    if not user:
        # Deliberately NOT recorded: an unregistered wallet never reached
        # the matcher, so it is not a biometric outcome and would distort
        # the recognition rate.
        raise HTTPException(status_code=404, detail="No registered user found for this wallet address.")

    encrypted_template = ipfs_service.get(ipfs_service.cid_from_uri(user.template_uri))
    stored_descriptor = encryption_service.decrypt_template(encrypted_template)

    matched, distance = face_match_service.is_match(stored_descriptor, payload.face_descriptor)

    record_attempt(
        db,
        wallet_address=payload.wallet_address,
        attempt_type="login",
        success=matched,
        failure_category=None if matched else CAT_FACE_MISMATCH,
        face_match_distance=distance,
        threshold=face_match_service.threshold,
    )

    return VerifyResponse(
        matched=matched,
        distance=round(distance, 4),
        threshold=face_match_service.threshold,
        message="Face matched." if matched else "Face did not match the enrolled template.",
    )
