// The scoring engine, with numbers worked out by hand from the rules (the
// comments show the arithmetic). The Lua copy is held to the same results by
// golden.test.mjs, so this file is the readable statement of the rules.
import test from "node:test";
import assert from "node:assert/strict";
import { analyze, RULES, pounceBonus, hasFlag, tierName } from "../src/index.ts";

const T0 = 1_700_000_000;
const MIN = 60, HOUR = 3600, DAY = 86400;
let n = 0;
const ev = (name, kind, by, at, extra = {}) => ({ clientId: `e${++n}`, name, kind, reportedBy: by, occurredAt: at, ...extra });
const kill = (name, by, at, extra) => ev(name, "killed_me", by, at, extra);
const revenge = (name, by, at) => ev(name, "revenge", by, at);
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);
const half = (days, v) => v * Math.pow(2, -days);

test("record: us/them counts revenges against everything else and never fades", () => {
  const a = analyze([kill("Aaa", "Me", T0), kill("Aaa", "Me", T0 + DAY), revenge("Aaa", "Me", T0 + 2 * DAY)], T0 + 400 * DAY);
  assert.equal(a.byKey.aaa.ours, 1);
  assert.equal(a.byKey.aaa.theirs, 2);
  assert.equal(a.ours, 1);
  assert.equal(a.theirs, 2);
});

test("one plain kill is 1 threat, 2 hated, and halves every 14 days", () => {
  const events = [kill("Aaa", "Me", T0)];
  const now = analyze(events, T0);
  near(now.byKey.aaa.threat, 1);
  near(now.byKey.aaa.hated, 2);
  assert.equal(now.byKey.aaa.threatTier, "Pest");
  assert.equal(now.byKey.aaa.hatedTier, "Disliked");
  near(analyze(events, T0 + 14 * DAY).byKey.aaa.threat, 0.5);
  near(analyze(events, T0 + 28 * DAY).byKey.aaa.threat, 0.25);
  near(analyze(events, T0 + 60 * DAY).byKey.aaa.hated, 1); // hated fades with a 60 day half-life
});

test("a kill is a kill: 37 plain kills stay 37 threat, no diminishing returns", () => {
  const events = Array.from({ length: 37 }, (_, i) => kill("Shit", `Victim${i}`, T0));
  const a = analyze(events, T0);
  near(a.byKey.shit.threat, 37);
  assert.equal(a.byKey.shit.theirs, 37);
});

test("pounced: the lower our health when they engaged, the more it counts", () => {
  for (const [hp, bonus] of [[100, 0], [40, 0], [39, 1], [30, 1], [29, 2], [20, 2], [19, 3], [10, 3], [9, 4], [0, 4]]) {
    assert.equal(pounceBonus(hp), bonus, `hp ${hp}`);
  }
  assert.equal(pounceBonus(null), 0);
  assert.equal(pounceBonus(undefined), 0);
  near(analyze([kill("Aaa", "Me", T0, { hp: 20 })], T0).byKey.aaa.threat, 1 + 2); // 20% is the 20-29 band
  near(analyze([kill("Aaa", "Me", T0, { hp: 15 })], T0).byKey.aaa.threat, 1 + 3);
  near(analyze([kill("Aaa", "Me", T0, { hp: 5 })], T0).byKey.aaa.threat, 1 + 4);
});

test("quest or escort sabotage adds 6", () => {
  near(analyze([kill("Aaa", "Me", T0, { flags: RULES.flags.sabotage })], T0).byKey.aaa.threat, 1 + 6);
  assert.equal(hasFlag(3, RULES.flags.camp), true);
  assert.equal(hasFlag(3, RULES.flags.sabotage), true);
  assert.equal(hasFlag(2, RULES.flags.camp), false);
  assert.equal(hasFlag(null, 1), false);
});

