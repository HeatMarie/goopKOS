// Inputs for the golden vectors. `node scripts/golden-update.mjs` runs the
// TypeScript engine over these and writes engine-v1.json; BOTH the TypeScript
// and the Lua engine are then tested against that file, so they cannot drift.
// Add a scenario here whenever a rule changes or a bug is found.
const T0 = 1_700_000_000;
const MIN = 60, HOUR = 3600, DAY = 86400;
let n = 0;
const ev = (name, kind, by, at, extra = {}) => ({ clientId: `g${String(++n).padStart(4, "0")}`, name, kind, reportedBy: by, occurredAt: at, ...extra });
const kill = (name, by, at, extra) => ev(name, "killed_me", by, at, extra);
const revenge = (name, by, at, extra) => ev(name, "revenge", by, at, extra);

// A small deterministic generator, so the big scenario never changes between runs.
function lcg(seed) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

function season() {
  const rnd = lcg(20261201);
  const enemies = Array.from({ length: 24 }, (_, i) => `Enemy ${String.fromCharCode(65 + i)}`);
  const victims = ["Heat", "Dre", "Pal", "Moss", "Kit", "Rue"];
  const events = [];
  for (let i = 0; i < 420; i++) {
    const at = T0 + Math.floor(rnd() * 40 * DAY);
    const enemy = enemies[Math.floor(rnd() ** 2 * enemies.length)];
    const who = victims[Math.floor(rnd() * victims.length)];
    if (rnd() < 0.18) { events.push(revenge(enemy, who, at)); continue; }
    const extra = {};
    if (rnd() < 0.3) extra.hp = Math.floor(rnd() * 70);
    if (rnd() < 0.08) extra.flags = 2;
    if (rnd() < 0.1) { extra.flags = (extra.flags ?? 0) + 1; if (rnd() < 0.6) extra.dead = Math.floor(rnd() * 45) * MIN + 120; }
    events.push(kill(enemy, who, at, extra));
    // some enemies keep going: a chain of kills on the same person
    if (rnd() < 0.2) for (let k = 1; k <= 1 + Math.floor(rnd() * 4); k++) events.push(kill(enemy, who, at + k * Math.floor(rnd() * 20 * MIN + 30), rnd() < 0.2 ? { hp: Math.floor(rnd() * 40) } : {}));
  }
  return events;
}

export const scenarios = [
  { name: "one plain kill, now", asOf: T0, events: [kill("Aaa", "Me", T0)] },
  { name: "one plain kill, 14 days on", asOf: T0 + 14 * DAY, events: [kill("Aaa", "Me", T0)] },
  { name: "one plain kill, 60 days on", asOf: T0 + 60 * DAY, events: [kill("Aaa", "Me", T0)] },
  { name: "pounced at 15%", asOf: T0, events: [kill("Aaa", "Me", T0, { hp: 15 })] },
  { name: "sabotage", asOf: T0, events: [kill("Aaa", "Me", T0, { flags: 2 })] },
  { name: "camp by kills, 10 minutes", asOf: T0 + 10 * MIN, events: [kill("Aaa", "Me", T0), kill("Aaa", "Me", T0 + 10 * MIN)] },
  { name: "camp by kills, 75 minutes (capped)", asOf: T0 + 75 * MIN, events: [0, 25, 50, 75].map((m) => kill("Ccc", "Me", T0 + m * MIN)) },
  { name: "gank is not a camp", asOf: T0 + 2, events: [kill("Aaa", "Me", T0), kill("Aaa", "Pal", T0 + 1), kill("Aaa", "Dre", T0 + 2)] },
  { name: "camp tag with time dead", asOf: T0 + 30 * MIN, events: [kill("Aaa", "Me", T0, { flags: 1, dead: 30 * MIN })] },
  { name: "camp tag without time", asOf: T0 + 10 * MIN, events: [kill("Bbb", "Me", T0, { flags: 1 })] },
  { name: "tag and kills are one camp", asOf: T0 + 20 * MIN, events: [kill("Ccc", "Me", T0, { flags: 1, dead: 20 * MIN }), kill("Ccc", "Me", T0 + 15 * MIN)] },
  {
    name: "eight camps: doubling is capped",
    asOf: T0 + 8 * 2 * HOUR,
    events: Array.from({ length: 8 }, (_, i) => [kill("Aaa", "Me", T0 + i * 2 * HOUR), kill("Aaa", "Me", T0 + i * 2 * HOUR + 60)]).flat(),
  },
  {
    name: "camp doubling resets after 60 days",
    asOf: T0 + 62 * DAY,
    events: [kill("Aaa", "Me", T0), kill("Aaa", "Me", T0 + 60), kill("Aaa", "Me", T0 + 61 * DAY), kill("Aaa", "Me", T0 + 61 * DAY + 60)],
  },
  {
    name: "seven enemies, claim on the board and off it",
    asOf: T0 + 2,
    events: [
      ...Array.from({ length: 7 }, (_, e) => Array.from({ length: 7 - e }, (_, v) => kill(`Enemy${e + 1}`, `V${e + 1}-${v}`, T0))).flat(),
      revenge("Enemy1", "Hunter", T0 + 1),
      revenge("Enemy7", "Hunter", T0 + 2),
    ],
  },
  {
    name: "hated: caps per person and clears when they get them",
    asOf: T0 + 5 * HOUR,
    events: [
      ...[0, 1, 2, 3].map((i) => kill("Bbb", "Me", T0 + i * 40 * MIN)),
      kill("Ccc", "Me", T0), kill("Ccc", "Pal", T0), revenge("Ccc", "Me", T0 + 1),
    ],
  },
  {
    name: "avenger ties are broken by points, kills, recency, then name",
    asOf: T0 + 10,
    events: [
      kill("E1", "x", T0), kill("E2", "x", T0), kill("E3", "x", T0),
      revenge("E1", "Zed", T0 + 5), revenge("E2", "Amy", T0 + 5), // same points, same time: name decides
      revenge("E3", "Bob", T0 + 6), revenge("E3", "Bob", T0 + 7), revenge("E3", "Cat", T0 + 8), // Bob has more kills than Cat
    ],
  },
  {
    name: "equal points, more kills ranks first",
    asOf: T0 + 10,
    events: [
      ...Array.from({ length: 10 }, (_, i) => kill("Big", `v${i}`, T0)),
      revenge("Nobody1", "Bob", T0 + 1), revenge("Nobody2", "Bob", T0 + 2), // two flat 5s = 10 points, 2 kills
      revenge("Big", "Dan", T0 + 3), // collects the bounty: 10 points, 1 kill
    ],
  },
  { name: "a hunt finished: bonus on top, on and off the board",
    asOf: T0 + 100,
    events: [
      kill("Aaa", "Me", T0), kill("Aaa", "Pal", T0 + 1), kill("Aaa", "Dre", T0 + 2),
      kill("Bbb", "Me", T0 + 3),
      revenge("Aaa", "Me", T0 + 50, { flags: 4 }),
      revenge("Bbb", "Pal", T0 + 60, { flags: 4 }),
      revenge("Bbb", "Me", T0 + 70),
    ] },
  { name: "revenge only", asOf: T0, events: [revenge("Zzz", "Me", T0)] },
  { name: "names ignore case and spacing", asOf: T0 + 1, events: [kill("Aaa  Bbb", "Me", T0), kill("aaa bbb", "Pal", T0 + 1), kill("Later", "Me", T0 + 100)] },
  { name: "a whole season: 420 events, 24 enemies", asOf: T0 + 41 * DAY, events: season() },
  { name: "the same season a week earlier", asOf: T0 + 34 * DAY, events: season() },
];
