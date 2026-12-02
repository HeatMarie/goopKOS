# Roadmap

Slices are ordered so each one is useful on its own and testable. Production
grade for each slice means: rules in one place, both engines (Lua and TypeScript)
agree via golden vectors, mutation-checked tests, docs updated, a migration that
is safe to re-run, and nothing the owner must do hidden.

## Slice 1: Threat, Hated, Most Wanted (DONE, uncommitted, addon 0.8.0)

- Rules table `rules-v1.json` + generator (`pnpm rules:gen`) -> TS and Lua copies.
- Scoring engine in TypeScript (`threat.ts`) and Lua (`Engine.lua`), pure
  functions of the incident list and a time. Golden vectors (21 scenarios incl. a
  420-event season) reproduced by both.
- Incident fields `flags`, `hp`, `dead` end to end (addon, sync with drop order
  for long messages, saved data, watcher/helper, API, DB columns, `WebData.lua`).
  Later copies upgrade a held one (first hp/death id win, flags only gain bits,
  time dead only grows) in the addon and the SQL upsert.
- Capture: our health % when an enemy first targets us (pounced); **Camped me**
  and **Quest / escort** buttons in the death window; time dead filled in when
  you really resurrect (ghost release ignored); death id lasts while dead.
- UI: Hit List columns Threat/Hated/Bounty + detail (board place, camps, crew);
  Bounties tab = the Most Wanted board; Leaderboard shows Most Hated; nameplate
  `[KOS +N]` only for the board; chat messages and tooltip report threat.
- Site and Discord on the same engine (list, cards, camps, payback text,
  `/kos check`, `/kos add` replies). Retention 90 days in the addon and export,
  login announce last 30 days.
- Tests: 115 (`pnpm test`); SQL verified on a real Postgres engine (PGlite).

## Slice 2: Players, not just characters (BattleTag stamping and the Players leaderboard view DONE in 0.9.2)

- Stamp each incident with the reporter's account (`BNGetInfo()` works on
  Forever). Fallback display name = BattleTag; each person can pick a name in
  Settings ("William Nye the Hunter guy").
- Leaderboard by player with their characters and the points each character
  earned; a **Players** tab and a **Characters** tab.
- Alias list to merge old character-only history ("sure?").
- Self-collision rules need this (own alt cannot collect own pledge).

## Slice 3: The ledger and posted bounties

Own data stream, not incidents (see pledges.md). Adds:
- **Post a bounty** on anyone, free, with optional extra in points or gold.
- **"I'm on it"** claims (soft lock, expires).
- **Spendable points**: points balance = earned - spent; spend to post or boost a
  bounty ("gotta gamble a little"; points can be given to others).
- Posted bounties feed the board alongside the automatic top 5.
- Explicit **hate marks** ("he ruined my bad day") feeding Hated.
- Standing vs timed (1h, 6h, 24h, until killed) for posted bounties.

## Slice 4: Gold pledges (addon side DONE, uncommitted, addon 0.9.0)

Built: ledger module, sync, Bounties-tab pledge bar, Ledger tab, `/kos pledge`. Still
to do: site/Discord/DB, TS twin of settlement + golden vectors, one-click pledge in
the death window, claims ("I'm on it" lock), mailbox auto-detect. Original plan:

pledges.md: pool per target, killer's own pledge void, one claim per pledge but the
amount can be raised, standing pledges expire after 30 days unless the pledger
opts out, public paid/unpaid record, mail then the killer marks paid, My Ledger
tab, presets in the death window and Bounties tab (no typing).

## Slice 5: Disputes and voting

Anyone can say a kill was not real; everyone votes. If proof (evidence the addon
gathers itself) shows it was real: half the points of those who denied it go to
the killer. If someone is caught lying: half their points go into the pot on the
person who actually kills *them*. Anyone can void. Trust-based otherwise.

## Slice 6: Seasons, ranks, achievements (seasons, ranks, rank-up banner DONE in 0.9.3; achievements and winner history not yet)

Monthly seasons (points reset, lifetime stays), ranks by kills (the ranks "we give
people for the amount of kills they do"), achievements (Clean Sweep, Revenge
Served Cold, Nemesis Down, ...), a season recap and winner (bragging rights).

## Slice 7: Alerts, Discord digest, probes (banners for Most Wanted nearby and claims DONE in 0.9.1)

- Proximity banner/sound when a Most Wanted target appears; kill-streak toasts.
- Weekly Discord digest by the watcher; `/kos bounties`, `/kos leaderboard`.
- `/kos probe`: read-only in-game checks (honor-kill events, recap timestamps,
  ghost visibility, mailbox) so unknowns become facts.
- Honor-kill events as auto-verification if they work.
- Ignore all instances (today only battlegrounds and arenas are skipped).

## Standing engineering tasks
- Commit the PGlite SQL check as a real test (needs a devDependency).
- A simulation test: random seasons, assert Lua and TS agree and determinism.
- Camp tags for deaths logged without the window (e.g. from the Hit List detail).
- A "trend" arrow (threat now vs yesterday): the engine supports `asOf`.
