# Roadmap

What is done, and what is left in the order to build it. Each slice is useful on its
own and testable. "Production grade" for a slice means: rules in one place, both
engines (Lua and TypeScript) agree through golden vectors, mutation-checked tests,
docs updated, a migration that is safe to re-run, and nothing the owner must do hidden.

Legend: **[x]** done, **[~]** partly done, **[ ]** not started. Each open item is
written so it can be filed as a GitHub issue as it stands.

## Slice 1: Threat, Hated, Most Wanted: DONE (addon 0.8.0)

- [x] Rules table `rules-v1.json` + generator (`pnpm rules:gen`) -> TS and Lua copies.
- [x] Scoring engine in TypeScript (`threat.ts`) and Lua (`Engine.lua`); golden vectors
  reproduced by both.
- [x] Incident fields `flags`, `hp`, `dead` end to end (addon, sync, saved data,
  watcher/helper, API, DB, `WebData.lua`), with upgrade rules for later copies.
- [x] Capture: health at first engage (pounced), **Camped me** and **Quest / escort**
  buttons, time dead filled in on resurrection, death id lasts while dead.
- [x] UI: Hit List columns, Bounties tab = the board, nameplate `[KOS +N]` for the board only.
- [x] Site and Discord on the same engine; retention 90 days in the addon and export.

## Slice 2: Players, not just characters: PARTLY DONE

- [x] Stamp each incident with the reporter's BattleTag; announce identity at login.
- [x] Leaderboard **Characters / Players / Crew** views with per-character points.
- [ ] **Custom display name.** Each person picks a name in Settings; the fallback is the
  BattleTag. Decide uniqueness and whether it can change (question N7).
- [ ] **Alias list** to merge old character-only history into players ("sure?", owner).
- [ ] **Self-collision for pledges:** an alt must not collect a pledge its own account
  made (uses the account, not the character; today an alt can).
- [ ] **Show players on the website** (the leaderboard there is per character).

## Slice 3: Posted bounties, spendable points: NOT STARTED

Own data stream, not incidents (see [pledges.md](pledges.md)).

- [ ] **Post a bounty** on anyone, free, with optional extra in points or gold; standing or
  timed (1h, 6h, 24h, until killed). Posted bounties feed the board beside the top 5.
- [ ] **Spendable points:** balance = earned - spent; spend to post or boost a bounty; points
  can be given (questions N2).
- [ ] **Hate marks:** a one-tap "I hate this one" feeding Hated (question N3).
- [ ] **Our own camping bonus:** a bonus for killing a known camper (question N1).

## Slice 4: Gold pledges: ADDON SIDE DONE (addon 0.9.0)

- [x] Ledger module, sync (`PLEDGE`, `PLEDGE_X`, `PAY`), Bounties-tab pledge bar, Ledger
  tab, `/kos pledge`, pledges add up, toasts.
- [ ] **Site, database and Discord for pledges:** `kos_pledge` / `kos_payment` tables,
  `/api/ledger`, pools and owed lists on the site, Discord `/kos pledge`.
- [ ] **TypeScript twin of the settlement** (`L.Settle`) with golden vectors, needed before
  the site can show who owes whom.
- [ ] **One-click pledge in the "Who killed you?" window** (presets, remembers the last choice).
- [ ] **Pledge limits the owner asked for:** a standing pledge expires after 30 days unless
  the pledger chooses no expiry (today it ends at 90 days, with the incidents), and at most 5
  open pledges per person (today there is no cap, only one active pledge per enemy).
- [ ] **"I'm on it" lock on withdrawals** (withdraw is refused for an hour after a claim).
- [ ] **Mailbox auto-detect:** suggest "mark paid" when the mail with gold arrives (needs an
  in-game test, question F4).

## Slice 5: Disputes and voting: NOT STARTED

- [ ] "He didn't kill" starts a vote; everyone votes; a tie counts as real (question N4).
- [ ] With proof (evidence the addon gathers itself), half the doubters' points go to the killer.
- [ ] A proven liar loses half their points into the pot on whoever kills *them*.
- [ ] Anyone can void a kill; the void syncs like any entry (tombstones kept about 90 days).

## Slice 6: Seasons, ranks, achievements: PARTLY DONE

- [x] Monthly seasons (UTC calendar month; Season 1 = December 2026), season standings,
  six ranks, countdown, rank-up banner.
