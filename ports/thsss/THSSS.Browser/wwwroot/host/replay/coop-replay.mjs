// Cooperative replay. Confirmed seat samples only, separate from .rpy and .trpy.

const MAGIC = [0x53, 0x53, 0x53, 0x4d];
const VERSION = 1;
const HEADER = 16;
const SAMPLE = 12;
const LIMIT = 72000;

function viewOf(bytes) {
  const copy = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return { bytes: copy, view: new DataView(copy.buffer, copy.byteOffset, copy.byteLength) };
}

function writeSample(view, at, input) {
  view.setUint16(at, input.buttons >>> 0, true);
  view.setUint8(at + 2, input.unlimited ? 1 : 0);
  view.setUint8(at + 3, 0);
  view.setFloat32(at + 4, input.x, true);
  view.setFloat32(at + 8, input.y, true);
}

function readSample(view, at) {
  const x = view.getFloat32(at + 4, true);
  const y = view.getFloat32(at + 8, true);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    buttons: view.getUint16(at, true),
    unlimited: view.getUint8(at + 2) === 1,
    x,
    y,
  };
}

export function isCoopReplay(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  return data.length >= HEADER && data[0] === MAGIC[0] && data[1] === MAGIC[1] && data[2] === MAGIC[2] && data[3] === MAGIC[3] && data[4] === VERSION;
}

export function encodeCoopReplay(replay) {
  const count = replay.playerCount | 0;
  const frames = replay.frames || [];
  if (count < 2 || count > 3 || frames.length < 1 || frames.length > LIMIT) return null;
  const { bytes, view } = viewOf(new Uint8Array(HEADER + frames.length * count * SAMPLE));
  bytes.set(MAGIC, 0);
  bytes[4] = VERSION;
  bytes[5] = count;
  bytes[6] = replay.difficulty | 0;
  bytes[7] = 0;
  view.setUint32(8, replay.seed >>> 0, true);
  const loadouts = replay.loadouts || [];
  for (let seat = 0; seat < 3; seat += 1) {
    const row = loadouts[seat] || {};
    bytes[12 + seat] = row.character | 0;
  }
  // Shots share the last header byte as a 2-bit pack: seat0 bits 0-1, seat1 2-3, seat2 4-5.
  let shots = 0;
  for (let seat = 0; seat < 3; seat += 1) {
    const row = loadouts[seat] || {};
    shots |= (row.shot & 3) << (seat * 2);
  }
  bytes[15] = shots;
  frames.forEach((inputs, index) => {
    if (!inputs || inputs.length < count) return;
    for (let seat = 0; seat < count; seat += 1) writeSample(view, HEADER + (index * count + seat) * SAMPLE, inputs[seat]);
  });
  return bytes;
}

export function decodeCoopReplay(bytes) {
  if (!isCoopReplay(bytes)) return null;
  const { view, bytes: data } = viewOf(bytes);
  const count = data[5];
  const difficulty = data[6];
  if (count < 2 || count > 3 || difficulty > 5) return null;
  const seed = view.getUint32(8, true);
  const loadouts = [0, 1, 2].map((seat) => ({
    character: data[12 + seat],
    shot: (data[15] >> (seat * 2)) & 3,
  }));
  const body = data.length - HEADER;
  if (body % (count * SAMPLE) !== 0) return null;
  const total = body / (count * SAMPLE);
  if (total < 1 || total > LIMIT) return null;
  const frames = [];
  for (let index = 0; index < total; index += 1) {
    const inputs = [];
    for (let seat = 0; seat < count; seat += 1) {
      const sample = readSample(view, HEADER + (index * count + seat) * SAMPLE);
      if (!sample) return null;
      inputs.push(sample);
    }
    frames.push(inputs);
  }
  return { playerCount: count, difficulty, seed, loadouts, frames };
}

export function describeCoopReplay(bytes) {
  const replay = decodeCoopReplay(bytes);
  if (!replay) throw Error("录像信息无效");
  const seat = replay.loadouts[0] || { character: 0, shot: 0 };
  return {
    name: "Coop",
    date: "",
    character: seat.character,
    shot: seat.shot,
    difficulty: replay.difficulty,
    stages: [{ id: 1, label: replay.difficulty === 4 ? "StEx" : "St1" }],
  };
}

export function createCoopRecorder({ playerCount, difficulty, seed, loadouts }) {
  const frames = [];
  let taken = false;
  return {
    push(confirmed) {
      if (!confirmed || frames.length >= LIMIT) return;
      const inputs = [];
      for (let seat = 0; seat < playerCount; seat += 1) {
        const sample = confirmed.inputs[seat] || {};
        inputs.push({
          buttons: sample.buttons >>> 0,
          x: Number.isFinite(sample.x) ? sample.x : 0,
          y: Number.isFinite(sample.y) ? sample.y : 0,
          unlimited: sample.unlimited === true,
        });
      }
      frames.push(inputs);
    },
    bytes() {
      return encodeCoopReplay({ playerCount, difficulty, seed, loadouts, frames });
    },
    take() {
      if (taken) return null;
      const bytes = encodeCoopReplay({ playerCount, difficulty, seed, loadouts, frames });
      if (!bytes) return null;
      taken = true;
      return bytes;
    },
  };
}
