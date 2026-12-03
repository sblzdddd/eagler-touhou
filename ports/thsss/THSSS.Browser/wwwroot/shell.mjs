import { keyNameFromEvent } from "./directory-keyboard.mjs";
import { mountManagedData } from "./eagler-host.mjs";
import { createFileBridge } from "./host/storage/files.mjs";
import { createKeyOwners } from "./host/input/key-owners.mjs";
import { createKeyboardInputBridge } from "./host/input/keyboard-input-bridge.mjs";
import { createGamepadKeys } from "./host/input/gamepad-keys.mjs";
import { prepareRuntime, launchRuntime } from "./main.js";
import { bindCanvasDirectTouch } from "./host/input/canvas-direct-touch.mjs";
import { createTouchBridge } from "./host/input/touch-bridge.mjs";
import { installRuntimeFileSystem } from "./runtime-files.mjs";
import { createMusicTransfer } from "./host/audio/music-transfer.mjs";
import { seedSettingIni } from "./host/storage/setting-ini.mjs";
import { mountPracticePanel } from "./host/practice/practice-panel.mjs";
import { createReplayPlayback } from "./host/replay/playback.mjs";
import { createCoopRecorder } from "./host/replay/coop-replay.mjs";
import { frameInput } from "./host/netplay/frame-input.mjs";
import { createNetplaySession } from "./host/netplay/session.mjs";
import { transportOutcome } from "./host/netplay/transport.mjs";
import { launchStamp } from "./host/presentation/launch-serial.mjs";

const protocol = "eagler-touhou/1";
const game = "thsss";
const saveRoot = "/savesthsss";
const query = new URLSearchParams(location.search);
const epoch = Number(query.get("runtimeEpoch"));
const multiplayer = query.get("runtimeVariant") === "multiplayer";
const parentWindow = window.parent;

installRuntimeFileSystem(window);

let phase = "booting";
let starting = false;
let runtime = null;
let presentation = null;
let firstFrameSent = false;
let launchSerial = null;
let runtimeInfoSent = false;
const frameStats = { frames: 0, maxGap: 0 };
let lastFrameAt = 0;
let healthAt = 0;
let healthTimer = 0;
let session = null;
let matchReleased = false;
let pendingFrames = [];
let pendingAnalog = null;
let coopRecord = null;

function bytesToBase64(bytes) {
  let text = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(text);
}

function storeCoopReplay() {
  const bytes = coopRecord && coopRecord.take();
  coopRecord = null;
  const saves = runtime && runtime.saves;
  if (!bytes || !saves) return;
  let path = "";
  for (let slot = 1; slot <= 99; slot += 1) {
    const candidate = "Replay/thSSS_" + String(slot).padStart(2, "0") + ".sssm";
    if (!saves[candidate]) {
      path = candidate;
      break;
    }
  }
  if (!path) return;
  const encoded = bytesToBase64(bytes);
  saves[path] = encoded;
  const host = runtime.host;
  if (host && host.WriteUserFile) host.WriteUserFile(path, encoded);
}
let logicFrame = -1;

function hosted() {
  return window.parent !== window && Number.isSafeInteger(epoch) && epoch > 0;
}

function post(message) {
  if (!hosted()) return;
  parentWindow.postMessage(message, location.origin);
}

function emit(event, fields) {
  post(Object.assign({ protocol, game, epoch, event }, fields || {}));
}

const musicTransfer = createMusicTransfer({ emit });

const keys = createKeyOwners((name, down) => {
  if ((session && !matchReleased) || !runtime || !runtime.host) return;
  try {
    runtime.host.OnKey(name, down ? 1 : 0);
  } catch (err) {
    emit("error", { message: String(err && err.message || err) });
  }
}, { sampleTaps: true });

function reply(message, ok, extra) {
  if (!message || message.request == null) return;
  post(Object.assign({
    protocol,
    game,
    epoch,
    request: message.request,
    ok,
  }, extra || {}));
}

