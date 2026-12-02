import { analyze, type Analysis, type ThreatEvent } from "@goopkos/core";
import { db } from "@/lib/db";

interface Row {
  client_id: string;
  name: string;
  kind: string;
  reported_by: string;
  at: number;
  flags: number;
  hp: number | null;
  dead: number | null;
}

let cache: { at: number; value: Analysis } | null = null;

/** Throw away the cached analysis, e.g. right after an incident is added. */
export function forgetAnalysis(): void {
  cache = null;
}

/**
 * The scoring engine (Threat, Hated, Most Wanted, claims, payback) run over
 * every incident. The same rules, and the same golden test vectors, as the
 * in-game addon, so the website and the game agree. List pages may share a
 * result for a few seconds; pass 0 to force a fresh one (Discord replies).
 */
export async function loadAnalysis(maxAgeMs = 10_000): Promise<Analysis> {
  const now = Date.now();
  if (maxAgeMs > 0 && cache && now - cache.at < maxAgeMs) return cache.value;

  const res = await db().query<Row>(
    `select i.client_id, t.name, i.kind, i.reported_by,
            extract(epoch from i.occurred_at)::bigint::float8 as at,
            i.flags, i.hp, i.dead
       from kos_incident i join kos_target t on t.id = i.target_id`,
  );
  const events: ThreatEvent[] = res.rows.map((r) => ({
    clientId: r.client_id,
    name: r.name,
    kind: r.kind,
    reportedBy: r.reported_by,
    occurredAt: Math.floor(r.at),
    flags: r.flags,
    hp: r.hp,
    dead: r.dead,
  }));
  const value = analyze(events, Math.floor(now / 1000));
  cache = { at: now, value };
  return value;
}
