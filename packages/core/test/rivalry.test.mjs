// Same rules as addon/GoopKOS/Rivalry.lua; the numbers here match its tests.
import test from "node:test";
import assert from "node:assert/strict";
import { bounty, scoreboard, standing } from "../src/rivalry.ts";

const ev = (name, kind, reportedBy, occurredAt) => ({ name, kind, reportedBy, occurredAt });

test("bounty is 1 + theirs - ours, never below 1", () => {
  assert.equal(bounty(0, 1), 2);
  assert.equal(bounty(0, 5), 6);
  assert.equal(bounty(1, 1), 1);
  assert.equal(bounty(10, 2), 1);
});

test("standing", () => {
  assert.equal(standing(0, 1), "owes");
  assert.equal(standing(1, 1), "even");
  assert.equal(standing(10, 2), "ahead");
});

test("scoreboard replays in time order, whatever order events arrive", () => {
  const sb = scoreboard([
    ev("Gankface", "revenge", "Alt", 40),
    ev("Gankface", "ganked", "Friend", 1),
    ev("Gankface", "killed_me", "Friend", 2),
    ev("Gankface", "ganked", "Friend", 3),
    ev("Gankface", "revenge", "Heat", 30),
  ]);
  assert.deepEqual(sb.avengers.map((a) => [a.name, a.kills, a.points]), [["Heat", 1, 4], ["Alt", 1, 3]]);
  assert.deepEqual([sb.ours, sb.theirs], [2, 3]);
  assert.deepEqual([sb.feed[0].by, sb.feed[0].ours, sb.feed[0].theirs], ["Alt", 2, 3]);
});

test("names match case-insensitively; a kill on someone who never got us pays 1", () => {
  const sb = scoreboard([ev("Loner", "revenge", "Heat", 1), ev("rezzer  rrectem", "ganked", "x", 2), ev("Rezzer Rrectem", "revenge", "Heat", 3)]);
  assert.equal(sb.avengers[0].points, 3);
});
