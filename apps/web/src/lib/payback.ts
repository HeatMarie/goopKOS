import type { Analysis } from "@goopkos/core";
import { loadAnalysis } from "@/lib/engine";

/** What the Payback section shows: the leaderboard, the latest kills, the crew record. */
export type Scoreboard = Pick<Analysis, "avengers" | "feed" | "ours" | "theirs">;

/** The payback feed and leaderboard, replayed from every incident by the scoring engine. */
export async function loadScoreboard(): Promise<Scoreboard> {
  const a = await loadAnalysis();
  return { avengers: a.avengers, feed: a.feed, ours: a.ours, theirs: a.theirs };
}