function surface() {
  const host = runtime && runtime.host;
  if (!host || typeof host.InputSurface !== "function") return null;
  const value = host.InputSurface();
  if (value === 2) return "dialogue";
  if (value === 1) return "play";
  return "menu";
}

const files = createFileBridge({ getRuntime: () => runtime, reply });
const replay = createReplayPlayback({
  getRuntime: () => runtime,
  emit,
  stopLoop() {
    if (presentation) presentation.stop();
    presentation = null;
  },
});
const touch = createTouchBridge({
  keys,
  surface,
  options: () => (runtime && runtime.options) || {},
  shift(dx, dy, unlimited) {
    if (session && !session.spectator) {
      pendingAnalog = { x: dx, y: dy, unlimited: !!unlimited };
      return true;
    }
    const host = runtime && runtime.host;
    if (!host || typeof host.TouchShift !== "function") return false;
    return host.TouchShift(dx, dy, !!unlimited) !== 0;
  },
  residual() {
    const host = runtime && runtime.host;
    if (!host || typeof host.TakeTouchResidual !== "function") return null;
    return host.TakeTouchResidual();
  },
});
const gamepad = createGamepadKeys({ keys });
const practice = mountPracticePanel({
  parent: document.body,
  sync(flags) {
    const host = runtime && runtime.host;
    if (host && typeof host.PracticeConfigure === "function") host.PracticeConfigure(flags);
  },
  warp(stage) {
    const host = runtime && runtime.host;
    if (host && typeof host.PracticeResources === "function") host.PracticeResources();
    if (host && typeof host.PracticeWarp === "function") host.PracticeWarp(stage);
  },
});

const menuHeld = new Set();

function deliverKey(name, down, source) {
  const wasOpen = practice.model.state.enabled && practice.model.state.open;
  const shot = name === "Z" || name === "Return";
  const id = shot ? "Z" : name;
  if (!down) {
    menuHeld.delete(id);
    keys.setKey(name, false, source);
    return;
  }
  if (practice.key(name, true, menuHeld.has(id))) {
    menuHeld.add(id);
    if (wasOpen && !(practice.model.state.enabled && practice.model.state.open) && menuHeld.has("Z")) {
      keys.setKey("Z", true, source);
    }
    return;
  }
  menuHeld.delete(id);
  keys.setKey(name, true, source);
}

function applyCanonicalKey(event, down) {
  const name = keyNameFromEvent(event);
  if (!name) return;
  deliverKey(name, !!down, "key");
}

const keyboardBridge = hosted()
  ? createKeyboardInputBridge({
      target: window,
      protocol,
      game,
      epoch,
      origin: location.origin,
      ready: () => phase === "launched",
      dispatch: applyCanonicalKey,
      reset: () => keys.releaseSource("key"),
    })
  : null;
// Joystick modes hide the launcher direct surface; capture on the canvas instead.
const canvasTouch = bindCanvasDirectTouch({
  canvas: document.getElementById("game"),
  direct: (message) => touch.direct(message),
  options: () => (runtime && runtime.options) || {},
});

function rejectInapplicable(message) {
  reply(message, false, { error: "Command is not available for this title" });
}