test("killed more than once by the same enemy close together is a camp; longer is worse", () => {
  // two kills 10 minutes apart: threat 1 + 1 (decayed 10 min) + camp bonus 3 + 1 (one ten-minute step) = 4
  const a = analyze([kill("Aaa", "Me", T0), kill("Aaa", "Me", T0 + 10 * MIN)], T0 + 10 * MIN);
  near(a.byKey.aaa.threat, 1 * Math.pow(2, -600 / (14 * DAY)) + 1 + 4);
  assert.equal(a.byKey.aaa.camps.count, 1);
  assert.equal(a.byKey.aaa.camps.longestSeconds, 600);
  // 60 seconds apart: no ten-minute step, bonus 3
  const b = analyze([kill("Bbb", "Me", T0), kill("Bbb", "Me", T0 + 60)], T0 + 60);
  near(b.byKey.bbb.threat, 1 * Math.pow(2, -60 / (14 * DAY)) + 1 + 3);
  // the bonus stops growing at 60 minutes: bonus 3 + 6 = 9
  const events = [0, 25, 50, 75].map((m) => kill("Ccc", "Me", T0 + m * MIN));
  const c = analyze(events, T0 + 75 * MIN);
  assert.equal(c.byKey.ccc.camps.longestSeconds, 75 * MIN);
  const campOnly = c.byKey.ccc.threat - events.reduce((s, e) => s + Math.pow(2, -(75 * MIN - (e.occurredAt - T0)) / (14 * DAY)), 0);
  near(campOnly, 9);
});

test("kills far apart, or on different people, are not a camp", () => {
  const far = analyze([kill("Aaa", "Me", T0), kill("Aaa", "Me", T0 + 31 * MIN)], T0 + 31 * MIN);
  assert.equal(far.byKey.aaa.camps.count, 0);
  const gank = analyze([kill("Aaa", "Me", T0), kill("Aaa", "Pal", T0 + 1), kill("Aaa", "Dre", T0 + 2)], T0 + 2);
  assert.equal(gank.byKey.aaa.camps.count, 0, "three of us at once is a gank, not a camp");
});

test("repeat camps double the camp bonus, up to 5 doublings", () => {
  const camp = (i) => [kill("Aaa", "Me", T0 + i * 2 * HOUR), kill("Aaa", "Me", T0 + i * 2 * HOUR + 60)];
  const campBonus = (events) => {
    const a = analyze(events, events[events.length - 1].occurredAt);
    return a.byKey.aaa.threat - events.reduce((s, e) => s + Math.pow(2, -(events[events.length - 1].occurredAt - e.occurredAt) / (14 * DAY)), 0);
  };
  const first = campBonus(camp(0));
  near(first, 3);
  // second camp: 3 + 6 (the first, decayed a little over 2 hours with the 30 day half-life)
  const two = campBonus([...camp(0), ...camp(1)]);
  near(two, 3 * Math.pow(2, -(2 * HOUR) / (30 * DAY)) + 6, 1e-5);
  // the multiplier reaches 32 at the sixth camp and stays there
  const many = Array.from({ length: 9 }, (_, i) => camp(i)).flat();
  assert.equal(analyze(many, many[many.length - 1].occurredAt).byKey.aaa.camps.count, 9);
  const at6 = analyze(Array.from({ length: 6 }, (_, i) => camp(i)).flat(), T0 + 5 * 2 * HOUR + 60).byKey.aaa.camps.count;
  assert.equal(at6, 6);
});

test("the doubling starts over after 60 quiet days", () => {
  const campAt = (t) => [kill("Aaa", "Me", t), kill("Aaa", "Me", t + 60)];
  const events = [...campAt(T0), ...campAt(T0 + 61 * DAY)];
  const a = analyze(events, T0 + 61 * DAY + 60);
  // second camp is a first camp again (bonus 3, not 6): total camp weight is 3 (decayed 61d at 30d half-life) + 3
  const kills = events.reduce((s, e) => s + Math.pow(2, -(T0 + 61 * DAY + 60 - e.occurredAt) / (14 * DAY)), 0);
  near(a.byKey.aaa.threat - kills, 3 * Math.pow(2, -(61 * DAY) / (30 * DAY)) + 3, 1e-4);
  // within 60 days it doubles instead
  const b = analyze([...campAt(T0), ...campAt(T0 + 59 * DAY)], T0 + 59 * DAY + 60);
  const k2 = [T0, T0 + 60, T0 + 59 * DAY, T0 + 59 * DAY + 60].reduce((s, t) => s + Math.pow(2, -(T0 + 59 * DAY + 60 - t) / (14 * DAY)), 0);
  near(b.byKey.aaa.threat - k2, 3 * Math.pow(2, -(59 * DAY) / (30 * DAY)) + 6, 1e-4);
});

