import test from "node:test";
import assert from "node:assert/strict";
import { createMotion, noseOffset } from "../src/utils/motion.js";

function sequence(method, ear = 0.21) {
  const motion = createMotion(method);
  let time = 0;
  const frame = (yaw = 0, eyes = ear, elapsed = 160) =>
    motion.observe({ yaw, ear: eyes, time: (time += elapsed) });
  assert.equal(motion.needsDescriptor, true);
  for (let i = 0; i < 3; i++) assert.equal(frame(), "center");
  assert.equal(frame(), method);
  assert.equal(motion.needsDescriptor, false);
  return { motion, frame };
}

for (const sign of [-1, 1]) {
  test("head turn and return, direction " + sign, () => {
    const { frame, motion } = sequence("turn");
    assert.equal(frame(sign * .14), "turn");
    assert.equal(frame(sign * .15), "return");
    assert.equal(frame(sign * .14), "return");
    assert.equal(motion.needsDescriptor, true);
    assert.equal(frame(.02), "return");
    assert.equal(frame(), "complete");
  });
}

test("calibrated blink works below the previous fixed threshold and at slow frame rates", () => {
  for (const ear of [.18, .22, .35]) {
    const { frame, motion } = sequence("blink", ear);
    assert.equal(frame(0, ear * .6, 450), "open");
    assert.equal(motion.needsDescriptor, true);
    assert.equal(frame(0, ear, 450), "open");
    assert.equal(frame(0, ear, 450), "complete");
  }
});

test("steady face, jitter and a single stray pose do not complete capture", () => {
  for (const method of ["turn", "blink"]) {
    const { frame } = sequence(method);
    for (let i = 0; i < 50; i++) assert.equal(frame(.02, .2), method);
    assert.equal(frame(.14), method);
    assert.equal(frame(), method);
  }
});

test("face loss and long gaps discard progress", () => {
  const { motion, frame } = sequence("blink");
  assert.equal(frame(0, .1), "open");
  motion.reset();
  assert.equal(frame(), "center");
  assert.equal(frame(0, .22, 3500), "restart");
  assert.equal(frame(), "center");
});

test("offset is invariant under translation, scale and roll", () => {
  for (const [x, y] of [[10, 0], [60, 80]]) {
    const pt = t => ({x: 120 + t*x, y: 200 + t*y});
    const offset = noseOffset({
      getLeftEye: () => [pt(0)],
      getRightEye: () => Array(4).fill(pt(1)),
      getNose: () => Array(4).fill(pt(.65)),
    });
    assert.ok(Math.abs(offset - .15) < .0001);
  }
});
