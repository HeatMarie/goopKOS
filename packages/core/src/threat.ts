/**
 * The scoring engine: us/them, Threat, Hated, the Most Wanted board, claims.
 *
 * A pure function of the incident list and a point in time. Nothing is stored:
 * every client (the addon in Lua, the site here) replays the same incidents
 * with the same rules and arrives at the same numbers. The rules come from
 * rules-v1.json (see scripts/gen-rules.mjs). The Lua twin is in
 * addon/GoopKOS/Rivalry.lua; golden test vectors keep the two identical.
 *
 * Three layers per enemy:
 *  1. Record  ours/theirs: revenges vs everything else. Never fades.
 *  2. Threat  rises with offenses, fades with time, halves when they are
 *             claimed. This is what the bounty is built from.
 *  3. Hated   a grudge meter: how many of us they have wronged, and how
 *             badly. Separate from Threat (a nobody can be deeply hated).
 *
 * Bounties are not automatic for everyone: the top `board.size` enemies by
 * Threat carry one (the Most Wanted board). A revenge on a bountied enemy
 * collects it (the enemy's Threat is halved); a revenge on anyone else pays a
 * flat amount.
 */
import { RULES } from "./rulesData.ts";

export interface ThreatEvent {
  clientId: string;
  /** The enemy. */
  name: string;
  /** "revenge" = one of us got them. Anything else = they got one of us. */
  kind: string;
  /** Who logged it: the victim for a kill on us, the avenger for a revenge. */
  reportedBy: string;
  /** Unix seconds. */
  occurredAt: number;
  /** Offense tags (RULES.flags): camp, sabotage. */
  flags?: number | null;
  /** Our health % when they first engaged (0-100), if known. */
  hp?: number | null;
  /** Seconds we spent dead, used with the camp tag. */
  dead?: number | null;
}

export interface Enemy {
  key: string;
  name: string;
  ours: number;
  theirs: number;
  threat: number;
  hated: number;
  threatTier: string | null;
  hatedTier: string | null;
  /** On the Most Wanted board right now. */
  onBoard: boolean;
  /** 1 = top of the board, or null when not on it. */
  boardRank: number | null;
  /** Points for getting them back right now. */
  bounty: number;
  lastKillAt: number;
  camps: { count: number; longestSeconds: number; lastAt: number };
}

export interface Payback {
  target: string;
  by: string;
  at: number;
  points: number;
  /** True when this collected a Most Wanted bounty (not just the flat amount). */
  bountied: boolean;
  ours: number;
  theirs: number;
}

export interface Avenger {
  name: string;
  kills: number;
  points: number;
  lastAt: number;
}

export interface Analysis {
  asOf: number;
  /** Everyone seen, board first, then by threat. */
  enemies: Enemy[];
  byKey: Record<string, Enemy>;
  /** Most Wanted, top first. */
  board: Enemy[];
  /** Points per avenger, most first. */
  avengers: Avenger[];
  /** Newest first. */
  feed: Payback[];
  /** Crew totals across every enemy. */
  ours: number;
  theirs: number;
}

export const key = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, " ");

const DAY = 86400;
const round = (x: number): number => Math.floor(x + 0.5);
const decay = (value: number, seconds: number, halfLifeDays: number): number =>
  seconds <= 0 || value === 0 ? value : value * Math.pow(2, -seconds / (halfLifeDays * DAY));

/** Integer bit test without bit operators, so Lua 5.1 and this agree. */
export function hasFlag(flags: number | null | undefined, bit: number): boolean {
  return typeof flags === "number" && Math.floor(flags / bit) % 2 === 1;
}

/** The pounce bonus for our health when they first engaged. */
export function pounceBonus(hp: number | null | undefined, rules = RULES): number {
  if (typeof hp !== "number") return 0;
  for (const step of rules.pounce) if (hp < step.hpBelow) return step.bonus;
  return 0;
}

export function tierName(value: number, tiers: readonly { min: number; name: string }[]): string | null {
  let name: string | null = null;
  for (const t of tiers) if (value >= t.min) name = t.name;
  return name;
}

interface Item {
  t: number;
  order: number; // kill 0, camp 1, revenge 2 at the same instant
  id: string;
  ev?: ThreatEvent;
  campWeight?: number;
  campStart?: number;
  campEnd?: number;
  enemy: string;
}

interface State {
  name: string;
  ours: number;
  theirs: number;
  base: number;
  camp: number;
  last: number;
  victims: Map<string, { acc: number; last: number }>;
  lastKillAt: number;
  camps: { count: number; longestSeconds: number; lastAt: number };
}

