import assert from "node:assert/strict";
import test from "node:test";
import { frameInput } from "../../wwwroot/host/netplay/frame-input.mjs";
import { createDelayLockstep } from "../../wwwroot/host/netplay/lockstep.mjs";

test("a seat sample keeps the launcher gamepad bit order", () => {
  const down = new Set(["Z", "Left", "ShiftKey"]);
  assert.deepEqual(frameInput((name) => down.has(name), { x: 1.5, y: -2, unlimited: true }), {
    buttons: 1 | 64 | 4,
    x: 1.5,
    y: -2,
    unlimited: true,
  });
  assert.equal(frameInput((name) => name === "R").buttons, 2048);
  assert.equal(frameInput(() => false, { x: 0.1, y: -0.1 }).x, new Float32Array([0.1])[0]);
  assert.equal(frameInput(() => false, { x: 0.1, y: -0.1 }).y, new Float32Array([-0.1])[0]);
});

test("delay lockstep releases a frame only after every seat confirms it", () => {
  const room = createDelayLockstep({ playerCount: 2, localPlayer: 0, delay: 2 });
  assert.deepEqual(room.pump().map((step) => step.frame), [0, 1]);
  const shot = frameInput(() => false);
  shot.buttons = 1;
  assert.equal(room.capture(shot), 2);
  assert.equal(room.capture(frameInput(() => false)), 3);
  room.remote(1, 2, frameInput(() => false));
  const first = room.pump();
  assert.equal(first.length, 1);
  assert.equal(first[0].frame, 2);
  assert.equal(first[0].inputs[0].buttons, 1);
  assert.equal(first[0].inputs[1].buttons, 0);
  assert.deepEqual(room.pump(), []);
  room.remote(1, 3, frameInput(() => false));
  assert.equal(room.pump()[0].frame, 3);
});

test("a conflicting remote sample is rejected and a third seat waits", () => {
  const pair = createDelayLockstep({ playerCount: 2, localPlayer: 0, delay: 0 });
  pair.capture(frameInput(() => false));
  assert.throws(() => pair.remote(0, 0, frameInput(() => false)), /Local input/);
  const held = frameInput(() => false);
  held.buttons = 2;
  pair.remote(1, 0, frameInput(() => false));
  assert.throws(() => pair.remote(1, 0, held), /conflict/);

  const trio = createDelayLockstep({ playerCount: 3, localPlayer: 1, delay: 1 });
  trio.capture(frameInput(() => false));
  trio.remote(0, 1, frameInput(() => false));
  assert.deepEqual(trio.pump().map((step) => step.frame), [0]);
  trio.remote(2, 1, frameInput(() => false));
  assert.equal(trio.pump().at(-1).frame, 1);
});
