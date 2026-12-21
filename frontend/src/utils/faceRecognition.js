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
 * Extract landmarks on every frame. Only compute the more expensive
 * identity descriptor at the start and during the return to center.
 */
export async function detectSingleFace(videoElement, identity = true) {
  const task = faceapi.detectAllFaces(videoElement, detectorOptions).withFaceLandmarks();
  const results = await (identity ? task.withFaceDescriptors() : task);

  if (results.length === 0) {
    return { status: "no_face" };
  }
  if (results.length > 1) {
    return { status: "multiple_faces" };
  }
  return { status: "ok", result: results[0] };
}

/**
 * Eye Aspect Ratio (EAR) is calibrated for each capture.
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


/**
 * Converts a face-api.js Float32Array descriptor into a plain JS array of
 * numbers, since that's what JSON.stringify/our backend schema expects.
 */
export function descriptorToArray(descriptor) {
  return Array.from(descriptor);
}
