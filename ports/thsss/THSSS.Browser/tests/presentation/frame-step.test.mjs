import assert from "node:assert/strict";
import test from "node:test";
import { pauseHiddenFrame } from "../../wwwroot/host/presentation/frame-step.mjs";

test("a hidden page pauses unless lockstep still has to tick", { timeout: 1_000 }, () => {
  assert.equal(pauseHiddenFrame(true, false), true);
  assert.equal(pauseHiddenFrame(true, true), false);
  assert.equal(pauseHiddenFrame(false, false), false);
  assert.equal(pauseHiddenFrame(false, true), false);
});
