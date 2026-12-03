// Delay lockstep for a cooperative room. Frames before the delay are neutral
// and already agreed. A captured sample applies `delay` frames later, and a
// logic frame is released only when every seat has that frame.

const neutral = () => ({ buttons: 0, x: 0, y: 0, unlimited: false });

export function createDelayLockstep({ playerCount, localPlayer, delay }) {
  if (!Number.isInteger(playerCount) || playerCount < 2 || playerCount > 3) {
    throw new Error("Player count must be 2 or 3");
  }
  if (!Number.isInteger(localPlayer) || localPlayer < 0 || localPlayer >= playerCount) {
    throw new Error("Local player is outside the room");
  }
  if (!Number.isInteger(delay) || delay < 0 || delay > 9) {
    throw new Error("Input delay is outside 0..9");
  }
  const seats = Array.from({ length: playerCount }, () => new Map());
  for (let frame = 0; frame < delay; frame += 1) {
    for (const seat of seats) seat.set(frame, neutral());
  }
  let captured = 0;
  let next = 0;

  function store(player, frame, input) {
    if (!Number.isInteger(player) || player < 0 || player >= playerCount) {
      throw new Error("Input seat is outside the room");
    }
    if (!Number.isInteger(frame) || frame < 0) throw new Error("Input frame is invalid");
    const box = seats[player];
    const previous = box.get(frame);
    if (previous && (previous.buttons !== input.buttons || previous.x !== input.x || previous.y !== input.y || previous.unlimited !== input.unlimited)) {
      throw new Error("Confirmed input conflict");
    }
    box.set(frame, input);
  }

  return {
    get delay() { return delay; },
    get localPlayer() { return localPlayer; },
    get playerCount() { return playerCount; },
    capture(input) {
      const frame = captured + delay;
      captured += 1;
      store(localPlayer, frame, input);
      return frame;
    },
    remote(player, frame, input) {
      if (player === localPlayer) throw new Error("Local input arrives through capture");
      store(player, frame, input);
    },
    pump() {
      const ready = [];
      while (seats.every((seat) => seat.has(next))) {
        ready.push({
          frame: next,
          inputs: seats.map((seat) => seat.get(next)),
        });
        for (const seat of seats) seat.delete(next);
        next += 1;
      }
      return ready;
    },
  };
}
