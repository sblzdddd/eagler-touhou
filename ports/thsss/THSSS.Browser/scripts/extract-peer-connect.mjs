// Lift the production browser peer connector out of the Emscripten EM_JS
// bodies. NativeAOT cannot link that C++, and the connector itself is JS.

import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const sourcePath = resolve(here, "../../../../common/src/netplay/BrowserPeerTransport.cpp");
const outputPath = resolve(here, "../wwwroot/host/netplay/peer-connect.mjs");

export function extractPeerConnect(source) {
  function body(marker) {
    const start = source.indexOf(marker);
    const begin = start < 0 ? -1 : source.indexOf("{", start);
    const end = begin < 0 ? -1 : source.indexOf("\n});", begin);
    if (begin < 0 || end < 0) throw new Error(`Peer connector no longer contains ${marker}`);
    return source.slice(begin, end + 2);
  }
  const player = body("EM_JS(int, eagler_peer_connect,");
  const spectator = body("EM_JS(int, eagler_spectator_connect,");
  if (!player.includes("openSignal") || !player.includes("return 1;")) {
    throw new Error("Player connector extract is incomplete");
  }
  if (!spectator.includes("route: 'spectator'") || !spectator.includes("return 1;")) {
    throw new Error("Spectator connector extract is incomplete");
  }
  return { player, spectator };
}

function heapHelper() {
  return `function writeHeap(entries) {
  const heap = new Uint8Array(4096);
  const encode = new TextEncoder();
  for (const [at, text] of entries) {
    const bytes = encode.encode(String(text));
    if (at < 0 || at + bytes.length >= heap.length) throw new Error("Peer argument does not fit");
    heap.set(bytes, at);
    heap[at + bytes.length] = 0;
  }
  return heap;
}
`;
}

export function renderPeerConnect(parts) {
  return `// Generated from common/src/netplay/BrowserPeerTransport.cpp.
// Regenerate with THSSS.Browser/scripts/extract-peer-connect.mjs.
${heapHelper()}
export function connectPeer(relayUrl, tag, localPlayer, playerCount, stageSpectatorHistory = 0) {
  const HEAPU8 = writeHeap([[0, relayUrl], [2048, tag]]);
  const Module = globalThis.Module ?? { eaglerOptions: {} };
  const invoke = (relayUrlPtr, tagPtr, localPlayer, playerCount, stageSpectatorHistory) => ${parts.player};
  return invoke(0, 2048, localPlayer | 0, playerCount | 0, stageSpectatorHistory | 0);
}

export function connectSpectator(relayUrl, spectatorId, tag, playerCount, stageSpectatorHistory = 0) {
  const HEAPU8 = writeHeap([[0, relayUrl], [1024, spectatorId], [2048, tag]]);
  const Module = globalThis.Module ?? { eaglerOptions: {} };
  const invoke = (relayUrlPtr, spectatorIdPtr, tagPtr, playerCount, stageSpectatorHistory) => ${parts.spectator};
  return invoke(0, 1024, 2048, playerCount | 0, stageSpectatorHistory | 0);
}
`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const source = await readFile(sourcePath, "utf8");
  await writeFile(outputPath, renderPeerConnect(extractPeerConnect(source)));
}
