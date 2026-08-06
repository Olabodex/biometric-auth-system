import json
import os
from pathlib import Path

from pydantic_settings import BaseSettings

# Path to this backend directory, and the contracts directory (sibling folder)
BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent
CONTRACTS_DIR = PROJECT_ROOT / "contracts"
DEPLOYMENTS_DIR = CONTRACTS_DIR / "deployments"


class Settings(BaseSettings):
    rpc_url: str = "http://127.0.0.1:8545"
    verifier_private_key: str = ""
    contract_address: str = ""
    network_name: str = "localhost"
    template_encryption_key: str = ""
    face_match_threshold: float = 0.55

    # Enforce "one face = one identity" at enrolment (see routes/register.py).
    # Defaults to True because that is the correct security posture; set
    # ENFORCE_FACE_UNIQUENESS=false in .env to let a single tester enrol
    # several profiles with their own face.
    enforce_face_uniqueness: bool = True

    database_url: str = f"sqlite:///{BACKEND_DIR / 'storage' / 'app.db'}"
    mock_ipfs_dir: Path = BACKEND_DIR / "storage" / "mock_ipfs"

    class Config:
        env_file = str(BACKEND_DIR / ".env")
        env_file_encoding = "utf-8"


settings = Settings()

# Render (and some other providers) hand out connection strings starting
# with "postgres://", a legacy scheme alias that newer SQLAlchemy versions
# reject outright. Normalize to "postgresql://", and explicitly select the
# psycopg2 driver for clarity/portability.
if settings.database_url.startswith("postgres://"):
    settings.database_url = settings.database_url.replace("postgres://", "postgresql://", 1)
if settings.database_url.startswith("postgresql://") and "+psycopg2" not in settings.database_url:
    settings.database_url = settings.database_url.replace(
        "postgresql://", "postgresql+psycopg2://", 1
    )

# Ensure storage dirs exist (mock_ipfs_dir is unused when DB-backed blob
# storage is active, but harmless to keep around for local/offline runs)
settings.mock_ipfs_dir.mkdir(parents=True, exist_ok=True)
(BACKEND_DIR / "storage").mkdir(parents=True, exist_ok=True)


def load_contract_address() -> str:
    """Resolve the deployed contract address.

    Priority: explicit CONTRACT_ADDRESS env var, otherwise read it from the
    Hardhat deployment file that scripts/deploy.js writes automatically.
    """
    if settings.contract_address:
        return settings.contract_address

    deployment_file = DEPLOYMENTS_DIR / f"{settings.network_name}.json"
    if deployment_file.exists():
        data = json.loads(deployment_file.read_text())
        return data["contractAddress"]

    raise RuntimeError(
        f"No contract address configured and no deployment file found at "
        f"{deployment_file}. Deploy the contract first or set CONTRACT_ADDRESS."
    )


def load_contract_abi() -> list:
    abi_file = DEPLOYMENTS_DIR / "BiometricAuth.abi.json"
    if not abi_file.exists():
        raise RuntimeError(
            f"ABI file not found at {abi_file}. Run the deploy script first."
        )
    return json.loads(abi_file.read_text())
