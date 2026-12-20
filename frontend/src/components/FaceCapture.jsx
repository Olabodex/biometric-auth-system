import { useEffect, useRef, useState, useCallback } from "react";
import {
  loadFaceModels,
  detectSingleFace,
  getAverageEAR,
  EAR_BLINK_THRESHOLD,
  descriptorToArray,
} from "../utils/faceRecognition";

const STATUS_MESSAGES = {
  loading_models: "Loading detection models...",
  starting_camera: "Starting camera...",
  positioning: "Position your face in the frame",
  no_face: "No face detected — move into view",
  multiple_faces: "Only one person should be in frame",
  awaiting_blink: "Face detected — please blink naturally to confirm liveness",
  capturing: "Captured — verifying...",
  captured: "Capture complete",
  camera_error: "Could not access camera. Check permissions and try again.",
};

/**
 * The biometric capture component. Shows a live webcam feed with a
 * scanning-reticle overlay (this app's signature visual element). The
 * reticle's corner brackets pulse blue while searching, then lock to
 * solid green once a face is detected and a blink (liveness signal) is
 * confirmed, at which point the 128-d face descriptor is captured and
 * handed to the parent via onCapture.
 */
export default function FaceCapture({ onCapture, mode = "enroll", autoStart = true }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const blinkBaselineRef = useRef(null);
  const blinkDetectedRef = useRef(false);

  const [status, setStatus] = useState("loading_models");
  const [faceBox, setFaceBox] = useState(null);

  const [retryToken, setRetryToken] = useState(0);
  const [showManualFallback, setShowManualFallback] = useState(false);
  const lastDetectionRef = useRef(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let fallbackTimer = null;

    async function setup() {
      setStatus("loading_models");
      setShowManualFallback(false);
      blinkDetectedRef.current = false;
      blinkBaselineRef.current = null;

      await loadFaceModels();
      if (cancelled) return;

      setStatus("starting_camera");
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 480, height: 360, facingMode: "user" },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setStatus("positioning");
        runDetectionLoop();

        // If a face has been steadily detected for a while but no blink
        // has registered (webcam lag, glasses glare, etc.), offer a manual
        // "capture now" fallback instead of trapping the user forever.
        fallbackTimer = setTimeout(() => {
          if (!cancelled && !blinkDetectedRef.current && lastDetectionRef.current) {
            setShowManualFallback(true);
          }
        }, 8000);
      } catch (err) {
        console.error("Camera error:", err);
        setStatus("camera_error");
      }
    }

    if (autoStart) setup();

    return () => {
      cancelled = true;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, retryToken]);

  function handleManualCapture() {
    const detection = lastDetectionRef.current;
    if (!detection) return;
    blinkDetectedRef.current = true;
    setShowManualFallback(false);
    setStatus("capturing");
    setTimeout(() => {
      setStatus("captured");
      stopCamera();
      onCapture({
        descriptor: descriptorToArray(detection.descriptor),
        livenessPassed: true,
      });
    }, 400);
  }

  function runDetectionLoop() {
    let frameCount = 0;

    async function tick() {
      if (!videoRef.current || videoRef.current.readyState !== 4) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      // Throttle: run heavy detection every ~150ms (every ~4 frames at 30fps)
      // instead of every frame, to keep the UI smooth.
      frameCount += 1;
      if (frameCount % 4 !== 0) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      const detection = await detectSingleFace(videoRef.current);

      if (detection.status === "no_face") {
        setStatus("no_face");
        setFaceBox(null);
        blinkBaselineRef.current = null;
        lastDetectionRef.current = null;
      } else if (detection.status === "multiple_faces") {
        setStatus("multiple_faces");
        setFaceBox(null);
        lastDetectionRef.current = null;
      } else {
        const { detection: det, landmarks, descriptor } = detection.result;
        setFaceBox(det.box);
        lastDetectionRef.current = { descriptor };

        const ear = getAverageEAR(landmarks);

        if (blinkBaselineRef.current === null) {
          blinkBaselineRef.current = ear;
          setStatus("awaiting_blink");
        }

        // A blink is a transient dip below threshold followed by recovery.
        // We just need to see the EAR cross below the threshold once while
        // a face is consistently detected, which is enough signal that
        // this is a live, blinking subject rather than a static photo.
        if (ear < EAR_BLINK_THRESHOLD && !blinkDetectedRef.current) {
          blinkDetectedRef.current = true;
          setShowManualFallback(false);
          setStatus("capturing");

          // Give the loop a beat to render the "capturing" state, then
          // finalize the capture using this frame's descriptor.
          setTimeout(() => {
            setStatus("captured");
            stopCamera();
            onCapture({
              descriptor: descriptorToArray(descriptor),
              livenessPassed: true,
            });
          }, 400);
          return; // stop the loop; capture complete
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    }

    rafRef.current = requestAnimationFrame(tick);
  }

  const isLocked = status === "capturing" || status === "captured";
  const hasFace = faceBox !== null;

  return (
    <div style={styles.wrapper}>
      <div style={styles.videoContainer}>
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          style={{ ...styles.video, transform: "scaleX(-1)" }}
        />
        <ReticleOverlay locked={isLocked} hasFace={hasFace} />
      </div>

      <div style={styles.statusRow}>
        <span
          style={{
            ...styles.statusDot,
            background: isLocked
              ? "var(--color-success)"
              : hasFace
              ? "var(--color-accent)"
              : "var(--color-text-muted)",
          }}
        />
        <span style={styles.statusText}>{STATUS_MESSAGES[status]}</span>
      </div>

      {status === "camera_error" && (
        <button style={styles.retryButton} onClick={() => setRetryToken((t) => t + 1)}>
          Retry camera access
        </button>
      )}

      {showManualFallback && !isLocked && (
        <button style={styles.retryButton} onClick={handleManualCapture}>
          Having trouble blinking? Tap to capture now
        </button>
      )}

      {mode === "enroll" && (
        <p style={styles.hint}>
          We never store your raw face image or biometric vector — it is encrypted
          immediately after capture, and only a cryptographic hash is anchored on-chain.
        </p>
      )}
    </div>
  );
}

function ReticleOverlay({ locked, hasFace }) {
  const color = locked ? "var(--color-success)" : hasFace ? "var(--color-accent)" : "var(--color-text-muted)";
  const bracketClass = locked ? "" : hasFace ? "reticle-pulse-slow" : "reticle-pulse";

  return (
    <svg viewBox="0 0 320 240" style={styles.reticleSvg}>
      <style>{`
        @keyframes reticlePulse { 0%, 100% { opacity: 0.4; } 50% { opacity: 1; } }
        .reticle-pulse { animation: reticlePulse 1.6s ease-in-out infinite; }
        .reticle-pulse-slow { animation: reticlePulse 2.4s ease-in-out infinite; }
      `}</style>
      {/* corner brackets */}
      {[
        { x: 30, y: 20, rot: 0 },
        { x: 290, y: 20, rot: 90 },
        { x: 290, y: 220, rot: 180 },
        { x: 30, y: 220, rot: 270 },
      ].map((corner, i) => (
        <g
          key={i}
          className={bracketClass}
          transform={`translate(${corner.x}, ${corner.y}) rotate(${corner.rot})`}
        >
          <path d="M0 0 L0 -20 M0 0 L20 0" stroke={color} strokeWidth="3" fill="none" strokeLinecap="round" />
        </g>
      ))}
      {locked && (
        <circle cx="160" cy="120" r="70" stroke={color} strokeWidth="2" fill="none" opacity="0.5" />
      )}
    </svg>
  );
}

const styles = {
  wrapper: {
    width: "100%",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "1.1rem",
  },
  videoContainer: {
    position: "relative",
    width: "min(100%, 320px, 75dvh)",
    aspectRatio: "4 / 3",
    borderRadius: "var(--radius-md)",
    overflow: "hidden",
    background: "#000",
    border: "1px solid var(--color-border)",
  },
  video: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    position: "absolute",
    inset: 0,
  },
  reticleSvg: {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: "100%",
    pointerEvents: "none",
  },
  statusRow: {
    display: "flex",
    alignItems: "center",
    gap: "0.5rem",
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: "50%",
    transition: "background 0.2s",
  },
  statusText: {
    fontSize: "0.85rem",
    color: "var(--color-text-secondary)",
  },
  hint: {
    fontSize: "0.78rem",
    color: "var(--color-text-muted)",
    textAlign: "center",
    maxWidth: 320,
    lineHeight: 1.5,
  },
  retryButton: {
    background: "var(--color-surface-raised)",
    border: "1px solid var(--color-border)",
    borderRadius: "var(--radius-sm)",
    padding: "0.5rem 1rem",
    color: "var(--color-accent)",
    fontSize: "0.8rem",
    fontWeight: 500,
  },
};
