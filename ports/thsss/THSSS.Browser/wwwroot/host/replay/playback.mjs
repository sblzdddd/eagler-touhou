import { createLocalReplay } from "./local-replay.mjs";
import { describeReplay } from "./describe.mjs";
import { decodeCoopReplay, describeCoopReplay, isCoopReplay } from "./coop-replay.mjs";

function storedPath(path) {
  const text = String(path || "").replace(/\\/g, "/").replace(/^\/+/, "");
  const replay = text.match(/^(?:replay|Replay)\/([^/]+)$/i);
  return replay ? "Replay/" + replay[1] : text;
}

function savedBytes(runtime, path) {
  const value = runtime && runtime.saves && runtime.saves[storedPath(path)];
  if (typeof value !== "string" || !value) return null;
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function readState(text) {
  const parsed = JSON.parse(text || "");
  if (!parsed || typeof parsed !== "object") throw Error("录像信息无效");
  return {
    frame: parsed.frame | 0,
    total: parsed.total | 0,
    ended: !!parsed.ended,
    stage: parsed.stage | 0,
    startStage: parsed.startStage | 0,
  };
}

function applyCoop(api, inputs) {
  const mask = (seat) => (inputs[seat] && inputs[seat].buttons) >>> 0;
  if (api.ApplyConfirmed) api.ApplyConfirmed(mask(0), mask(1), mask(2));
  if (api.ApplyConfirmedTouch) {
    for (let seat = 0; seat < 3; seat += 1) {
      const sample = inputs[seat];
      if (!sample) continue;
      api.ApplyConfirmedTouch(seat, sample.x || 0, sample.y || 0, sample.unlimited === true);
    }
  }
}

export function createReplayPlayback({ getRuntime, emit, stopLoop }) {
  let player = null;
  let coop = null;
  let coopFile = false;
  function host() {
    const runtime = getRuntime();
    return runtime && runtime.host;
  }
  function ensure() {
    if (player) return player;
    player = createLocalReplay({
      async inspect(path) {
        const bytes = savedBytes(getRuntime(), path);
        coopFile = !!(bytes && isCoopReplay(bytes));
        if (coopFile) return describeCoopReplay(bytes);
        const api = host();
        const text = api && api.InspectReplay && api.InspectReplay(path);
        if (text) {
          const description = JSON.parse(text);
          if (!description || !Array.isArray(description.stages) || !description.stages.length) throw Error("录像信息无效");
          return description;
        }
        return describeReplay(bytes);
      },
      async open(path, stage) {
        const bytes = savedBytes(getRuntime(), path);
        if (bytes && isCoopReplay(bytes)) {
          const replay = decodeCoopReplay(bytes);
          const api = host();
          if (!replay || !api || !api.RewindMatch || !api.SetNetplayRoster || !api.Simulate) throw Error("录像原生执行失败");
          const roster = (seat, key) => {
            const row = replay.loadouts[seat] || {};
            return row[key] | 0;
          };
          api.SetNetplaySeed && api.SetNetplaySeed(replay.seed >>> 0);
          api.SetNetplayCourse && api.SetNetplayCourse(replay.difficulty | 0);
          api.SetNetplayRoster(replay.playerCount, roster(0, "character"), roster(0, "shot"), roster(1, "character"), roster(1, "shot"), roster(2, "character"), roster(2, "shot"));
          api.RewindMatch();
          coop = { replay, cursor: 0 };
          return;
        }
        coop = null;
        const api = host();
        if (!api || !api.OpenReplay || api.OpenReplay(path, stage) !== 1) throw Error("录像原生执行失败");
      },
      step(render) {
        if (coop) {
          const api = host();
          if (!api || !api.Simulate) return false;
          if (coop.cursor < coop.replay.frames.length) {
            applyCoop(api, coop.replay.frames[coop.cursor]);
            coop.cursor += 1;
            api.Simulate();
          }
          if (render && api.Draw) api.Draw(1);
          return true;
        }
        const api = host();
        return !!(api && api.ReplayStep && api.ReplayStep(render ? 1 : 0) === 1);
      },
      state() {
        if (coop) {
          return {
            frame: coop.cursor,
            total: coop.replay.frames.length,
            ended: coop.cursor >= coop.replay.frames.length,
            stage: 1,
            startStage: 1,
          };
        }
        const api = host();
        if (!api || !api.ReplayState) throw Error("录像原生执行失败");
        return readState(api.ReplayState());
      },
      stopLoop,
      async prepare() {
        if (coopFile) return;
        const deadline = performance.now() + 15000;
        while (performance.now() < deadline) {
          const api = host();
          if (api && api.ReplayReady && api.ReplayReady()) return;
          await new Promise((resolve) => setTimeout(resolve, 30));
        }
        throw Error("Replay is not ready");
      },
      audioState(status) {
        const api = host();
        const hold = !!(status && (status.paused || status.hidden || status.seeking || status.ended));
        if (api && api.WorkspaceAudio) api.WorkspaceAudio(hold);
        return true;
      },
      onState(playback) {
        emit("runtime-info", { playback });
      },
      onError(error) {
        emit("error", { message: String(error && error.message || error) });
      },
    });
    return player;
  }
  return {
    command(message) {
      return ensure().command(message);
    },
    close() {
      if (player) player.close();
      player = null;
      coop = null;
    },
  };
}