test("camp tag: counts without extra kills, uses the time we were dead, merges with kills", () => {
  const tagged = analyze([kill("Aaa", "Me", T0, { flags: RULES.flags.camp, dead: 30 * MIN })], T0 + 30 * MIN);
  // base kill (decayed 30 min) + camp bonus 3 + 3 (three ten-minute steps) = 6
  near(tagged.byKey.aaa.threat, Math.pow(2, -(30 * MIN) / (14 * DAY)) + 6);
  assert.equal(tagged.byKey.aaa.theirs, 1);
  assert.equal(tagged.byKey.aaa.camps.count, 1);
  // no time recorded: counts as the default 10 minutes (bonus 4)
  const noTime = analyze([kill("Bbb", "Me", T0, { flags: RULES.flags.camp })], T0 + 10 * MIN);
  near(noTime.byKey.bbb.threat, Math.pow(2, -(10 * MIN) / (14 * DAY)) + 4);
  // a tag plus a kill chain over the same stretch is ONE camp, not two
  const both = analyze([kill("Ccc", "Me", T0, { flags: RULES.flags.camp, dead: 20 * MIN }), kill("Ccc", "Me", T0 + 15 * MIN)], T0 + 20 * MIN);
  assert.equal(both.byKey.ccc.camps.count, 1);
  // three of us tagging the same camp is still one
  const three = analyze(
    ["Me", "Pal", "Dre"].map((v, i) => kill("Ddd", v, T0 + i * 60, { flags: RULES.flags.camp, dead: 20 * MIN })),
    T0 + 30 * MIN,
  );
  assert.equal(three.byKey.ddd.camps.count, 1);
});

test("Most Wanted: only the top 5 by threat carry a bounty", () => {
  const events = [];
  for (let e = 1; e <= 7; e++) for (let v = 0; v < 8 - e; v++) events.push(kill(`Enemy${e}`, `V${e}-${v}`, T0));
  const a = analyze(events, T0);
  assert.deepEqual(a.board.map((x) => x.name), ["Enemy1", "Enemy2", "Enemy3", "Enemy4", "Enemy5"]);
  assert.equal(a.byKey.enemy1.boardRank, 1);
  assert.equal(a.byKey.enemy6.onBoard, false);
  assert.equal(a.byKey.enemy1.bounty, 7); // round(7 threat), above the 5 point minimum
  assert.equal(a.byKey.enemy5.bounty, 5); // 3 threat, paid at the 5 point minimum
  assert.equal(a.byKey.enemy6.bounty, 5); // not on the board: the flat amount
});

test("claiming a bounty pays it, removes it and halves their threat", () => {
  const events = [];
  for (let e = 1; e <= 7; e++) for (let v = 0; v < 8 - e; v++) events.push(kill(`Enemy${e}`, `V${e}-${v}`, T0));
  events.push(revenge("Enemy1", "Hunter", T0 + 1)); // on the board: pays round(7) = 7, threat 7 -> 3.5
  events.push(revenge("Enemy7", "Hunter", T0 + 2)); // not on the board: flat 5
  const a = analyze(events, T0 + 2);
  near(a.byKey.enemy1.threat, 3.5, 1e-3);
  assert.equal(a.byKey.enemy1.ours, 1);
  assert.equal(a.byKey.enemy1.theirs, 7, "their kills on us never change");
  assert.deepEqual(a.avengers, [{ name: "Hunter", kills: 2, points: 12, lastAt: T0 + 2 }]);
  assert.deepEqual(a.feed.map((f) => [f.target, f.points, f.bountied]), [["Enemy7", 5, false], ["Enemy1", 7, true]]);
  // board after: Enemy2 6, Enemy3 5, Enemy4 4, Enemy1 3.5, Enemy5 3
  assert.deepEqual(a.board.map((x) => x.name), ["Enemy2", "Enemy3", "Enemy4", "Enemy1", "Enemy5"]);
});

test("a second revenge on the same body finds the bounty already collected", () => {
  const events = [kill("Aaa", "A", T0), kill("Aaa", "B", T0), kill("Aaa", "C", T0), kill("Aaa", "D", T0), kill("Aaa", "E", T0), kill("Aaa", "F", T0), kill("Aaa", "G", T0)];
  events.push(revenge("Aaa", "Hunter", T0 + 1), revenge("Aaa", "Sidekick", T0 + 2));
  const a = analyze(events, T0 + 2);
  const pay = Object.fromEntries(a.avengers.map((x) => [x.name, x.points]));
  assert.equal(pay.Hunter, 7);
  assert.ok(pay.Sidekick >= 5, "still paid something");
});

test("a revenge on someone with no kills on us is not on the list and pays the flat amount", () => {
  const a = analyze([revenge("Zzz", "Me", T0)], T0);
  assert.equal(a.byKey.zzz.theirs, 0);
  assert.equal(a.byKey.zzz.onBoard, false);
  assert.equal(a.avengers[0].points, 5);
});

