import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const host = readFileSync(new URL("../../GameHost.cs", import.meta.url), "utf8");
const shell = readFileSync(new URL("../../wwwroot/shell.mjs", import.meta.url), "utf8");

test("challenge counts deaths, starts without bombs, and can keep bullets", () => {
  assert.match(host, /return !Challenge && NetplayPlayers > 1/);
  assert.match(host, /RemoveBullets => !Challenge \|\| !ChallengeKeepBullets/);
  assert.match(shell, /SetChallenge\(options\.netplayChallengeMode === true, options\.netplayChallengeKeepBullets === true\)/);
});
