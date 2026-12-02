import { db } from "@/lib/db";
import { key, type Target } from "@goopkos/core";
import { loadAnalysis } from "@/lib/engine";

interface Row {
  id: string;
  name: string;
  name_key: string;
  class: string | null;
  level: number | null;
  status: string;
  first_seen_at: Date;
  last_seen_at: Date;
  kills: number;
  revenge: number;
  theirs: number;
  last_avenged_by: string | null;
  last_avenged_at: Date | null;
  incident_count: number;
  last_zone: string | null;
  last_note: string | null;
  last_reported_by: string | null;
  last_incident_at: Date | null;
}

/** target id -> the others logged in the same deaths, most shared deaths first. */
async function gangs(): Promise<Map<string, string[]>> {
  const res = await db().query<{ target_id: string; name: string }>(
    `select a.target_id, o.name
       from kos_incident a
       join kos_incident b on b.death_id = a.death_id and b.target_id <> a.target_id
       join kos_target o on o.id = b.target_id
      where a.death_id is not null and a.kind <> 'revenge' and b.kind <> 'revenge'
      group by a.target_id, o.id
      order by a.target_id, count(distinct a.death_id) desc, o.name`,
  );
  const out = new Map<string, string[]>();
  for (const r of res.rows) {
    const list = out.get(r.target_id) ?? [];
    if (list.length < 4) list.push(r.name);
    out.set(r.target_id, list);
  }
  return out;
}

export async function listTargets(): Promise<Target[]> {
  const [gang, analysis] = await Promise.all([gangs(), loadAnalysis()]);
  const res = await db().query<Row>(
    `select
       t.id, t.name, t.name_key, t.class, t.level, t.status,
       t.first_seen_at, t.last_seen_at,
       count(i.id) filter (where i.kind = 'killed_me')::int as kills,
       count(i.id) filter (where i.kind = 'revenge')::int   as revenge,
       count(i.id) filter (where i.kind <> 'revenge')::int  as theirs,
       (array_agg(i.reported_by order by i.occurred_at desc)
          filter (where i.kind = 'revenge'))[1]             as last_avenged_by,
       max(i.occurred_at) filter (where i.kind = 'revenge') as last_avenged_at,
       count(i.id)::int                                     as incident_count,
       (array_agg(i.zone        order by i.occurred_at desc)
          filter (where i.zone is not null))[1]             as last_zone,
       (array_agg(i.note        order by i.occurred_at desc)
          filter (where i.note is not null and i.kind <> 'revenge'))[1] as last_note,
       (array_agg(i.reported_by order by i.occurred_at desc)
          filter (where i.kind <> 'revenge'))[1]            as last_reported_by,
       max(i.occurred_at)                                   as last_incident_at
     from kos_target t
     left join kos_incident i on i.target_id = t.id
     group by t.id
     -- Someone we only ever got revenge on was never a threat: not listed.
     having count(i.id) = 0 or count(i.id) filter (where i.kind <> 'revenge') > 0`,
  );

  const quiet = { threat: 0, hated: 0, threatTier: null, hatedTier: null, onBoard: false, boardRank: null, bounty: 5, camps: { count: 0, longestSeconds: 0, lastAt: 0 } };
  const targets = res.rows.map((r): Target => {
    const e = analysis.byKey[key(r.name)];
    return {
      id: r.id,
      name: r.name,
      nameKey: r.name_key,
      class: r.class,
      level: r.level,
      status: r.status === "retired" ? "retired" : "active",
      firstSeenAt: r.first_seen_at.toISOString(),
      lastSeenAt: r.last_seen_at.toISOString(),
      kills: r.kills,
      revenge: r.revenge,
      theirs: r.theirs,
      ...(e
        ? {
            threat: e.threat, hated: e.hated, threatTier: e.threatTier, hatedTier: e.hatedTier,
            onBoard: e.onBoard, boardRank: e.boardRank, bounty: e.bounty, camps: e.camps,
          }
        : quiet),
      lastAvengedBy: r.last_avenged_by,
      lastAvengedAt: r.last_avenged_at ? r.last_avenged_at.toISOString() : null,
      incidentCount: r.incident_count,
      lastZone: r.last_zone,
      lastNote: r.last_note,
      lastReportedBy: r.last_reported_by,
      lastIncidentAt: r.last_incident_at ? r.last_incident_at.toISOString() : null,
      ganksWith: gang.get(r.id) ?? [],
    };
  });

  // The same order as the game: Most Wanted first, then by Threat, then name.
  return targets.sort(
    (a, b) =>
      (a.boardRank ?? 1e9) - (b.boardRank ?? 1e9) || b.threat - a.threat || a.name.localeCompare(b.name),
  );
}
