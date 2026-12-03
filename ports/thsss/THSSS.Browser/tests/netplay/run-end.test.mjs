import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const host = readFileSync(new URL("../../GameHost.cs", import.meta.url), "utf8");
const start = host.indexOf("void NoteRunEnd");
const method = host.slice(start, host.indexOf("bool MatchSettled", start));

test("a cleared run ends on the ending menus and keeps the next stage", () => {
  for (const name of ["All", "FinalReplaySaveMenu", "GameSetMenu", "MainMenu"]) {
    assert.match(method, new RegExp(`next == "${name}"`));
  }
  assert.equal(method.includes("St2"), false);
  assert.match(host, /stageCleared \|\| \(wipeFrame >= 0 && frame - wipeFrame >= 180\)/);
});