/** Camp events for every enemy, with the doubling already applied. */
function campEvents(kills: ThreatEvent[], asOf: number, rules = RULES): Item[] {
  const gap = rules.camp.gapMinutes * 60;
  const byEnemy = new Map<string, ThreatEvent[]>();
  for (const k of kills) {
    const list = byEnemy.get(key(k.name)) ?? [];
    list.push(k);
    byEnemy.set(key(k.name), list);
  }

  const out: Item[] = [];
  for (const [enemy, list] of byEnemy) {
    const intervals: { start: number; end: number }[] = [];

    // Killed more than once by them, close together: a camp.
    const byVictim = new Map<string, ThreatEvent[]>();
    for (const k of list) {
      const v = key(k.reportedBy);
      const l = byVictim.get(v) ?? [];
      l.push(k);
      byVictim.set(v, l);
    }
    for (const mine of byVictim.values()) {
      mine.sort((a, b) => a.occurredAt - b.occurredAt || (a.clientId < b.clientId ? -1 : a.clientId > b.clientId ? 1 : 0));
      let first = mine[0]!.occurredAt;
      let last = first;
      let count = 1;
      for (let i = 1; i < mine.length; i++) {
        const t = mine[i]!.occurredAt;
        if (t - last <= gap) {
          last = t;
          count++;
        } else {
          if (count >= 2) intervals.push({ start: first, end: last });
          first = last = t;
          count = 1;
        }
      }
      if (count >= 2) intervals.push({ start: first, end: last });
    }

    // The victim tagged it: they were camped for this long.
    for (const k of list) {
      if (!hasFlag(k.flags, rules.flags.camp)) continue;
      const len = typeof k.dead === "number" && k.dead > 0 ? k.dead : rules.camp.tagDefaultSeconds;
      intervals.push({ start: k.occurredAt, end: k.occurredAt + len });
    }
    if (intervals.length === 0) continue;

    // Overlapping or touching intervals (several victims, tag plus kills) are one camp.
    intervals.sort((a, b) => a.start - b.start || a.end - b.end);
    const merged: { start: number; end: number }[] = [];
    for (const iv of intervals) {
      const top = merged[merged.length - 1];
      if (top && iv.start <= top.end + gap) top.end = Math.max(top.end, iv.end);
      else merged.push({ ...iv });
    }

    // The same enemy camping again doubles the bonus, up to the cap, and the
    // count starts over after a long quiet stretch.
    let n = 0;
    let prevEnd = 0;
    for (const c of merged) {
      n = n > 0 && c.start - prevEnd <= rules.camp.resetDays * DAY ? n + 1 : 1;
      prevEnd = c.end;
      const minutes = Math.min((c.end - c.start) / 60, rules.camp.maxLengthMinutes);
      const bonus = rules.camp.base + Math.floor(minutes / 10) * rules.camp.perTenMinutes;
      const weight = bonus * Math.pow(2, Math.min(n - 1, rules.camp.maxDoublings));
      out.push({
        t: Math.min(c.end, asOf), order: 1, id: `camp:${enemy}:${c.end}`, enemy,
        campWeight: weight, campStart: c.start, campEnd: c.end,
      });
    }
  }
  return out;
}

/**
 * Replay the incidents up to `asOf` and return everything the UI needs.
 * Events after `asOf` are ignored, so asking twice (now, and a day ago) gives
 * a trend.
 */
