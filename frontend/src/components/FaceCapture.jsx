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
  const [status, setStatus] = useState("loading_models");
  const [faceBox, setFaceBox] = useState(null);

  const [retryToken, setRetryToken] = useState(0);
  const [prompt, setPrompt] = useState("");

  const stopCamera = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let baseline = 0;
    let closed = false;
    let remaining = 1 + (crypto.getRandomValues(new Uint8Array(1))[0] % 2);
    const reset = remaining;
    let reference = null;

    function fail() {
      if (cancelled) return;
      stopCamera();
      setStatus("camera_error");
    }

    async function tick() {
      if (cancelled) return;
      const video = videoRef.current;
      if (video?.readyState >= 2) {
        const detection = await detectSingleFace(video);
        if (cancelled) return;
        if (detection.status !== "ok") {
          baseline = 0;
          closed = false;
          remaining = reset;
          reference = null;
          setStatus(detection.status);
          setFaceBox(null);
        } else {
          const { detection: det, landmarks, descriptor } = detection.result;
          setFaceBox(det.box);
          const ear = getAverageEAR(landmarks);
          if (reference && Math.hypot(...descriptor.map((v, i) => v - reference[i])) > 0.55) {
            baseline = 0;
            closed = false;
            remaining = reset;
            reference = null;
          }
          if (!baseline && ear >= EAR_BLINK_THRESHOLD) {
            baseline = ear;
            reference = descriptor;
          } else if (baseline && ear < Math.min(EAR_BLINK_THRESHOLD, baseline * 0.78)) {
            closed = true;
          } else if (closed && ear >= baseline * 0.88) {
            closed = false;
            remaining--;
          }
          setStatus("awaiting_blink");
          setPrompt(!baseline ? "Look straight ahead with eyes open" : closed ? "Open your eyes" :
            remaining === 2 ? "Blink twice, slowly" : "Blink once, slowly");
          if (!remaining) {
            setStatus("captured");
            stopCamera();
            onCapture({ descriptor: descriptorToArray(descriptor), livenessPassed: true });
            return;
          }
        }
      }
      rafRef.current = requestAnimationFrame(() => tick().catch(fail));
    }

    async function setup() {
      setStatus("loading_models");
      setFaceBox(null);
      await loadFaceModels();
      if (cancelled) return;
      setStatus("starting_camera");
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 480, height: 360, facingMode: "user" },
      });
      if (cancelled) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      if (cancelled) return;
      setStatus("positioning");
      await tick();
    }

    if (autoStart) setup().catch(fail);
    return () => {
      cancelled = true;
      stopCamera();
    };
    // Keep a capture running through parent rerenders.
  }, [autoStart, retryToken, stopCamera]);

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
        <span style={styles.statusText}>{status === "awaiting_blink" ? prompt : STATUS_MESSAGES[status]}</span>
      </div>

      {status === "camera_error" && (
        <button style={styles.retryButton} onClick={() => setRetryToken((t) => t + 1)}>
          Retry camera access
        </button>
      )}

      {hasFace && <p className="fine">One face detected · 68 landmarks · 128 values</p>}

      {mode === "enroll" && (
        <p style={styles.hint}>
          The camera stays local. Your encrypted template is stored off-chain.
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