async function handle(message) {
  if (!message || message.protocol !== protocol || message.game !== game) return;
  if (message.epoch !== epoch) return;
  const command = message.command;
  if (command === "configure") {
    if (phase === "launched" || starting) {
      reply(message, false, { error: "Cannot configure a running game" });
      return;
    }
    const options = message.options || {};
    const music = String(message.music || "none");
    if (music !== "none" && music !== "ogg") {
      reply(message, false, { error: "Music mode is not available" });
      return;
    }
    if (window.Module) window.Module.touhouMusicMode = music === "ogg" ? "ogg" : "none";
    if (music === "none") musicTransfer.clear();
    if (runtime) runtime.options = options;
    practice.configure(options);
    await musicTransfer.install([message.resources, message.runtimeResources, message.sharedResources]);
    reply(message, true, {});
    return;
  }
  if (command === "resources") {
    await musicTransfer.install([message.resources]);
    reply(message, true, {});
    return;
  }
  if (command === "launch") {
    try {
      if (Object.hasOwn(message, "launchSerial")) launchSerial = launchStamp(message.launchSerial).launchSerial;
    } catch (err) {
      reply(message, false, { error: String(err && err.message || err) });
      return;
    }
    if (phase === "launched" || starting) {
      firstFrameSent = false;
      reply(message, true, {});
      return;
    }
    try {
      await startGame();
      reply(message, true, {});
    } catch (err) {
      if (phase !== "launched") {
        starting = false;
        if (session) session.close();
        session = null;
        pendingFrames = [];
      }
      reply(message, false, { error: String(err && err.message || err) });
      emit("error", { message: String(err && err.message || err) });
    }
    return;
  }
  if (command === "list" || command === "read" || command === "write" || command === "remove" || command === "sync") {
    await files.handle(message);
    return;
  }
  if (command === "playback") {
    try {
      reply(message, true, await replay.command(message));
    } catch (err) {
      reply(message, false, { error: String(err && err.message || err) });
    }
    return;
  }
  if (command === "keyboard" || command === "keyboard-clear") {
    // When the launcher mapping port is live, remap here. Otherwise keep the
    // original raw keyboard path for standalone / pre-bridge sessions.
    if (keyboardBridge && keyboardBridge.submit(message)) {
      reply(message, true, {});
      return;
    }
    if (command === "keyboard-clear") keys.releaseSource("key");
    else applyCanonicalKey(message, !!message.down);
    reply(message, true, {});
    return;
  }
  if (command === "touch-controls") {
    touch.controls(message);
    reply(message, true, {});
    return;
  }
  if (command === "touch-cancel") {
    canvasTouch.cancel();
    touch.cancel();
    gamepad.cancel();
    reply(message, true, {});
    return;
  }
  if (command === "direct-touch") {
    touch.direct(message);
    reply(message, true, {});
    return;
  }
  if (command === "thprac-mouse") {
    practice.pointer(message);
    reply(message, true, {});
    return;
  }
  if (command === "retry-music") {
    try {
      const result = await musicTransfer.retry();
      reply(message, true, { failed: result.failed, pending: result.pending });
    } catch (err) {
      reply(message, false, { error: String(err && err.message || err) });
    }
    return;
  }
  if (command === "prepare-room") {
    if (!multiplayer || phase === "launched" || starting) {
      reply(message, false, { error: "Room preview is not available" });
      return;
    }
    reply(message, true, { presented: true });
    return;
  }
  if (command === "return-room") {
    if (!multiplayer) {
      reply(message, false, { error: "Room return is not available" });
      return;
    }
    storeCoopReplay();
    if (presentation) presentation.stop();
    presentation = null;
    if (session) session.close();
    session = null;
    pendingFrames = [];
    keys.releaseAll();
    phase = "ready";
    starting = false;
    firstFrameSent = false;
    reply(message, true, { presented: true });
    emit("room-menu", launchStamp(launchSerial));
    return;
  }
  if (command === "spectator-playback") {
    const options = (runtime && runtime.options) || {};
    const seek = message.action === "seek";
    const actionOk = message.action === "pause" || message.action === "play" || message.action === "seek" || message.action === "live";
    if (!multiplayer || options.netplaySpectator !== true || phase !== "launched" || !session ||
        typeof message.run !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(message.run) || !actionOk ||
        (seek ? !Number.isInteger(message.frame) || message.frame < 0 : Object.hasOwn(message, "frame"))) {
      reply(message, false, { error: "Spectator playback is not running" });
      return;
    }
    try {
      reply(message, true, session.playback(message));
    } catch (err) {
      reply(message, false, { error: String(err && err.message || err) });
    }
    return;
  }
  if (command === "network-cancel") {
    if (!multiplayer) {
      rejectInapplicable(message);
      return;
    }
    if (session) session.close();
    session = null;
    pendingFrames = [];
    reply(message, true, {});
  }
}

