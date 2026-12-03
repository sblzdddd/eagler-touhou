// Cooperative delay lockstep over the shared browser peer connector.
// Confirmed frames are the only samples a seat is allowed to simulate.

import { createDelayLockstep } from "./lockstep.mjs";
import { decodePacket, encodeInputPacket, encodeSpectatorFrame } from "./packets.mjs";
import { beginSpectatorSession, closeTransport, pollPacket, sendPacket, sendSpectatorPacket } from "./transport.mjs";
import { connectPeer, connectSpectator } from "./peer-connect.mjs";

const neutral = () => ({ buttons: 0, x: 0, y: 0, unlimited: false, analogMode: 0 });

function runId(relayUrl) {
  try {
    const run = new URL(relayUrl, "http://127.0.0.1").searchParams.get("run") || "thsss";
    return /^[A-Za-z0-9_-]{1,64}$/.test(run) ? run : "thsss";
  } catch {
    return "thsss";
  }
}

export function createNetplaySession({
  relayUrl,
  tag = "thsss",
  playerCount,
  localPlayer,
  delay,
  seed,
  spectator = false,
  spectatorId = "",
  io = null,
  connect = connectPeer,
  connectWatch = connectSpectator,
  onError = () => {},
}) {
  const sessionId = BigInt(seed >>> 0);
  const lockstep = spectator ? null : createDelayLockstep({ playerCount, localPlayer, delay });
  const tail = [];
  const watch = new Map();
  const history = [];
  let sent = 0;
  let sequence = 0;
  let ackSequence = 0;
  let started = false;
  let simulated = -1;
  let rewind = false;
  let stageFrame = -1;
  let stageJump = false;
  let catchTarget = null;
  let joined = false;
  let revision = 0;
  const playback = {
    version: 1,
    run: runId(relayUrl),
    revision: 0,
    min: 0,
    position: 0,
    received: 0,
    edge: 0,
    target: 0,
    paused: false,
    seeking: false,
    following: true,
    catching: false,
    ended: false,
    nodes: [{ id: 1, kind: "stage", frame: 0, stage: 1, bossSlots: 0 }],
  };

  function door() {
    return io || {
      send: sendPacket,
      poll: pollPacket,
      sendSpectator: sendSpectatorPacket,
      hasSpectators: () => (globalThis.__eaglerPeerTransport?.spectatorCount || 0) > 0,
    };
  }

  function ingest(packet) {
    if (!packet || packet.sessionId !== sessionId) return;
    if (packet.type === "input" && lockstep) {
      if (packet.senderPlayer === localPlayer || packet.playerCount !== playerCount) return;
      ackSequence = Math.max(ackSequence, packet.sequence);
      for (let index = 0; index < packet.inputs.length; index += 1) {
        const frame = packet.firstInputFrame + index;
        const input = packet.inputs[index];
        try {
          lockstep.remote(packet.senderPlayer, frame, input);
        } catch (error) {
          if (!String(error.message || error).includes("conflict")) throw error;
          onError(error);
        }
      }
      return;
    }
    if (packet.type === "spectator" && spectator) {
      if (packet.playerCount !== playerCount || watch.has(packet.frame)) return;
      watch.set(packet.frame, packet.inputs.map((input) => ({ ...input })));
      if (packet.gameplayAbi === 2) noteStage(packet.frame);
      if (packet.frame > playback.received) {
        playback.received = packet.frame;
        playback.edge = packet.frame;
      }
    }
  }

  function drain() {
    const link = door();
    for (let guard = 0; guard < 64; guard += 1) {
      const bytes = link.poll();
      if (!bytes) return;
      ingest(decodePacket(bytes));
    }
  }

  function publishWatch(frames) {
    if (localPlayer !== 0) return;
    for (const confirmed of frames) history.push(confirmed);
    const link = door();
    if (!link.hasSpectators()) {
      sent = 0;
      return;
    }
    beginSpectatorSession(sessionId, seed >>> 0 & 0xffff);
    while (sent < history.length) {
      const confirmed = history[sent];
      const bytes = encodeSpectatorFrame({
        sessionId,
        frame: confirmed.frame,
        gameplayAbi: confirmed.frame === stageFrame ? 2 : 1,
        playerCount,
        inputs: confirmed.inputs,
      });
      if (!bytes || !link.sendSpectator(bytes)) return;
      sent += 1;
    }
  }

  function noteStage(frame) {
    if (!Number.isInteger(frame) || frame < 0 || stageFrame === frame) return;
    stageFrame = frame;
    playback.min = frame;
    playback.nodes = [{ id: 1, kind: "stage", frame, stage: 1, bossSlots: 0 }];
    if (spectator && simulated < frame - 1) {
      simulated = frame - 1;
      stageJump = true;
      rewind = true;
    }
  }

  function armCatch(frame) {
    catchTarget = frame;
    joined = true;
    playback.following = false;
    playback.paused = false;
    playback.target = frame;
    playback.catching = true;
  }

  function finishCatch() {
    if (catchTarget == null || simulated < catchTarget) return;
    catchTarget = null;
    playback.catching = false;
    playback.following = true;
    playback.target = simulated < 0 ? 0 : simulated;
  }

  function consume(max) {
    if (!spectator || playback.paused) return [];
    drain();
    if (stageJump) return [];
    if (!joined && playback.following && catchTarget == null && playback.received > simulated + 1) {
      armCatch(playback.received);
    }
    const catching = catchTarget != null;
    const goal = catching
      ? Math.min(catchTarget, playback.received)
      : (playback.following ? playback.received : Math.min(playback.position, playback.received));
    const out = [];
    const limit = catching || !playback.following ? Math.max(0, max | 0) : 1;
    while (out.length < limit && simulated < goal) {
      const next = simulated + 1;
      const inputs = watch.get(next);
      if (!inputs) break;
      simulated = next;
      out.push({ frame: next, inputs });
    }
    if (catching || playback.following) playback.position = simulated < 0 ? 0 : simulated;
    finishCatch();
    return out;
  }

  function report() {
    if (!spectator) return null;
    drain();
    playback.catching = catchTarget != null;
    playback.target = catchTarget != null ? catchTarget : (playback.following ? playback.received : playback.position);
    const next = revision + 1;
    if (playback.revision === next) return playback;
    playback.revision = next;
    revision = next;
    return playback;
  }

  return {
    get localPlayer() { return localPlayer; },
    get spectator() { return spectator; },
    consume,
    takeRewind() {
      const pending = rewind;
      rewind = false;
      return pending;
    },
    markStage(frame) {
      noteStage(frame);
    },
    takeStageJump() {
      const frame = stageJump ? stageFrame : null;
      stageJump = false;
      return frame;
    },
    start() {
      if (started) return;
      started = true;
      if (io) return;
      const history = spectator || localPlayer === 0 ? 1 : 0;
      const opened = spectator
        ? connectWatch(relayUrl, spectatorId, tag, playerCount, history)
        : connect(relayUrl, tag, localPlayer, playerCount, history);
      if (!opened) throw new Error("Relay session did not open");
    },
    tick(input) {
      if (!lockstep) return [];
      const frame = lockstep.capture(input || neutral());
      tail.push({ frame, input });
      if (tail.length > 32) tail.shift();
      const bytes = encodeInputPacket({
        sessionId,
        sequence,
        ackSequence,
        latestFrame: frame,
        ackFrame: 0xffffffff,
        firstInputFrame: tail[0].frame,
        senderFrame: frame,
        frameAdvantage: 0,
        senderPlayer: localPlayer,
        playerCount,
        inputs: tail.map((item) => item.input),
      });
      if (bytes && door().send(bytes)) sequence = (sequence + 1) >>> 0;
      drain();
      const ready = lockstep.pump();
      publishWatch(ready);
      return ready;
    },
    pull() {
      drain();
      return report();
    },
    playback(message) {
      if (!spectator || message.run !== playback.run) throw new Error("Spectator playback run has changed");
      if (message.action === "pause") {
        playback.paused = true;
        if (catchTarget != null) {
          catchTarget = null;
          playback.catching = false;
          playback.following = false;
          playback.position = simulated < 0 ? 0 : simulated;
          playback.target = playback.position;
        }
      } else if (message.action === "play") playback.paused = false;
      else if (message.action === "live") {
        drain();
        if (catchTarget == null) armCatch(playback.received);
      } else if (message.action === "seek") {
        if (message.frame > playback.edge) throw new Error("Spectator seek is outside received history");
        if (message.frame <= simulated) {
          simulated = -1;
          rewind = true;
        }
        catchTarget = null;
        joined = true;
        playback.catching = false;
        playback.position = message.frame;
        playback.following = false;
        playback.paused = true;
        playback.seeking = false;
        playback.target = message.frame;
      } else throw new Error("Spectator playback command is invalid");
      return {};
    },
    close() {
      if (!io) closeTransport();
    },
    confirmedInput(frame, player) {
      return watch.get(frame)?.[player] || null;
    },
  };
}
