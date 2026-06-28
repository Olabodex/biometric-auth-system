import json

from cryptography.fernet import Fernet

from app.config import settings


class EncryptionService:
    """Encrypts/decrypts biometric templates before they leave the backend.

    Maps to Chapter 3's requirement: "Template is encrypted and stored in
    IPFS" — raw biometric feature vectors must never be persisted or
    transmitted in plaintext once captured and processed.
    """

    def __init__(self) -> None:
        key = settings.template_encryption_key
        if not key:
            raise RuntimeError(
                "TEMPLATE_ENCRYPTION_KEY is not set. Generate one with:\n"
                "python -c \"from cryptography.fernet import Fernet; "
                "print(Fernet.generate_key().decode())\""
            )
        self._fernet = Fernet(key.encode())

    def encrypt_template(self, face_descriptor: list[float]) -> bytes:
        """Serializes and encrypts a face embedding vector."""
        payload = json.dumps({"descriptor": face_descriptor}).encode("utf-8")
        return self._fernet.encrypt(payload)

    def decrypt_template(self, ciphertext: bytes) -> list[float]:
        plaintext = self._fernet.decrypt(ciphertext)
        data = json.loads(plaintext.decode("utf-8"))
        return data["descriptor"]


encryption_service = EncryptionService()