export function analyze(events: readonly ThreatEvent[], asOf: number, rules = RULES): Analysis {
  const seen = events.filter(
    (e) => e && typeof e.name === "string" && e.name.trim() !== "" && typeof e.occurredAt === "number" && e.occurredAt <= asOf,
  );
  const kills = seen.filter((e) => e.kind !== "revenge");

  const items: Item[] = [
    ...seen.map((ev): Item => ({ t: ev.occurredAt, order: ev.kind === "revenge" ? 2 : 0, id: ev.clientId, ev, enemy: key(ev.name) })),
    ...campEvents(kills, asOf, rules),
  ];
  items.sort((a, b) => a.t - b.t || a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const states = new Map<string, State>();
  const get = (k: string, name: string): State => {
    let s = states.get(k);
    if (!s) {
      s = {
        name: name.trim(), ours: 0, theirs: 0, base: 0, camp: 0, last: 0, victims: new Map(),
        lastKillAt: 0, camps: { count: 0, longestSeconds: 0, lastAt: 0 },
      };
      states.set(k, s);
    }
    return s;
  };
  const touch = (s: State, t: number): void => {
    if (s.last === 0) s.last = t;
    s.base = decay(s.base, t - s.last, rules.threat.halfLifeDays);
    s.camp = decay(s.camp, t - s.last, rules.threat.campHalfLifeDays);
    s.last = Math.max(s.last, t);
  };
  const threatAt = (s: State, t: number): number =>
    decay(s.base, t - s.last, rules.threat.halfLifeDays) + decay(s.camp, t - s.last, rules.threat.campHalfLifeDays);
  const boardAt = (t: number): string[] =>
    [...states.entries()]
      .map(([k, s]) => ({ k, v: threatAt(s, t) }))
      .filter((x) => x.v >= rules.board.minThreat)
      .sort((a, b) => b.v - a.v || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
      .slice(0, rules.board.size)
      .map((x) => x.k);

  const avengers = new Map<string, Avenger>();
  const feed: Payback[] = [];
  let ours = 0;
  let theirs = 0;

  for (const it of items) {
    if (it.campWeight !== undefined) {
      const s = states.get(it.enemy)!;
      touch(s, it.t);
      s.camp += it.campWeight;
      s.camps.count++;
      s.camps.longestSeconds = Math.max(s.camps.longestSeconds, it.campEnd! - it.campStart!);
      s.camps.lastAt = it.campEnd!;
      continue;
    }

    const ev = it.ev!;
    const s = get(it.enemy, ev.name);
    const victim = key(ev.reportedBy);

    if (ev.kind !== "revenge") {
      touch(s, it.t);
      s.base += rules.kill.base + pounceBonus(ev.hp, rules) + (hasFlag(ev.flags, rules.flags.sabotage) ? rules.sabotageBonus : 0);
      s.theirs++;
      theirs++;
      s.lastKillAt = Math.max(s.lastKillAt, it.t);
      const v = s.victims.get(victim) ?? { acc: 0, last: it.t };
      v.acc = Math.min(rules.hated.perVictimCap, decay(v.acc, it.t - v.last, rules.hated.halfLifeDays) + rules.hated.perKill);
      v.last = it.t;
      s.victims.set(victim, v);
      continue;
    }

    // Revenge: collect the bounty if they are on the board, else the flat amount.
    const onBoard = boardAt(it.t).includes(it.enemy);
    let points: number = rules.claim.flatPoints;
    if (onBoard) {
      points = Math.max(rules.claim.minBountyPoints, round(threatAt(s, it.t)));
      touch(s, it.t);
      s.base *= rules.claim.threatFactor;
      s.camp *= rules.claim.threatFactor;
    }
    // A hunt finished on purpose pays a bonus on top (the avenger tagged it).
    if (hasFlag(ev.flags, rules.flags.hunted)) points += rules.claim.huntBonus;
    s.ours++;
    ours++;
    // This person's grudge against them is settled.
    const v = s.victims.get(victim);
    if (v) {
      v.acc = 0;
      v.last = it.t;
    }

    const by = ev.reportedBy.trim();
    const a = avengers.get(victim) ?? { name: by, kills: 0, points: 0, lastAt: 0 };
    a.kills++;
    a.points += points;
    a.lastAt = it.t;
    avengers.set(victim, a);
    feed.push({ target: s.name, by, at: it.t, points, bountied: onBoard, ours: s.ours, theirs: s.theirs });
  }

  // The picture at `asOf`.
  const boardKeys = boardAt(asOf);
  const enemies: Enemy[] = [...states.entries()].map(([k, s]) => {
    const threat = threatAt(s, asOf);
    let hated = 0;
    for (const v of s.victims.values()) hated += decay(v.acc, asOf - v.last, rules.hated.halfLifeDays);
    const rank = boardKeys.indexOf(k);
    const onBoard = rank >= 0;
    return {
      key: k,
      name: s.name,
      ours: s.ours,
      theirs: s.theirs,
      threat,
      hated,
      threatTier: tierName(threat, rules.threatTiers),
      hatedTier: tierName(hated, rules.hatedTiers),
      onBoard,
      boardRank: onBoard ? rank + 1 : null,
      bounty: onBoard ? Math.max(rules.claim.minBountyPoints, round(threat)) : rules.claim.flatPoints,
      lastKillAt: s.lastKillAt,
      camps: { ...s.camps },
    };
  });
  enemies.sort(
    (a, b) =>
      (a.boardRank ?? 1e9) - (b.boardRank ?? 1e9) || b.threat - a.threat || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
  const byKey: Record<string, Enemy> = {};
  for (const e of enemies) byKey[e.key] = e;

  return {
    asOf,
    enemies,
    byKey,
    board: boardKeys.map((k) => byKey[k]!),
    avengers: [...avengers.values()].sort(
      (a, b) =>
        b.points - a.points || b.kills - a.kills || b.lastAt - a.lastAt ||
        (key(a.name) < key(b.name) ? -1 : key(a.name) > key(b.name) ? 1 : 0),
    ),
    feed: feed.reverse(),
    ours,
    theirs,
  };
}
