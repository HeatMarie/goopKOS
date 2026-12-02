/** revenge = one of us got them back. It never counts as a kill on us. */
export const INCIDENT_KINDS = ["killed_me", "ganked", "revenge"] as const;

export type IncidentKind = (typeof INCIDENT_KINDS)[number];

export function isIncidentKind(v: unknown): v is IncidentKind {
  return typeof v === "string" && (INCIDENT_KINDS as readonly string[]).includes(v);
}

/** One incident exactly as the addon writes it into SavedVariables. */
export interface RawIncident {
  clientId: string;
  name: string;
  kind: string;
  occurredAt: number;
  reportedBy: string;
  class?: string | null;
  level?: number | null;
  zone?: string | null;
  note?: string | null;
  /** Shared by everyone logged from the same death of one of us. */
  deathId?: string | null;
  /** Offense tags the victim chose (see RULES.flags): 1 camped, 2 quest sabotage. */
  flags?: number | null;
  /** Our health % (0-100) when they first engaged, if the addon saw it. */
  hp?: number | null;
  /** Seconds we spent dead, used with the camp tag. */
  dead?: number | null;
  /** The reporter's BattleTag ("Name#1234"), so characters can be grouped into players. */
  account?: string | null;
}

/** An incident after validation, ready to POST. */
export interface Incident {
  clientId: string;
  name: string;
  kind: IncidentKind;
  occurredAt: number;
  reportedBy: string;
  class: string | null;
  level: number | null;
  zone: string | null;
  note: string | null;
  /**
   * Incidents with the same deathId are one death with several killers (a
   * gank). Null for anything logged on its own. Scoring ignores it: every
   * killer still counts once. It is only used to show who runs together.
   */
  deathId: string | null;
  /** Offense tag bits, 0 for none. Only ever added to, never cleared. */
  flags: number;
  hp: number | null;
  dead: number | null;
  /** BattleTag of whoever reported it; null for older entries and the website. */
  account: string | null;
}

export interface Target {
  id: string;
  name: string;
  nameKey: string;
  class: string | null;
  level: number | null;
  status: "active" | "retired";
  firstSeenAt: string;
  lastSeenAt: string;
  kills: number;
  /** Times one of us got them back (kind = 'revenge'). */
  revenge: number;
  /** Times they got us: every report that is not a revenge. */
  theirs: number;
  /** Threat level: rises with their offenses, fades with time (threat.ts). */
  threat: number;
  /** How hated they are: how many of us they have wronged. */
  hated: number;
  threatTier: string | null;
  hatedTier: string | null;
  /** On the Most Wanted board (the top few by Threat carry a bounty). */
  onBoard: boolean;
  boardRank: number | null;
  /** What getting them back pays right now: their bounty, or the flat amount. */
  bounty: number;
  /** Times they camped us (several kills close together, or a camp tag). */
  camps: { count: number; longestSeconds: number; lastAt: number };
  /** Who last got them back, if anyone has. */
  lastAvengedBy: string | null;
  lastAvengedAt: string | null;
  incidentCount: number;
  lastZone: string | null;
  lastNote: string | null;
  lastReportedBy: string | null;
  lastIncidentAt: string | null;
  /** Others logged in the same deaths, most often first (at most 4). */
  ganksWith: string[];
}

export interface IngestResult {
  received: number;
  inserted: number;
  duplicates: number;
  rejected: { clientId: string; reason: string }[];
}

const MAX_NAME = 64;
const MAX_NOTE = 500;
const MAX_ZONE = 80;

function clean(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().slice(0, max);
  return s.length > 0 ? s : null;
}

/** An integer within [min, max], or null. Anything else off someone's disk is dropped, not trusted. */
function wholeNumber(v: unknown, min: number, max: number): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const n = Math.floor(v);
  return n >= min && n <= max ? n : null;
}

/**
 * Validate one raw incident. Returns the incident, or a reason string.
 * Everything crossing this boundary came off someone else's disk, so
 * nothing is trusted: types, lengths and enum membership all get checked.
 */
export function validateIncident(raw: unknown): Incident | { error: string } {
  if (typeof raw !== "object" || raw === null) return { error: "not an object" };
  const r = raw as Record<string, unknown>;

  const clientId = clean(r.clientId, 128);
  if (!clientId) return { error: "missing clientId" };

  const name = clean(r.name, MAX_NAME);
  if (!name) return { error: "missing name" };

  if (!isIncidentKind(r.kind)) return { error: `bad kind: ${String(r.kind)}` };

  const occurredAt = typeof r.occurredAt === "number" ? Math.floor(r.occurredAt) : NaN;
  if (!Number.isFinite(occurredAt) || occurredAt <= 0) return { error: "bad occurredAt" };

  const reportedBy = clean(r.reportedBy, MAX_NAME);
  if (!reportedBy) return { error: "missing reportedBy" };

  let level: number | null = null;
  if (typeof r.level === "number" && r.level >= 1 && r.level <= 100) {
    level = Math.floor(r.level);
  }

  let klass: string | null = null;
  if (typeof r.class === "string" && /^[A-Z_]{2,20}$/.test(r.class)) {
    klass = r.class;
  }

  return {
    clientId,
    name,
    kind: r.kind,
    occurredAt,
    reportedBy,
    class: klass,
    level,
    zone: clean(r.zone, MAX_ZONE),
    note: clean(r.note, MAX_NOTE),
    deathId: clean(r.deathId, 128),
    flags: wholeNumber(r.flags, 0, 255) ?? 0,
    hp: wholeNumber(r.hp, 0, 100),
    dead: wholeNumber(r.dead, 0, 86_400),
    account: battleTag(r.account),
  };
}

/** "Name#1234" or null. Anything else (junk, too long, no number) is dropped. */
export function battleTag(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return /^[^#\s][^#]{0,40}#\d{3,8}$/.test(t) ? t : null;
}

export function nameKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}
