// Seat sample shared with the launcher gamepad bit order.
// Shoot, bomb, focus, pause, up, down, left, right, skip, confirm, action.
// Confirm is the same Z edge the menu already treats as Enter.

const BITS = Object.freeze([
  ["Z", 1],
  ["X", 2],
  ["ShiftKey", 4],
  ["Escape", 8],
  ["Up", 16],
  ["Down", 32],
  ["Left", 64],
  ["Right", 128],
  ["ControlKey", 256],
  ["C", 1024],
  ["R", 2048],
]);

function float32(value) {
  const box = new Float32Array(1);
  box[0] = Number.isFinite(value) ? value : 0;
  return box[0];
}

export function frameInput(isDown, analog = {}) {
  let buttons = 0;
  for (const [name, bit] of BITS) {
    if (isDown(name)) buttons |= bit;
  }
  return {
    buttons,
    x: float32(analog.x),
    y: float32(analog.y),
    unlimited: analog.unlimited === true,
  };
}
