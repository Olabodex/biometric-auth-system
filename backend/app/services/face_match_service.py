import math

from app.config import settings


class FaceMatchService:
    """Compares two 128-dimensional face embeddings (face-api.js descriptors)
    using Euclidean distance — the standard metric for these embeddings.

    A smaller distance means the two faces are more likely the same person.
    face-api.js's own documentation and most production usages treat
    distance <= ~0.6 as a match for their FaceRecognitionNet model; we use
    a slightly stricter default (0.55) since this is an authentication
    (not just identification) context — see Chapter 3.5 "Security
    evaluation will focus on resistance to spoofing attacks".
    """

    def __init__(self, threshold: float | None = None) -> None:
        self.threshold = threshold if threshold is not None else settings.face_match_threshold

    @staticmethod
    def euclidean_distance(a: list[float], b: list[float]) -> float:
        if len(a) != len(b):
            raise ValueError(
                f"Descriptor length mismatch: {len(a)} vs {len(b)}. "
                "Both must be 128-d face-api.js descriptors."
            )
        return math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)))

    def is_match(self, stored: list[float], presented: list[float]) -> tuple[bool, float]:
        distance = self.euclidean_distance(stored, presented)
        return distance <= self.threshold, distance


face_match_service = FaceMatchService()
