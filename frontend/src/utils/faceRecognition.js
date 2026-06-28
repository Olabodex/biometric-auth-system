import * as faceapi from "@vladmandic/face-api";

let modelsLoaded = false;

/**
 * Loads the three models we need:
 *  - TinyFaceDetector: fast face bounding-box detection (good for live video)
 *  - FaceLandmark68: 68-point facial landmarks (used for blink-based liveness)
 *  - FaceRecognitionNet: produces the 128-d embedding used for matching
 *
 * Models are served from /models (copied into public/models at build time)
 * so there is no external CDN dependency at runtime.
 */
export async function loadFaceModels() {
  if (modelsLoaded) return;
  const MODEL_URL = "/models";
  await Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
    faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
    faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
  ]);
  modelsLoaded = true;
}

export function areModelsLoaded() {
  return modelsLoaded;
}

const detectorOptions = new faceapi.TinyFaceDetectorOptions({
  inputSize: 224,
  scoreThreshold: 0.5,
});

/**
 * Runs detection + landmarks + descriptor extraction on a single video
 * frame. Returns null if no face (or more than one face) is found, since
 * an authentication capture should have exactly one clear subject.
 */
export async function detectSingleFace(videoElement) {
  const results = await faceapi
    .detectAllFaces(videoElement, detectorOptions)
    .withFaceLandmarks()
    .withFaceDescriptors();

  if (results.length === 0) {
    return { status: "no_face" };
  }
  if (results.length > 1) {
    return { status: "multiple_faces" };
  }
  return { status: "ok", result: results[0] };
}

/**
 * Eye Aspect Ratio (EAR) — standard metric from Soukupová & Čech (2016)
 * used for blink detection. Falls below a threshold momentarily during a
 * blink and recovers immediately after, which photographs/replayed video
 * loops typically cannot reproduce convincingly on demand.
 */
function eyeAspectRatio(eyePoints) {
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const vertical1 = dist(eyePoints[1], eyePoints[5]);
  const vertical2 = dist(eyePoints[2], eyePoints[4]);
  const horizontal = dist(eyePoints[0], eyePoints[3]);
  return (vertical1 + vertical2) / (2.0 * horizontal);
}

export function getAverageEAR(landmarks) {
  const leftEye = landmarks.getLeftEye();
  const rightEye = landmarks.getRightEye();
  return (eyeAspectRatio(leftEye) + eyeAspectRatio(rightEye)) / 2;
}

export const EAR_BLINK_THRESHOLD = 0.25;

/**
 * Converts a face-api.js Float32Array descriptor into a plain JS array of
 * numbers, since that's what JSON.stringify/our backend schema expects.
 */
export function descriptorToArray(descriptor) {
  return Array.from(descriptor);
}
