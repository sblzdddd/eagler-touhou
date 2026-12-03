import assert from "node:assert/strict";
import test from "node:test";
import { decodePacket, encodeInputPacket, encodeSpectatorFrame } from "../../wwwroot/host/netplay/packets.mjs";

const sample = (buttons) => ({ buttons, x: 0, y: 0, unlimited: false, analogMode: 0 });

test("input packets round-trip the redundant tail", () => {
  const bytes = encodeInputPacket({
    sessionId: 0x11n,
    sequence: 4,
    ackSequence: 3,
    latestFrame: 6,
    ackFrame: 0xffffffff,
    firstInputFrame: 5,
    senderFrame: 6,
    frameAdvantage: -2,
    senderPlayer: 1,
    playerCount: 3,
    inputs: [sample(1), sample(128)],
  });
  assert.equal(bytes.length, 44 + 24);
  assert.equal(String.fromCharCode(...bytes.subarray(0, 4)), "ESNP");
  const packet = decodePacket(bytes);
  assert.equal(packet.type, "input");
  assert.equal(packet.sessionId, 0x11n);
  assert.equal(packet.senderPlayer, 1);
  assert.equal(packet.firstInputFrame, 5);
  assert.equal(packet.inputs[1].buttons, 128);
  assert.equal(packet.frameAdvantage, -2);
  assert.equal(decodePacket(bytes.subarray(0, bytes.length - 1)), null);
});

test("spectator frames carry every confirmed seat", () => {
  const bytes = encodeSpectatorFrame({
    sessionId: 9n,
    frame: 2,
    gameplayAbi: 1,
    playerCount: 2,
    inputs: [sample(1), sample(2)],
  });
  const packet = decodePacket(bytes);
  assert.equal(packet.type, "spectator");
  assert.equal(packet.frame, 2);
  assert.deepEqual(packet.inputs.map((input) => input.buttons), [1, 2]);
});
