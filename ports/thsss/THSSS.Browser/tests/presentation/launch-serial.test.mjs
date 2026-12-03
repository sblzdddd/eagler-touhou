import assert from "node:assert/strict";
import test from "node:test";
import { launchStamp } from "../../wwwroot/host/presentation/launch-serial.mjs";

test("a room launch echoes the serial the launcher is waiting for", () => {
  assert.deepEqual(launchStamp(undefined), {});
  assert.deepEqual(launchStamp(7), { launchSerial: 7 });
  assert.throws(() => launchStamp(0), /launchSerial is invalid/);
});