- [ ] **Tune the rank thresholds** after a month of play (10, 30, 75, 150, 300 are guesses;
  question N5 asks for names and numbers).
- [ ] **Season recap and winner history** ("Hunter of the month"), bragging rights only.
- [ ] **Achievements** (Clean Sweep, Revenge Served Cold, Nemesis Down, Ten-Streak ...).
- [ ] **Season tab** in the window.

## Slice 7: Alerts, Discord digest, probes: PARTLY DONE

- [x] Banners and sounds for Most Wanted nearby, anyone on the list nearby, bounty
  claimed, gold, rank-ups. `/kos nearby` explains why a banner did or did not fire.
- [x] The Hunt (commitment, shared sightings, tracker).
- [ ] **`/kos probe`:** read-only in-game checks (honor-kill events, recap timestamps, ghost
  visibility, mailbox) so the unknowns in questions F1 to F4 become facts.
- [ ] **Honor-kill events as auto-verification**, if F1 shows they fire.
- [ ] **Ignore every instance** (today only battlegrounds and arenas stop tracking; banners
  already stay quiet in all instances).
- [ ] **Weekly Discord digest** from the watcher, plus `/kos bounties` and `/kos leaderboard`
  in Discord.
- [ ] **Tell the crew when anyone on the list is seen**, for people with no nameplates in range.
- [ ] **Parse a `GoopKOS.lua` dropped in the Discord channel**, and a Discord "added" notification.

## Engineering backlog

Quality work that is not a feature. Most are small.

- [ ] **Run the addon tests in CI.** There is a workflow for the helper build but none for
  `pnpm test`, `pnpm typecheck` and `pnpm rules:check` on push and pull request.
- [ ] **Commit the SQL check as a real test.** The PGlite script that verified the schema,
  upsert, `ganksWith` and export queries lives outside the repo.
- [x] **A simulation test:** 150 random histories through both engines, and the same
  incidents in any order (`addon/test/addon.test.mjs`).
- [ ] **Hit List redraw cost.** Each visible row builds a full enemy profile (scans every
  incident, rebuilds the crew index) on every redraw and scroll. Compute only the status
  badge, or cache profiles by data version.
- [ ] **Case-insensitive commands.** `/kos List` is not recognized and logs your target with
  the note "List". Match the command word in lower case.
- [ ] **Unit-test the SQL-facing code in `apps/web`** (ingest upsert, `listTargets`, the
  Discord command handlers); there are none today.
- [ ] **Remove the "Retired" filter on the website** or add a way to retire a target;
  nothing sets `status = 'retired'`.
- [ ] **Verify the database connection's certificate** (`rejectUnauthorized: false` in
  `apps/web/src/lib/db.ts`). Check it against Neon, then turn verification on.
- [ ] **Open endpoints need limits.** `/api/manual` and `DELETE /api/targets/[id]` are open
  to anyone with the link, by choice, but have no rate limit, and a delete cannot be undone
  (and is undone anyway when a friend's addon re-uploads). Add a rate limit, and soft-delete
  with an audit row, or require the helper key.
- [ ] **Persistent `watcher-state.json`:** it sits inside the package folder; move it next to
  the config as the helper does.
- [ ] **Unify the watcher and the helper.** They share about 150 lines of upload and download
  logic (`apps/watcher/src/index.ts`, `apps/helper/src/sync.ts`), and the watcher has its own
  drive-search code beside the helper's `locate.ts`.
- [ ] **Window code split.** `Window.lua` is 1,500+ lines; one file per tab would make it easier to read.
- [ ] **Rules version in the `VER` message**, so the window can warn when a friend is on old rules.
- [ ] **Camp tags for deaths logged without the window** (for example from the Hit List detail).
- [ ] **A trend arrow** (Threat now vs yesterday): the engine supports `asOf`.
- [ ] **Helper: no console window in background mode.** On Windows the program is a console
  app, so "in the background" still means a window that opens at every login and must stay
  open. Start it hidden or minimized, or add a tray icon.
- [ ] **Helper: one copy at a time.** Autostart plus a double-click runs two copies; harmless
  (uploads are idempotent) but they both write the state file.
- [ ] **Helper: a first release.** No release exists yet, so the site's download buttons are hidden.
- [ ] **Sign the helper program** so Windows and macOS stop warning about an unknown publisher.
