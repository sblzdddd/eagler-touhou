import assert from "node:assert/strict";
import test from "node:test";
import { transportOutcome } from "../../wwwroot/host/netplay/transport.mjs";

test("a peer leaving settles locally and our own drop returns to the room", () => {
  assert.equal(transportOutcome(null), null);
  assert.equal(transportOutcome({ disconnected: true, closed: true, remoteLeft: true }), null);
  assert.equal(transportOutcome({ disconnected: true, closed: false, remoteLeft: true }), "settle");
  assert.equal(transportOutcome({ disconnected: true, closed: false, remoteLeft: false }), "room");
});
