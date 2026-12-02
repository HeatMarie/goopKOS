# Status

Last updated: 2026-12-02. Addon version **0.10.9**. Branch `main`. Everything up to
0.10.8 is committed and pushed; 0.10.9 is the code-review fixes (see below).

Start here, then [roadmap.md](roadmap.md) (what is done and what is left, in the
order to build it), [questions.md](questions.md) (what is still open) and
[rules-v1.md](rules-v1.md) (the rules as built).

## Done

- [x] **Capture and sync**: `/kos` logging, the recent-enemies window, the multi-select
  "Who killed you?" window with **Camped me** / **Quest / escort** tags, death ids, peer
  sync over the private channel, `WebData.lua` (site to game).
- [x] **Scoring (slice 1)**: Threat, Hated, Most Wanted board, bounties, claims. One
  rules file, two engines (Lua and TypeScript) held together by golden test vectors.
- [x] **In-game window** (`/kos open`): Hit List, Bounties, Hunt, Ledger, Leaderboard,
  Settings; minimap skull; key bindings; profiles for enemies and players.
- [x] **Players by BattleTag (first part of slice 2)**: incidents carry the reporter's
  BattleTag; the Leaderboard has Characters / Players / Crew views.
- [x] **Gold pledges, addon side (slice 4)**: pools, settlement, the Ledger tab, `/kos pledge`.
- [x] **Seasons and ranks (part of slice 6)**: monthly points, six ranks, countdown,
  rank-up banner.
- [x] **Alerts (part of slice 7)**: banners and sounds for Most Wanted nearby, anyone on
  the list nearby, bounty claimed, gold pledged, rank-ups; a short sound when a tagged
  nameplate appears.
- [x] **The Hunt**: commit to a target, the crew sees it, live sightings, +3 hunt bonus.
- [x] **Website and Discord** on the same engine: list, Most Wanted cards, camps, payback
  board, `/kos add`, `/kos check`, the Activity, the KOS channel reader.
- [x] **Helper program**: installs and updates the addon and syncs both ways; builds for
  Windows and Mac from GitHub Actions.
- [x] **Docs**: README is now user documentation; developer setup is in
  [setup.md](setup.md).

## Code review, 2026-12-02 (addon 0.10.9)

Fixed:

- [x] **Sync stopped at login.** `Sync.lua` called `KOS:AnnounceIdentityRetry()`, which did
  not exist, so the login timer errored before `AnnounceFull()` ran: friends' lists were
  not announced at login. Added the function (it retries until the BattleTag is ready).
- [x] **Peer entries are checked.** The sync channel password ships in the public zip, so
  entries from the channel are now dropped when the kind or time is impossible, and an
  out-of-range flags, health, time dead or level is cleared (the same limits the site applies).
- [x] **Uploads over 2000 incidents** were refused by the API for good; the client now
  sends them in batches.
- [x] The SavedVariables parser can no longer have its prototype replaced by a `__proto__` key.
- [x] The analysis cache is dropped after the database commit, not before (a request in
  between could re-cache the old data).
- [x] `pnpm --filter @goopkos/watcher find` printed nothing on Windows.
- [x] The website no longer shows raw database errors, and its install text no longer
  quotes the retired `1 + theirs - ours` bounty formula.
- [x] `pnpm typecheck` now works; `.env.example` lists every setting; `.gitattributes`
  keeps line endings (and so the zip) the same on every machine.
- [x] New tests: static checks on the addon (every called function exists, the TOC lists
  every file, the zip and version are current), the parser, the API client, and the new
  sync behavior.

The review environment had no package access, so the Lua tests (which need `fengari`)
were **not run** here; the parser, client, scoring and static tests were. The zip was
rebuilt with a small stand-in for `pnpm addon:zip` (same files and contents). Run
`pnpm test` and `pnpm addon:zip` yourself before shipping 0.10.9.

## Blocked on the owner

- [ ] **Run `pnpm test`** and `pnpm addon:zip` (see above), then commit.
- [ ] **Run `pnpm db:apply`** on the live database if it has not been done since the
  `death_id`, `flags`, `hp`, `dead` and `reporter_account` columns were added. The site
  code reads them.
- [ ] **Restart `pnpm watch`** so it loads the new shared code.
- [ ] **Deploy to Vercel** after `db:apply`.
- [ ] **Try 0.10.9 in game**: `/kos version`, then log in with a friend online and check
  `/kos status` says the sharing channel is connected and that you see "sharing N KOS
  entries" a few seconds after login. Report layout problems with a screenshot: the window is only
  tested against stand-in frames.
- [ ] **Answer the follow-up questions** (N1 to N7) in [questions.md](questions.md).

## Known gaps

- The in-game window, the Hunt tracker and the nameplate tag have never been checked
  by a test against the real client, only against stand-in frames. Where the `[KOS]`
  tag lands under a nameplate addon is a guess (`/kos badge` moves it).
- Honor-kill events, the death recap timestamps, ghost visibility and the mailbox have
  not been tried in game (questions F1 to F4).
- The Hit List redraw recomputes each row's profile (see the roadmap).
- Anyone with the link can add and **remove** entries on the website, by choice. A
  removal does not stick if a friend's addon still holds the entries.

## Behavior to know about

- The old formula `1 + theirs - ours` is gone. Bounties exist only for the top 5 by
  Threat; everyone else pays a flat 5. Existing history re-scores under the new rules,
  because the engine replays the incidents.
- The addon keeps **90 days** and announces the last 30 at login.
- `[KOS +N]` on nameplates means Most Wanted only.
- A second kill on the same person within 30 minutes counts as a camp.
- "Season" is called "month" wherever players see it; the code and saved data still say season.

## Known facts from the owner's machine

- `BNGetInfo()` works on Forever (BattleTag is the second return).
- WoW folder `C:\Program Files (x86)\World of Warcraft\_forever_\`.
- `apps/web/.env` points at the **live** Neon database and `apps/watcher/.env` at the
  deployed site with a Discord bot token. A local `pnpm dev` hits live data.

See [dev-notes.md](dev-notes.md) for the environment quirks.
