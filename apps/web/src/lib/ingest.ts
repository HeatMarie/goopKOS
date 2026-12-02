import type { PoolClient } from "pg";
import { nameKey, type Incident } from "@goopkos/core";
import { forgetAnalysis } from "@/lib/engine";

/**
 * Upsert the target, then insert the incident keyed on clientId. Returns true
 * if the incident was new. Shared by the watcher upload and the web form so
 * both go through the same idempotent path. Call inside a transaction.
 */
export async function insertIncident(
  client: PoolClient,
  incident: Incident,
  source: "addon" | "web" | "discord",
): Promise<boolean> {
  const targetRes = await client.query<{ id: string }>(
    `insert into kos_target (name, name_key, class, level, first_seen_at, last_seen_at)
     values ($1, $2, $3, $4, to_timestamp($5), to_timestamp($5))
     on conflict (name_key) do update set
       name         = excluded.name,
       class        = coalesce(excluded.class, kos_target.class),
       level        = coalesce(excluded.level, kos_target.level),
       first_seen_at = least(kos_target.first_seen_at, excluded.first_seen_at),
       last_seen_at  = greatest(kos_target.last_seen_at, excluded.last_seen_at)
     returning id`,
    [incident.name, nameKey(incident.name), incident.class, incident.level, incident.occurredAt],
  );

  const insertRes = await client.query<{ inserted: boolean }>(
    `insert into kos_incident
       (target_id, kind, note, zone, occurred_at, reported_by, source, client_id, death_id, flags, hp, dead, reporter_account)
     values ($1, $2, $3, $4, to_timestamp($5), $6, $7, $8, $9, $10, $11, $12, $13)
     -- Already held: a later copy may know more (a peer on an older addon strips
     -- the extras when it relays; the victim learns how long a camp lasted only
     -- after resurrecting). Take what is new and never lose what we have: the
     -- first death id and hp win, flags only gain bits, dead only grows.
     on conflict (client_id) do update set
       death_id = coalesce(kos_incident.death_id, excluded.death_id),
       flags    = kos_incident.flags | excluded.flags,
       hp       = coalesce(kos_incident.hp, excluded.hp),
       dead     = greatest(kos_incident.dead, excluded.dead),
       reporter_account = coalesce(kos_incident.reporter_account, excluded.reporter_account)
     where (kos_incident.death_id is null and excluded.death_id is not null)
        or (kos_incident.reporter_account is null and excluded.reporter_account is not null)
        or (kos_incident.flags | excluded.flags) <> kos_incident.flags
        or (kos_incident.hp is null and excluded.hp is not null)
        or coalesce(excluded.dead, 0) > coalesce(kos_incident.dead, 0)
     returning (xmax = 0) as inserted`,
    [
      targetRes.rows[0]!.id,
      incident.kind,
      incident.note,
      incident.zone,
      incident.occurredAt,
      incident.reportedBy,
      source,
      incident.clientId,
      incident.deathId,
      incident.flags,
      incident.hp,
      incident.dead,
      incident.account,
    ],
  );

  // A row that came back by updating an existing one is a duplicate, not new.
  const added = insertRes.rowCount === 1 && insertRes.rows[0]?.inserted === true;
  // New (or upgraded) data: the next list or reply must not use a stale analysis.
  if (insertRes.rowCount === 1) forgetAnalysis();
  return added;
}
