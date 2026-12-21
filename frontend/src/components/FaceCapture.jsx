import { useEffect, useRef, useState, useCallback } from "react";
import {
  loadFaceModels,
  detectSingleFace,
  getAverageEAR,
  descriptorToArray,
} from "../utils/faceRecognition";

import { createMotion, noseOffset } from "../utils/motion";

const STATUS_MESSAGES = {
  loading_models: "Loading detection models...",
  starting_camera: "Starting camera...",
  positioning: "Position your face in the frame",
  no_face: "No face detected — move into view",
  multiple_faces: "Only one person should be in frame",
  center: "Look straight at the camera and hold still",
  restart: "Let’s try again. Look straight at the camera.",
  turn: "Turn your head slightly to either side and hold",
  return: "Turn detected. Face forward again",
  blink: "Close your eyes for a moment, then reopen",
  open: "Closure detected. Open your eyes",
  captured: "Capture complete",
  camera_error: "Could not access camera. Check permissions and try again.",
};

export default function FaceCapture({ onCapture, mode = "enroll", autoStart = true }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const [status, setStatus] = useState("loading_models");
  const [faceBox, setFaceBox] = useState(null);

  const [retryToken, setRetryToken] = useState(0);
  const [method, setMethod] = useState("turn");
  const motion = useRef(null);
  const captureRef = useRef(onCapture);
  useEffect(() => {
    captureRef.current = onCapture;
  }, [onCapture]);

  function chooseMethod(next) {
    motion.current = createMotion(next);
    setMethod(next);
    setStatus("positioning");
    setFaceBox(null);
  }

  const stopCamera = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    motion.current ??= createMotion("turn");
    motion.current.reset();
    let reference = null;
    let lastFrame = -1;

    function fail() {
      if (cancelled) return;
      stopCamera();
      setStatus("camera_error");
    }

    async function tick() {
      if (cancelled) return;
      const video = videoRef.current;
      if (video?.readyState >= 2 && video.currentTime !== lastFrame) {
        lastFrame = video.currentTime;
        const tracker = motion.current;
        const time = performance.now();
        const detection = await detectSingleFace(video, tracker.needsDescriptor);
        if (cancelled) return;
        if (tracker !== motion.current) {
          reference = null;
        } else if (detection.status !== "ok") {
          tracker.reset();
          reference = null;
          setStatus(detection.status);
          setFaceBox(null);
        } else {
          const { detection: det, landmarks, descriptor } = detection.result;
          setFaceBox(det.box);
          const stage = tracker.observe({
            ear: getAverageEAR(landmarks), yaw: noseOffset(landmarks), time,
          });
          if ((tracker.needsDescriptor && stage === "center") || stage === "restart") {
            reference = null;
          } else if (descriptor && stage === "center") {
            reference = descriptor;
          }
          if (stage === "complete") {
            const distance = reference && descriptor
              ? Math.hypot(...descriptor.map((v, i) => v - reference[i])) : Infinity;
            if (distance <= 0.55) {
              setStatus("captured");
              stopCamera();
              captureRef.current({ descriptor: descriptorToArray(descriptor), livenessPassed: true });
              return;
            }
            tracker.reset();
            reference = null;
            setStatus("restart");
          } else {
            setStatus(stage);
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

  const isLocked = status === "captured";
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

      <div role="status" style={styles.statusRow}>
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
        <span style={styles.statusText}>{status === "center" && method === "blink" ? "Hold still with your eyes open" : STATUS_MESSAGES[status]}</span>
      </div>

      {status === "camera_error" && (
        <button style={styles.retryButton} onClick={() => setRetryToken((t) => t + 1)}>
          Retry camera access
        </button>
      )}

      {!isLocked && status !== "camera_error" && (
        <div className="motion-picker" role="group" aria-label="Camera check">
          {["turn", "blink"].map(option => (
            <button key={option} type="button" aria-pressed={method === option}
              onClick={() => chooseMethod(option)}>
              {option === "turn" ? "Head turn" : "Single blink"}
            </button>
          ))}
        </div>
      )}
      {hasFace && <p style={styles.hint}>Keep your face in the frame. Tap either method to restart.</p>}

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
