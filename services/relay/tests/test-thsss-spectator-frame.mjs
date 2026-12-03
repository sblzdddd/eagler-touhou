import assert from "node:assert/strict";
import test from "node:test";
import { isSpectatorFrameForRoom } from "../src/spectator-frame.mjs";

function frame(playerCount, abi) {
  const bytes = Buffer.alloc(24 + playerCount * 12);
  bytes.set([0x45, 0x53, 0x4e, 0x50, 4, 3, playerCount, 0]);
  bytes.writeUInt32LE(4, 16);
  bytes.writeUInt32LE(abi, 20);
  return bytes;
}

test("thsss spectator frames use the S marker", () => {
  assert.equal(isSpectatorFrameForRoom("thsssmp-1", frame(2, 1), 2), true);
  assert.equal(isSpectatorFrameForRoom("thsssmp-1", frame(3, 2), 3), true);
  assert.equal(isSpectatorFrameForRoom("thsssmp-1", frame(2, 1), 3), false);
  assert.equal(isSpectatorFrameForRoom("th06mp-1", frame(2, 1), 2), false);
});
