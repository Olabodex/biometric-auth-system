import hashlib
from pathlib import Path

from app.config import settings
from app.database import SessionLocal
from app.models.db_models import BlobObject


class MockIPFSService:
    """Stand-in for IPFS, with the SAME interface a real IPFS client would
    expose: add(bytes) -> cid, get(cid) -> bytes.

    Rationale (for Chapter 4 writeup): IPFS itself addresses content by the
    hash of that content (a CID). We replicate that property here: the
    "CID" we generate is a sha256 hash of the encrypted bytes.

    Storage backend selection:
      - When running against Postgres (production/hosted), encrypted
        blobs are stored as rows in the `blob_objects` table, so they
        persist across restarts/redeploys on platforms with ephemeral
        filesystems (e.g. Render's free tier wipes local files on every
        redeploy).
      - When running against local SQLite (local development), blobs are
        instead written to local disk under storage/mock_ipfs/, which is
        simpler to inspect by hand while building/debugging.

    Every other module calls only `ipfs_service.add()` / `.get()` and is
    unaware of which backend is active, or of IPFS at all — swapping this
    for a real IPFS client (e.g. via web3.storage or Pinata's HTTP API)
    later only requires changing this one file.
    """

    def __init__(self) -> None:
        self._use_db = not settings.database_url.startswith("sqlite")
        self._dir: Path = settings.mock_ipfs_dir
        if not self._use_db:
            self._dir.mkdir(parents=True, exist_ok=True)

    def add(self, data: bytes) -> str:
        """Stores bytes and returns a content-addressed identifier (mock CID)."""
        digest = hashlib.sha256(data).hexdigest()
        cid = f"mockcid{digest}"

        if self._use_db:
            db = SessionLocal()
            try:
                existing = db.query(BlobObject).filter(BlobObject.cid == cid).first()
                if not existing:
                    db.add(BlobObject(cid=cid, data=data))
                    db.commit()
            finally:
                db.close()
        else:
            file_path = self._dir / cid
            if not file_path.exists():
                file_path.write_bytes(data)

        return cid

    def get(self, cid: str) -> bytes:
        if self._use_db:
            db = SessionLocal()
            try:
                obj = db.query(BlobObject).filter(BlobObject.cid == cid).first()
                if obj is None:
                    raise FileNotFoundError(f"No object found for CID: {cid}")
                return bytes(obj.data)
            finally:
                db.close()
        else:
            file_path = self._dir / cid
            if not file_path.exists():
                raise FileNotFoundError(f"No object found for CID: {cid}")
            return file_path.read_bytes()

    def to_uri(self, cid: str) -> str:
        return f"mock-ipfs://{cid}"

    def delete(self, cid: str) -> bool:
        """Removes a stored object. Returns True if something was deleted.

        Real IPFS has no true delete (content is immutable and may be pinned
        by other peers), but this mock is a private store, so profile
        deletion can and should physically remove the encrypted biometric
        template rather than leaving it orphaned on disk.

        Missing objects are not an error: callers are deleting, and an
        already-absent template means the desired end state already holds.
        """
        if self._use_db:
            db = SessionLocal()
            try:
                obj = db.query(BlobObject).filter(BlobObject.cid == cid).first()
                if obj is None:
                    return False
                db.delete(obj)
                db.commit()
                return True
            finally:
                db.close()
        else:
            file_path = self._dir / cid
            if not file_path.exists():
                return False
            file_path.unlink()
            return True

    def cid_from_uri(self, uri: str) -> str:
        if not uri.startswith("mock-ipfs://"):
            raise ValueError(f"Not a mock-ipfs URI: {uri}")
        return uri.removeprefix("mock-ipfs://")


ipfs_service = MockIPFSService()
