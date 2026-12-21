// Sideways nose displacement in eye-width units, projected along the eye
// line so camera roll, moving closer and sliding sideways have little effect.
export function noseOffset(landmarks) {
  const a = landmarks.getLeftEye()[0];
  const b = landmarks.getRightEye()[3];
  const tip = landmarks.getNose()[3];
  const dx = b.x - a.x, dy = b.y - a.y;
  return ((tip.x - a.x) * dx + (tip.y - a.y) * dy) / (dx * dx + dy * dy) - 0.5;
}

export function createMotion(method) {
  const turn = method === "turn";
  let samples = [];
  let baseline;
  let movedAt;
  let side = 0;
  let lastTime;
  let confirmations = 0;

  function reset() {
    samples = [];
    baseline = movedAt = lastTime = undefined;
    side = confirmations = 0;
  }

  return {
    reset,
    get needsDescriptor() { return samples.length === 0 || movedAt !== undefined; },
    observe({ ear, yaw, time }) {
      if (!Number.isFinite(yaw) || (!turn && !Number.isFinite(ear)) ||
          time - lastTime > 2500 || time - movedAt > 6000) {
        reset();
        return "restart";
      }
      lastTime = time;
      if (baseline === undefined) {
        if (Math.abs(yaw) > 0.12 || (!turn && ear < 0.135)) {
          reset();
          return "center";
        }
        samples.push(turn ? yaw : ear);
        if (samples.length < 4) return "center";
        const sorted = [...samples].sort((a, b) => a - b);
        baseline = (sorted[1] + sorted[2]) / 2;
        return turn ? "turn" : "blink";
      }
      const delta = yaw - baseline;
      if (movedAt === undefined) {
        if (turn) {
          if (Math.abs(delta) < 0.105) side = 0;
          else if (side === Math.sign(delta)) movedAt = time;
          else side = Math.sign(delta);
        } else {
          if (Math.abs(yaw) > 0.16) {
            reset();
            return "restart";
          }
          if (ear < baseline * 0.76) movedAt = time;
          else baseline = 0.95 * baseline + 0.05 * Math.min(ear, baseline * 1.12);
        }
      }
      if (movedAt === undefined) return turn ? "turn" : "blink";
      const returned = turn ? Math.abs(delta) < 0.055 && Math.abs(yaw) < 0.12
                            : ear >= baseline * 0.9 && Math.abs(yaw) < 0.12;
      confirmations = returned ? confirmations + 1 : 0;
      if (confirmations >= 2) return "complete";
      return turn ? "return" : "open";
    },
  };
}
