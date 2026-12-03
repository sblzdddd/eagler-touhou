import assert from "node:assert/strict";
import test from "node:test";
import { createFileBridge } from "../../wwwroot/host/storage/files.mjs";
import { createCoopRecorder, decodeCoopReplay, describeCoopReplay } from "../../wwwroot/host/replay/coop-replay.mjs";

test("a coop replay keeps every seat and round-trips", () => {
  const recorded = createCoopRecorder({
    playerCount: 2,
    difficulty: 5,
    seed: 11,
    loadouts: [{ character: 0, shot: 0 }, { character: 4, shot: 1 }],
  });
  recorded.push({ frame: 0, inputs: [{ buttons: 1, x: 1.5, y: -2, unlimited: false }, { buttons: 128, x: 0, y: 0, unlimited: true }] });
  recorded.push({ frame: 1, inputs: [{ buttons: 16, x: 0, y: 0, unlimited: false }, { buttons: 0, x: 0.25, y: 0.5, unlimited: false }] });
  const decoded = decodeCoopReplay(recorded.bytes());
  assert.equal(decoded.playerCount, 2);
  assert.equal(decoded.difficulty, 5);
  assert.equal(decoded.seed, 11);
  assert.deepEqual(decoded.loadouts[1], { character: 4, shot: 1 });
  assert.equal(decoded.frames[0][0].buttons, 1);
  assert.equal(decoded.frames[0][1].unlimited, true);
  assert.equal(decoded.frames[1][1].x, new Float32Array([0.25])[0]);
  const description = describeCoopReplay(recorded.bytes());
  const saved = recorded.take();
  assert.ok(saved);
  assert.equal(recorded.take(), null);
  assert.equal(description.character, 0);
  assert.deepEqual(description.stages, [{ id: 1, label: "St1" }]);
});

test("the file list accepts a coop replay name", async () => {
  const replies = [];
  const bridge = createFileBridge({
    getRuntime: () => ({ saves: { "Replay/thSSS_01.sssm": "QQ==", "Replay/thSSS_01.rpy": "QQ==" } }),
    reply(_message, _ok, body) { replies.push(body); },
  });
  await bridge.handle({ command: "list" });
  assert.deepEqual(replies[0].files.map((file) => file.path).sort(), ["replay/thSSS_01.rpy", "replay/thSSS_01.sssm"]);
});