function onLocalKey(event) {
  if (phase !== "launched") return;
  // Bound launcher mapping owns accept and reject; do not fall through to a
  // second raw owner after a rejected DOWN (its UP would never release).
  if (keyboardBridge && keyboardBridge.active()) {
    if (keyboardBridge.event(event, event.type === "keydown")) event.preventDefault();
    return;
  }
  const name = keyNameFromEvent(event);
  if (!name) return;
  event.preventDefault();
  if (event.repeat) return;
  deliverKey(name, event.type === "keydown", "local");
}

function onMessage(event) {
  if (!hosted() || event.source !== parentWindow || event.origin !== location.origin) return;
  handle(event.data || {}).catch((err) => emit("error", { message: String(err && err.message || err) }));
}

function publishHealth() {
  if (phase !== "launched") return;
  const now = performance.now();
  emit("frame-health", { fps: frameStats.frames * 1000 / (now - healthAt), maxGapMs: frameStats.maxGap });
  healthAt = now;
  frameStats.frames = 0;
  frameStats.maxGap = 0;
  const audio = window.__thsssAudio || {};
  emit("audio-health", {
    backend: audio.backend || "script",
    underruns: audio.underruns || 0,
    minQueuedMs: audio.minQueuedMs == null ? null : audio.minQueuedMs,
    musicFailures: audio.musicFailures || 0,
    pendingMusic: musicTransfer.pendingCount(),
  });
}

