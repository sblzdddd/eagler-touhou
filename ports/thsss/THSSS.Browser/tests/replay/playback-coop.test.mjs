import assert from "node:assert/strict";
import test from "node:test";
import { encodeCoopReplay } from "../../wwwroot/host/replay/coop-replay.mjs";
import { createReplayPlayback } from "../../wwwroot/host/replay/playback.mjs";

function base64(bytes) {
  let text = "";
  for (const value of bytes) text += String.fromCharCode(value);
  return btoa(text);
}

test("a coop replay opens without waiting for the single-player menu", async () => {
  const bytes = encodeCoopReplay({
    playerCount: 2,
    difficulty: 1,
    seed: 4,
    loadouts: [{ character: 0, shot: 0 }, { character: 1, shot: 0 }],
    frames: [[{ buttons: 1, x: 0, y: 0, unlimited: false }, { buttons: 0, x: 0, y: 0, unlimited: false }]],
  });
  let ready = 0;
  let rewound = 0;
  const previous = globalThis.requestAnimationFrame;
  const previousDocument = globalThis.document;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.document = { hidden: false };
  try {
    const playback = createReplayPlayback({
      getRuntime: () => ({
        saves: { "Replay/thSSS_01.sssm": base64(bytes) },
        host: {
          ReplayReady: () => { ready += 1; return false; },
          SetNetplaySeed() {},
          SetNetplayCourse() {},
          SetNetplayRoster() {},
          RewindMatch() { rewound += 1; },
          Simulate() {},
          ApplyConfirmed() {},
          ApplyConfirmedTouch() {},
        },
      }),
      emit() {},
      stopLoop() {},
    });
    await playback.command({ action: "open", path: "Replay/thSSS_01.sssm", stage: 1 });
    assert.equal(ready, 0);
    assert.equal(rewound, 1);
    playback.close();
  } finally {
    globalThis.requestAnimationFrame = previous;
    globalThis.document = previousDocument;
  }
});
