// Byte door for the connector installed on globalThis.__eaglerPeerTransport.
// The production send and poll EM_JS bodies read a wasm heap; this door takes
// the same Uint8Array the connector already queues.

function state() {
  return globalThis.__eaglerPeerTransport || null;
}

export function transportOutcome(current = state()) {
  if (!current || current.closed || current.disconnected !== true) return null;
  return current.remoteLeft === true ? "settle" : "room";
}

export function sendPacket(bytes) {
  const current = state();
  const payload = bytes instanceof Uint8Array ? bytes : null;
  if (!current || current.failed || current.disconnected || current.rtcReplacing || !payload?.byteLength) return false;
  try {
    if (current.route === "relay" || current.route === "spectator") {
      if (current.relay?.readyState !== WebSocket.OPEN) return false;
      current.relay.send(payload);
      return true;
    }
    if (current.route === "rtc") {
      for (const peer of current.peers.values()) {
        const channel = peer.inputDc;
        if (channel?.readyState !== "open" || (peer.adaptive && !peer.adaptive.canSend(false, payload.byteLength))) return false;
      }
      for (const peer of current.peers.values()) {
        if (peer.adaptive) {
          if (!peer.adaptive.send(payload, false)) return false;
        } else peer.inputDc.send(payload);
        peer.lastInputSentAt = Date.now();
      }
      return true;
    }
  } catch (error) {
    current.fail?.(String(error));
  }
  return false;
}

export function sendSpectatorPacket(bytes) {
  const current = state();
  const payload = bytes instanceof Uint8Array ? bytes : null;
  if (!current || current.closed || current.spectatorStopped || !payload?.byteLength) return false;
  if (current.relay?.readyState !== WebSocket.OPEN || (current.flushSpectatorSession && !current.flushSpectatorSession())) return false;
  const queued = Number(current.relay.bufferedAmount || 0);
  if (queued > 0 && queued + payload.byteLength + 1 > 65536) return false;
  try {
    const envelope = new Uint8Array(payload.byteLength + 1);
    envelope[0] = 0xe8;
    envelope.set(payload, 1);
    current.relay.send(envelope);
    return true;
  } catch {
    return false;
  }
}

export function beginSpectatorSession(sessionId, seed) {
  const current = state();
  const value = seed >>> 0;
  if (!current || current.closed || !current.retainSpectatorHistory || value > 65535) return;
  const session = (sessionId >> 32n).toString(16).padStart(8, "0") + (sessionId & 0xffffffffn).toString(16).padStart(8, "0");
  if (current.spectatorSession?.session === session && current.spectatorSession.seed === value) return;
  const generation = current.spectatorSession ? current.spectatorSession.generation + 1 : 0;
  current.spectatorSession = current.pendingSpectatorSession = { type: "spectator-session", session, seed: value, generation };
  current.spectatorStopped = false;
  if (current.replayTimer) clearTimeout(current.replayTimer);
  current.replayTimer = null;
  current.sharedReplaySession = null;
  current.flushSpectatorSession?.();
}

export function pollPacket() {
  const current = state();
  if (!current?.received) return null;
  const head = current.receivedHead || 0;
  const packet = current.received[head];
  if (!packet) return null;
  current.received[head] = undefined;
  current.receivedHead = head + 1;
  if (typeof current.receivedBytes === "number") current.receivedBytes -= packet.byteLength;
  if (current.receivedHead >= 256 && current.receivedHead * 2 >= current.received.length) {
    current.received = current.received.slice(current.receivedHead);
    current.receivedHead = 0;
  } else if (current.receivedHead >= current.received.length) {
    current.received.length = 0;
    current.receivedHead = 0;
  }
  return packet instanceof Uint8Array ? packet : new Uint8Array(packet);
}

export function closeTransport() {
  const current = state();
  const legacy = current?.legacyGlobal;
  try { current?.close?.(); } catch { /* the next launch replaces it */ }
  globalThis.__eaglerPeerTransport = null;
  if (legacy) globalThis[legacy] = null;
}
