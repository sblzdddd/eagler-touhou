import assert from "node:assert/strict";
import test from "node:test";
import { createNetplaySession } from "../../wwwroot/host/netplay/session.mjs";

function link(count) {
  const queues = Array.from({ length: count }, () => []);
  const spectator = [];
  function io(seat) {
    return {
      send(bytes) {
        for (let index = 0; index < count; index += 1) if (index !== seat) queues[index].push(bytes.slice());
        return true;
      },
      poll() {
        return queues[seat].shift() || null;
      },
      sendSpectator(bytes) {
        spectator.push(bytes.slice());
        return true;
      },
      hasSpectators() {
        return true;
      },
    };
  }
  return { io, spectator };
}

const press = (buttons) => ({ buttons, x: 0, y: 0, unlimited: false });

test("two seats release the same confirmed frames", () => {
  const room = link(2);
  const seats = [0, 1].map((localPlayer) => createNetplaySession({
    relayUrl: "ws://127.0.0.1/play?run=room1",
    playerCount: 2,
    localPlayer,
    delay: 2,
    seed: 11,
    io: room.io(localPlayer),
  }));
  seats.forEach((seat) => seat.start());
  const first = seats.map((seat, index) => seat.tick(press(index + 1)));
  assert.deepEqual(first[0].map((frame) => frame.frame), [0, 1]);
  const second = seats.map((seat, index) => seat.tick(press(index + 3)));
  assert.equal(second[0].at(-1).frame, 2);
  assert.deepEqual(first[1].at(-1).inputs.map((input) => input.buttons), [1, 2]);
  assert.deepEqual(second[0].at(-1).inputs.map((input) => input.buttons), [1, 2]);
});

test("a spectator receives confirmed history and can leave the live edge", () => {
  const room = link(2);
  const player = createNetplaySession({
    relayUrl: "ws://127.0.0.1/play?run=room1",
    playerCount: 2,
    localPlayer: 0,
    delay: 0,
    seed: 11,
    io: room.io(0),
  });
  const other = createNetplaySession({
    relayUrl: "ws://127.0.0.1/play?run=room1",
    playerCount: 2,
    localPlayer: 1,
    delay: 0,
    seed: 11,
    io: room.io(1),
  });
  const watch = createNetplaySession({
    relayUrl: "ws://127.0.0.1/play?run=room1",
    playerCount: 2,
    localPlayer: 0,
    delay: 0,
    seed: 11,
    spectator: true,
    spectatorId: "watch",
    io: {
      send() { return false; },
      poll() { return room.spectator.shift() || null; },
      sendSpectator() { return false; },
      hasSpectators() { return false; },
    },
  });
  player.tick(press(1));
  other.tick(press(2));
  player.tick(press(4));
  other.tick(press(8));
  player.tick(press(16));
  const report = watch.pull();
  assert.equal(report.run, "room1");
  assert.ok(report.received >= 1);
  watch.playback({ run: "room1", action: "seek", frame: 0 });
  const paused = watch.pull();
  assert.equal(paused.position, 0);
  assert.equal(paused.paused, true);
  assert.equal(paused.following, false);
  watch.playback({ run: "room1", action: "live" });
  assert.equal(watch.pull().following, true);
  const played = watch.consume(1);
  assert.equal(played[0].frame, 0);
  assert.deepEqual(played[0].inputs.map((input) => input.buttons), [1, 2]);
  watch.playback({ run: "room1", action: "pause" });
  assert.equal(watch.consume(8).length, 0);
  watch.playback({ run: "room1", action: "seek", frame: 0 });
  assert.equal(watch.takeRewind(), true);
  assert.equal(watch.consume(1).length, 0);
  watch.playback({ run: "room1", action: "play" });
  assert.ok(watch.consume(8).length > 0);
});
