// Wire format of common/src/netplay/NetplayProtocol.cpp, magic game byte S.

const MAGIC = [0x45, 0x53, 0x4e, 0x50];
const VERSION = 4;
const HEADER = 44;
const SESSION = 32;
const SPECTATOR = 24;
const SAMPLE = 12;
const INVALID = 0xffffffff;

function viewOf(bytes) {
  const copy = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return { bytes: copy, view: new DataView(copy.buffer, copy.byteOffset, copy.byteLength) };
}

function sample(input) {
  const buttons = input.buttons >>> 0;
  const mode = input.analogMode >>> 0;
  if (buttons > 0xffff || mode > 4 || !Number.isFinite(input.x) || !Number.isFinite(input.y)) return null;
  let flags = 0;
  if (input.unlimited) flags |= 1;
  if (input.touchUsed) flags |= 2;
  if (input.touchBomb) flags |= 4;
  return { buttons, mode, flags, x: input.x, y: input.y };
}

function writeSample(view, at, value) {
  view.setUint16(at, value.buttons, true);
  view.setUint8(at + 2, value.mode);
  view.setUint8(at + 3, value.flags);
  view.setFloat32(at + 4, value.x, true);
  view.setFloat32(at + 8, value.y, true);
}

function readSample(view, at) {
  const mode = view.getUint8(at + 2);
  const flags = view.getUint8(at + 3);
  const x = view.getFloat32(at + 4, true);
  const y = view.getFloat32(at + 8, true);
  if (mode > 4 || (flags & ~7) !== 0 || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    buttons: view.getUint16(at, true),
    analogMode: mode,
    unlimited: (flags & 1) !== 0,
    touchUsed: (flags & 2) !== 0,
    touchBomb: (flags & 4) !== 0,
    x,
    y,
  };
}

function header(bytes, type) {
  bytes.set(MAGIC, 0);
  bytes[4] = VERSION;
  bytes[5] = type;
}

export function encodeInputPacket(packet) {
  const count = packet.inputs.length;
  if (packet.playerCount < 2 || packet.playerCount > 3 || packet.senderPlayer >= packet.playerCount || count < 1 || count > 32) return null;
  if (packet.firstInputFrame >>> 0 !== packet.firstInputFrame || packet.latestFrame !== packet.firstInputFrame + count - 1) return null;
  const inputs = [];
  for (const input of packet.inputs) {
    const encoded = sample(input);
    if (!encoded) return null;
    inputs.push(encoded);
  }
  const { bytes, view } = viewOf(new Uint8Array(HEADER + count * SAMPLE));
  header(bytes, 1);
  bytes[6] = packet.senderPlayer;
  bytes[7] = packet.playerCount;
  view.setBigUint64(8, BigInt(packet.sessionId), true);
  view.setUint32(16, packet.sequence >>> 0, true);
  view.setUint32(20, packet.ackSequence >>> 0, true);
  view.setUint32(24, packet.latestFrame >>> 0, true);
  view.setUint32(28, packet.ackFrame >>> 0, true);
  view.setUint32(32, packet.firstInputFrame >>> 0, true);
  view.setUint32(36, packet.senderFrame >>> 0, true);
  view.setUint16(40, packet.frameAdvantage | 0, true);
  bytes[42] = count;
  bytes[43] = 0;
  inputs.forEach((input, index) => writeSample(view, HEADER + index * SAMPLE, input));
  return bytes;
}

export function encodeSpectatorFrame(packet) {
  if (packet.playerCount < 2 || packet.playerCount > 3 || packet.frame >>> 0 !== packet.frame || packet.frame === INVALID) return null;
  if (packet.inputs.length !== packet.playerCount) return null;
  const inputs = [];
  for (const input of packet.inputs) {
    const encoded = sample(input);
    if (!encoded) return null;
    inputs.push(encoded);
  }
  const { bytes, view } = viewOf(new Uint8Array(SPECTATOR + packet.playerCount * SAMPLE));
  header(bytes, 3);
  bytes[6] = packet.playerCount;
  bytes[7] = 0;
  view.setBigUint64(8, BigInt(packet.sessionId), true);
  view.setUint32(16, packet.frame, true);
  view.setUint32(20, packet.gameplayAbi >>> 0, true);
  inputs.forEach((input, index) => writeSample(view, SPECTATOR + index * SAMPLE, input));
  return bytes;
}

function matches(bytes, type, size) {
  return bytes.length === size && bytes[0] === MAGIC[0] && bytes[1] === MAGIC[1] && bytes[2] === MAGIC[2] && bytes[3] === MAGIC[3] && bytes[4] === VERSION && bytes[5] === type;
}

export function decodePacket(data) {
  const { bytes, view } = viewOf(data);
  if (bytes.length < 6) return null;
  if (matches(bytes, 1, bytes.length) && bytes.length >= HEADER) {
    const senderPlayer = bytes[6];
    const playerCount = bytes[7];
    const count = bytes[42];
    if (playerCount < 2 || playerCount > 3 || senderPlayer >= playerCount || bytes[43] !== 0 || count < 1 || count > 32) return null;
    if (bytes.length !== HEADER + count * SAMPLE) return null;
    const firstInputFrame = view.getUint32(32, true);
    const latestFrame = view.getUint32(24, true);
    if (latestFrame !== firstInputFrame + count - 1) return null;
    const inputs = [];
    for (let index = 0; index < count; index += 1) {
      const input = readSample(view, HEADER + index * SAMPLE);
      if (!input) return null;
      inputs.push(input);
    }
    return {
      type: "input",
      senderPlayer,
      playerCount,
      sessionId: view.getBigUint64(8, true),
      sequence: view.getUint32(16, true),
      ackSequence: view.getUint32(20, true),
      latestFrame,
      ackFrame: view.getUint32(28, true),
      firstInputFrame,
      senderFrame: view.getUint32(36, true),
      frameAdvantage: view.getInt16(40, true),
      inputs,
    };
  }
  if (matches(bytes, 3, bytes.length) && bytes.length >= SPECTATOR && bytes[7] === 0) {
    const playerCount = bytes[6];
    if (playerCount < 2 || playerCount > 3 || bytes.length !== SPECTATOR + playerCount * SAMPLE) return null;
    const frame = view.getUint32(16, true);
    if (frame === INVALID) return null;
    const inputs = [];
    for (let index = 0; index < playerCount; index += 1) {
      const input = readSample(view, SPECTATOR + index * SAMPLE);
      if (!input) return null;
      inputs.push(input);
    }
    return {
      type: "spectator",
      playerCount,
      sessionId: view.getBigUint64(8, true),
      frame,
      gameplayAbi: view.getUint32(20, true),
      inputs,
    };
  }
  if (matches(bytes, 2, SESSION)) return { type: "session" };
  return null;
}
