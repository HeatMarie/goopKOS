/**
 * The game inside the game.
 *
 * Every enemy we have logged is a rivalry with a score, ours-theirs:
 *   ours   = times one of us got them back (kind = 'revenge')
 *   theirs = times they got us (killed_me or ganked, anything but revenge)
 * A brand-new enemy who just killed someone is 0-1. Getting them back makes
 * it 1-1.
 *
 * Killing someone who owes us is worth more than farming someone we already
 * beat: the bounty on a target is 1 + (theirs - ours), never below 1. So
 * 0-5 is worth 6, 1-1 is worth 1, and 10-2 is worth 1.
 *
 * Nothing here is stored. The score is replayed from the incident list in
 * time order, so the addon (Rivalry.lua, same rules) and the site agree as
 * long as they hold the same incidents.
 */

export interface RivalryEvent {
  name: string;
  kind: string;
  reportedBy: string;
  /** Unix seconds. */
  occurredAt: number;
}

export type Standing = "owes" | "even" | "ahead";

export function bounty(ours: number, theirs: number): number {
  return Math.max(1, 1 + theirs - ours);
}

/** Who is up in this rivalry, from our side. */
export function standing(ours: number, theirs: number): Standing {
  if (theirs > ours) return "owes";
  if (theirs < ours) return "ahead";
  return "even";
}

export interface PaybackEntry {
  /** Enemy name as first seen in the events. */
  target: string;
  by: string;
  at: number;
  /** Bounty collected for this kill. */
  points: number;
  /** The score right after it landed. */
  ours: number;
  theirs: number;
}

export interface Avenger {
  name: string;
  kills: number;
  points: number;
  lastAt: number;
}

export interface Scoreboard {
  /** Newest first. */
  feed: PaybackEntry[];
  /** Most points first. */
  avengers: Avenger[];
  /** Crew totals across every enemy. */
  ours: number;
  theirs: number;
}

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** Replay the incidents oldest-first, awarding each revenge its bounty. */
export function scoreboard(events: readonly RivalryEvent[]): Scoreboard {
  const sorted = [...events].sort((a, b) => a.occurredAt - b.occurredAt);
  const score = new Map<string, { ours: number; theirs: number }>();
  const avengers = new Map<string, Avenger>();
  const feed: PaybackEntry[] = [];
  let ours = 0;
  let theirs = 0;

  for (const e of sorted) {
    const k = key(e.name);
    const s = score.get(k) ?? { ours: 0, theirs: 0 };
    score.set(k, s);

    if (e.kind !== "revenge") {
      s.theirs++;
      theirs++;
      continue;
    }

    const points = bounty(s.ours, s.theirs);
    s.ours++;
    ours++;

    const who = key(e.reportedBy);
    const a = avengers.get(who) ?? { name: e.reportedBy.trim(), kills: 0, points: 0, lastAt: 0 };
    a.kills++;
    a.points += points;
    a.lastAt = e.occurredAt;
    avengers.set(who, a);

    feed.push({
      target: e.name.trim(), by: e.reportedBy.trim(), at: e.occurredAt,
      points, ours: s.ours, theirs: s.theirs,
    });
  }

  return {
    feed: feed.reverse(),
    avengers: [...avengers.values()].sort(
      (a, b) => b.points - a.points || b.kills - a.kills || b.lastAt - a.lastAt,
    ),
    ours,
    theirs,
  };
}
