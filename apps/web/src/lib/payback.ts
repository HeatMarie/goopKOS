import { scoreboard, type Scoreboard } from "@goopkos/core";
import { db } from "@/lib/db";

/** The payback feed and leaderboard, replayed from every incident. */
export async function loadScoreboard(): Promise<Scoreboard> {
  const res = await db().query<{ name: string; kind: string; reported_by: string; at: number }>(
    `select t.name, i.kind, i.reported_by, extract(epoch from i.occurred_at)::bigint::float8 as at
       from kos_incident i join kos_target t on t.id = i.target_id`,
  );
  return scoreboard(
    res.rows.map((r) => ({ name: r.name, kind: r.kind, reportedBy: r.reported_by, occurredAt: r.at })),
  );
}
