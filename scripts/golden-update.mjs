// Regenerates packages/core/test/golden/engine-v1.json from scenarios.mjs using
// the TypeScript engine. Review the diff before committing: it is the
// definition of "correct" that the Lua engine is tested against.
//   node --experimental-strip-types scripts/golden-update.mjs
import { writeFileSync } from "node:fs";
import { analyze } from "../packages/core/src/index.ts";
import { scenarios } from "../packages/core/test/golden/scenarios.mjs";

export function summarize(a) {
  const enemies = {};
  for (const e of a.enemies) {
    enemies[e.key] = {
      ours: e.ours, theirs: e.theirs, threat: e.threat, hated: e.hated,
      threatTier: e.threatTier, hatedTier: e.hatedTier, onBoard: e.onBoard, boardRank: e.boardRank,
      bounty: e.bounty, lastKillAt: e.lastKillAt, camps: e.camps,
    };
  }
  return {
    ours: a.ours, theirs: a.theirs, enemies,
    board: a.board.map((e) => e.key),
    avengers: a.avengers.map((x) => ({ name: x.name, kills: x.kills, points: x.points, lastAt: x.lastAt })),
    feed: a.feed.map((f) => ({ target: f.target, by: f.by, at: f.at, points: f.points, bountied: f.bountied })),
  };
}

if (process.argv[1]?.endsWith("golden-update.mjs")) {
  const out = scenarios.map((s) => ({ name: s.name, asOf: s.asOf, events: s.events, expect: summarize(analyze(s.events, s.asOf)) }));
  writeFileSync("packages/core/test/golden/engine-v1.json", JSON.stringify(out, null, 1) + "\n");
  console.log(`wrote ${out.length} scenarios`);
}
