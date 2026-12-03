import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extractPeerConnect, renderPeerConnect } from "../../scripts/extract-peer-connect.mjs";
import { connectPeer, connectSpectator } from "../../wwwroot/host/netplay/peer-connect.mjs";

const here = dirname(fileURLToPath(import.meta.url));

test("the browser connector stays on the production EM_JS body", async () => {
  const source = await readFile(resolve(here, "../../../../../common/src/netplay/BrowserPeerTransport.cpp"), "utf8");
  const current = await readFile(resolve(here, "../../wwwroot/host/netplay/peer-connect.mjs"), "utf8");
  assert.equal(current, renderPeerConnect(extractPeerConnect(source)));
});

test("a tag outside the connector alphabet does not open a socket", () => {
  assert.equal(connectPeer("ws://127.0.0.1/play", "bad tag", 0, 2, 0), 0);
  assert.equal(connectSpectator("ws://127.0.0.1/play", "watch", "bad tag", 2, 0), 0);
});