async function startGame() {
  if (phase === "launched" || starting) return;
  starting = true;
  matchReleased = false;
  const options = (runtime && runtime.options) || {};
  if (multiplayer && options.netplayMode === "lan") {
    const module = globalThis.Module || (globalThis.Module = {});
    module.eaglerOptions = options;
    module.canvas = module.canvas || document.getElementById("game");
    session = createNetplaySession({
      relayUrl: options.netplayUrl,
      playerCount: options.netplayPlayerCount,
      localPlayer: Number.isInteger(options.netplayPlayer) ? options.netplayPlayer : 0,
      delay: Number.isInteger(options.netplayInputDelay) ? options.netplayInputDelay : 0,
      seed: options.netplaySeed >>> 0,
      spectator: options.netplaySpectator === true,
      spectatorId: typeof options.netplaySpectatorId === "string" ? options.netplaySpectatorId : "",
      onError(error) {
        emit("error", { message: String(error && error.message || error) });
      },
    });
    session.start();
    if (options.netplaySpectator !== true) {
      coopRecord = createCoopRecorder({
        playerCount: options.netplayPlayerCount | 0,
        difficulty: Number.isInteger(options.netplayDifficulty) ? options.netplayDifficulty : 0,
        seed: options.netplaySeed >>> 0,
        loadouts: Array.isArray(options.netplayLoadouts) ? options.netplayLoadouts : [],
      });
    }
    if (runtime.host && runtime.host.SetNetplaySeed) runtime.host.SetNetplaySeed(options.netplaySeed >>> 0);
    if (runtime.host && runtime.host.SetNetplayCourse) runtime.host.SetNetplayCourse(Number.isInteger(options.netplayDifficulty) ? options.netplayDifficulty : 0);
    if (runtime.host && runtime.host.SetChallenge) runtime.host.SetChallenge(options.netplayChallengeMode === true, options.netplayChallengeKeepBullets === true);
    const loadouts = Array.isArray(options.netplayLoadouts) ? options.netplayLoadouts : [];
    const rosterValue = (index, key) => {
      const row = loadouts[index];
      const value = row && row[key];
      return Number.isInteger(value) ? value : 0;
    };
    if (runtime.host && runtime.host.SetNetplayLocal) runtime.host.SetNetplayLocal(Number.isInteger(options.netplayPlayer) ? options.netplayPlayer : 0);
    if (runtime.host && runtime.host.SetNetplayRoster) {
      runtime.host.SetNetplayRoster(
        options.netplayPlayerCount >>> 0,
        rosterValue(0, "character"), rosterValue(0, "shot"),
        rosterValue(1, "character"), rosterValue(1, "shot"),
        rosterValue(2, "character"), rosterValue(2, "shot"),
      );
    }
  }
  await seedSettingIni(runtime);
  practice.configure(options);
  if (options.replayViewer) {
    practice.configure(Object.assign({}, options, { thpracEnabled: false, touchEnabled: false }));
    if (runtime.host && runtime.host.SetTouchInputEnabled) runtime.host.SetTouchInputEnabled(false);
  }
  const relaunch = window.__thsssHost === true;
  presentation = await launchRuntime(runtime, {
      onExit() {
      storeCoopReplay();
      if (healthTimer) window.clearInterval(healthTimer);
      healthTimer = 0;
      keys.releaseAll();
      replay.close();
      phase = "exited";
      emit("exit", { status: "success", code: 0 });
    },
    tickWhileHidden() {
      return session != null;
    },
    onBeforeFrame() {
      const ended = transportOutcome();
      if (session && ended) {
        storeCoopReplay();
        const live = session;
        session = null;
        pendingFrames = [];
        pendingAnalog = null;
        live.close();
        if (ended === "settle") {
          if (runtime.host && runtime.host.SettleLocal) runtime.host.SettleLocal();
        } else {
          if (presentation) presentation.stop();
          presentation = null;
          keys.releaseAll();
          phase = "ready";
          starting = false;
          firstFrameSent = false;
          emit("room-menu", launchStamp(launchSerial));
          return false;
        }
      }
      if (matchReleased) {
        gamepad.presented();
        touch.presented();
        return;
      }
      const apply = (confirmed) => {
        logicFrame = confirmed.frame;
        const mask = (seat) => (confirmed.inputs[seat] && confirmed.inputs[seat].buttons) >>> 0;
        if (coopRecord && session && !session.spectator) coopRecord.push(confirmed);
        if (runtime.host && runtime.host.ApplyConfirmed) runtime.host.ApplyConfirmed(mask(0), mask(1), mask(2));
        if (runtime.host && runtime.host.ApplyConfirmedTouch) {
          for (let seat = 0; seat < 3; seat += 1) {
            const sample = confirmed.inputs[seat];
            if (!sample) continue;
            runtime.host.ApplyConfirmedTouch(seat, sample.x || 0, sample.y || 0, sample.unlimited === true);
          }
        }
      };
      if (!session) {
        gamepad.presented();
        touch.presented();
        return;
      }
      if (session.spectator) {
        const stageJump = session.takeStageJump();
        if (session.takeRewind() && runtime.host && runtime.host.RewindMatch) runtime.host.RewindMatch();
        if (stageJump != null && runtime.host && runtime.host.EnterCoopStage) runtime.host.EnterCoopStage(stageJump);
        const batch = session.consume(24);
        if (batch.length === 0) return false;
        for (let index = 0; index < batch.length; index += 1) {
          apply(batch[index]);
          if (index < batch.length - 1 && runtime.host) runtime.host.Simulate();
        }
        return true;
      }
      if (pendingFrames.length === 0) {
        gamepad.presented();
        touch.presented();
        const analog = pendingAnalog || {};
        pendingAnalog = null;
        pendingFrames.push(...session.tick(frameInput((name) => keys.isDown(name), analog)));
      }
      if (pendingFrames.length === 0) return false;
      apply(pendingFrames.shift());
    },
    onAfterStep() {
      keys.finishStep();
      if (!matchReleased && session && runtime.host && runtime.host.MatchSettled && runtime.host.MatchSettled()) {
        storeCoopReplay();
        if (runtime.host.ReleaseMatch) runtime.host.ReleaseMatch();
        pendingFrames = [];
        pendingAnalog = null;
        matchReleased = true;
      }
      if (session && runtime.host && runtime.host.LogicHash) {
        const axis = (seat, which) => runtime.host.SeatAxis ? runtime.host.SeatAxis(seat, which) | 0 : 0;
        if (session && !session.spectator && runtime.host.StageFrame) {
          const stage = runtime.host.StageFrame();
          if (stage >= 0) session.markStage(stage);
        }
        const sample = {
          frame: logicFrame,
          hash: runtime.host.LogicHash() >>> 0,
          x0: axis(0, 0), y0: axis(0, 1),
          x1: axis(1, 0), y1: axis(1, 1),
        };
        globalThis.__thsssLogic = sample;
        const log = globalThis.__thsssLogicLog || (globalThis.__thsssLogicLog = []);
        log.push(sample);
        if (log.length > 4096) log.splice(0, log.length - 4096);
      }
    },
    onPresented() {
      const now = performance.now();
      if (lastFrameAt) frameStats.maxGap = Math.max(frameStats.maxGap, now - lastFrameAt);
      lastFrameAt = now;
      frameStats.frames += 1;
      if (!firstFrameSent) {
        firstFrameSent = true;
        emit("first-frame", launchStamp(launchSerial));
      }
      if (!runtimeInfoSent) {
        runtimeInfoSent = true;
        emit("runtime-info", { renderer: "webgl2", architecture: "nativeaot-wasm" });
      }
    },
  });
  if (phase === "exited") return;
  if (relaunch && multiplayer && runtime.host && runtime.host.RewindMatch) runtime.host.RewindMatch();
  phase = "launched";
  healthAt = performance.now();
  const watching = options.netplaySpectator === true;
  healthTimer = window.setInterval(() => {
    publishHealth();
    if (!watching || !session) return;
    const report = session.pull();
    if (report) emit("runtime-info", { renderer: "webgl2", architecture: "nativeaot-wasm", spectatorPlayback: report });
  }, watching ? 200 : 1000);
}