test("hated: counts each of us they wronged, caps per person, and clears when that person gets them", () => {
  // two people, one kill each: 2 + 2
  near(analyze([kill("Aaa", "Me", T0), kill("Aaa", "Pal", T0)], T0).byKey.aaa.hated, 4);
  // one person killed four times in a row: 2, 4, 6, then capped at 6
  const four = [0, 1, 2, 3].map((i) => kill("Bbb", "Me", T0 + i * 40 * MIN));
  near(analyze(four, T0 + 3 * 40 * MIN).byKey.bbb.hated, 6, 0.01);
  // Me gets them back: their grudge is settled, Pal's stays
  const settled = analyze([kill("Ccc", "Me", T0), kill("Ccc", "Pal", T0), revenge("Ccc", "Me", T0 + 1)], T0 + 1);
  near(settled.byKey.ccc.hated, 2, 1e-4);
  assert.equal(analyze([kill("Ddd", "Me", T0)], T0).byKey.ddd.hatedTier, "Disliked");
  // a 2 hated kill with tiny threat: hated and threat are separate meters
  const grudge = analyze([kill("Eee", "Me", T0 + 0)], T0 + 28 * DAY).byKey.eee;
  assert.ok(grudge.hated > grudge.threat);
});

test("tiers", () => {
  assert.equal(tierName(0.49, RULES.threatTiers), null);
  assert.equal(tierName(0.5, RULES.threatTiers), "Pest");
  assert.equal(tierName(1, RULES.threatTiers), "Pest");
  assert.equal(tierName(4, RULES.threatTiers), "Menace");
  assert.equal(tierName(10, RULES.threatTiers), "Terror");
  assert.equal(tierName(25, RULES.threatTiers), "Scourge");
  assert.equal(tierName(500, RULES.threatTiers), "Scourge");
  assert.equal(tierName(16, RULES.hatedTiers), "Archenemy");
});

test("names are matched ignoring case and extra spaces; events after asOf are ignored", () => {
  const a = analyze([kill("Aaa  Bbb", "Me", T0), kill("aaa bbb", "Pal", T0 + 1), kill("Later", "Me", T0 + 100)], T0 + 1);
  assert.equal(a.byKey["aaa bbb"].theirs, 2);
  assert.equal(a.byKey.later, undefined);
});

test("same inputs in any order give the same answer", () => {
  const events = [kill("Aaa", "Me", T0), kill("Bbb", "Pal", T0), revenge("Aaa", "Me", T0 + 5), kill("Aaa", "Me", T0 + 9)];
  const one = analyze(events, T0 + 20);
  const two = analyze([...events].reverse(), T0 + 20);
  assert.deepEqual(one, two);
});

test("empty and junk input", () => {
  const a = analyze([], T0);
  assert.deepEqual([a.enemies.length, a.board.length, a.avengers.length, a.ours, a.theirs], [0, 0, 0, 0, 0]);
  assert.doesNotThrow(() => analyze([null, { name: "" }, { name: "X", occurredAt: "no" }], T0));
});

test("the doubling is capped: the 6th camp and every later one carry 32x", () => {
  const camps = Array.from({ length: 9 }, (_, i) => [kill("Aaa", "Me", T0 + i * 2 * HOUR), kill("Aaa", "Me", T0 + i * 2 * HOUR + 60)]);
  const events = camps.flat();
  const end = events[events.length - 1].occurredAt;
  const a = analyze(events, end);
  const weights = [3, 6, 12, 24, 48, 96, 96, 96, 96]; // 3 x 2^min(n-1, 5)
  const campAcc = weights.reduce((s, w, i) => s + w * Math.pow(2, -(end - (T0 + i * 2 * HOUR + 60)) / (30 * DAY)), 0);
  const killsAcc = events.reduce((s, e) => s + Math.pow(2, -(end - e.occurredAt) / (14 * DAY)), 0);
  near(a.byKey.aaa.threat, campAcc + killsAcc, 1e-4);
});

test("one fresh plain kill is on the board and a Pest, even a few minutes later", () => {
  const a = analyze([kill("Aaa", "Me", T0)], T0 + 5 * MIN);
  assert.equal(a.byKey.aaa.onBoard, true);
  assert.equal(a.byKey.aaa.threatTier, "Pest");
  assert.equal(a.byKey.aaa.bounty, 5);
});