async function loadManagedArchive() {
  const deadline = performance.now() + 5000;
  while (performance.now() < deadline) {
    if (typeof parentWindow.__eaglerPrepareManagedRuntimeDataV1 === "function") {
      const mounted = await mountManagedData(parentWindow, query, game);
      if (!mounted || !mounted.buffer || mounted.buffer.byteLength <= 0) {
        throw new Error("Managed game data is empty");
      }
      globalThis.__thsssArchive = new Uint8Array(mounted.buffer);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error("Managed game data is unavailable");
}

async function boot() {
  if (!hosted()) {
    const prepared = await prepareRuntime({ captureKeys: true });
    await launchRuntime(prepared);
    return;
  }
  window.addEventListener("message", onMessage);
  window.__eaglerDirectInputBridge = {
    schema: "eagler-touhou/direct-input/1",
    protocol,
    game,
    epoch,
    origin: location.origin,
    submit(message) {
      if (!message || message.epoch !== epoch || message.protocol !== protocol || message.game !== game) return false;
      handle(message).catch((err) => emit("error", { message: String(err && err.message || err) }));
      return true;
    },
  };
  window.addEventListener("keydown", onLocalKey);
  window.addEventListener("keyup", onLocalKey);
  window.addEventListener("blur", () => {
    keyboardBridge?.clear();
    keys.releaseSource("key");
    keys.releaseSource("local");
  });
  try {
    runtime = await prepareRuntime({ captureKeys: false });
    await loadManagedArchive();
    phase = "ready";
    parent.postMessage({
      protocol,
      game,
      epoch,
      event: "ready",
      saveRoot,
      ...(multiplayer ? { roomPreview: true, roomReturn: true } : {}),
    }, location.origin);
  } catch (err) {
    emit("error", { message: String(err && err.message || err) });
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    canvasTouch.cancel();
    touch.cancel();
    keys.releaseAll();
    lastFrameAt = 0;
  }
});
window.addEventListener("pagehide", () => {
  canvasTouch.cancel();
  keys.releaseAll();
  if (runtime && runtime.flushSaves) runtime.flushSaves();
});

boot();
