# Status

Last updated: 2026-12-03. Addon version **0.10.12**. `main` holds 0.10.8; the branch
`claude/great-babbage-az3gvq` holds the code-review fixes (0.10.9) and the pop-up
fixes (0.10.10) below, with every test passing.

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

On 12-02 the Lua tests could not be run (no package access). On 12-03 they were:
all of 0.10.9 passes, and the zip is now built by `pnpm addon:zip` itself.

## "The pop-up is not showing", 2026-12-03 (addon 0.10.10)

A player reported a pop-up not showing (which one was not said). Both the death window
and `/kos open` were run on a new strict fake client (`addon/test/strict.test.mjs`): a
fresh install, every tab, every button. **No Lua error was found in either.** What was
found, and fixed:

- [x] **The death window stayed closed without a word** when no enemy player had been
  seen in the last three minutes and the death recap named nobody. That is normal with
  enemy nameplates off, where the addon only sees who you target. It now looks at the
  recap a second time (it can arrive late), and if there is still nobody it says so in
  chat, with `/kos add Name` and, when nameplates are off, how to turn them on. Quiet
  for plain monster deaths, inside instances, and at most once in five minutes.
- [x] **A recap from an earlier death could be offered for a new one** if the game had
  not filled the new recap yet. A recap is now used once.
- [x] **Any error while building a window was invisible** (the game hides Lua errors by
  default) and left the window half-built until `/reload`. Both windows now report the
  error in chat and start clean on the next try.
- [x] **The death recap now works on its own (0.10.11).** A player in the recap was only
  offered if the game could say they were an enemy, and for someone you never targeted
  or saw a nameplate for it often cannot, so with nameplates off the recap entry was
  thrown away. Now every player in the recap is offered unless they are known to be on
  our side. Nameplates are not needed for the death window.
- [x] **`/goopkos`** is a second name for `/kos`, in case another addon owns `/kos`.
- [x] **`/kos status`** prints what the pop-ups depend on, so "nothing showed" can be
  answered with one line from the player.

Not verifiable from here: anything specific to that player's game client. Ask them for
the output of `/kos status` (or `/goopkos status`) and any red GoopKOS line in chat.

## Second code review, 2026-12-03 (addon 0.10.12)

With the tests runnable, a second pass used the code itself rather than only reading it:
fuzzing the sync handler and the slash commands (no crashes), a check for leaked globals
(none), 150 random histories through both scoring engines (they agree, in any order), a
type check of the watcher, helper and core (clean), and a layout check that works out
where every region lands. Found and fixed:

- [x] **Settings tab:** with 12 options the status text ran 42px below the window and over
  the buttons. Rows now share the space above the buttons.
- [x] **Hunt tab:** the help text on the card was cut in half and the hint under the list ran
  past the right edge. Both now wrap inside the window. Hunt tracker line shortened to fit.
- [x] **Ledger tab:** the "nothing here yet" message was cut off and sat on the note above it.
- [x] **Hit List:** the detail text had room for four lines of a possible five.
- [x] **Website:** adding someone already on the list in different capitals ("gank face")
  renamed them everywhere, including in the game through `WebData.lua`. The form now keeps
  the list's spelling, as the Discord command already did.
- [x] **Website:** removing someone left their paybacks on the leaderboard for up to 10 seconds.
- [x] New tests: the two engines on random histories (the "simulation test" from the
  roadmap), and layout checks for every tab and pop-up.

Not done: a database test for the website's API. It needs a new dev dependency
(`@electric-sql/pglite`), which was not added without the owner's say-so. The web fix above
reuses the exact query the Discord command already runs, but is not covered by a test.

## The helper program, 2026-12-03

Built here and run end to end against a stand-in site and a stand-in WoW folder:
first-run install, update of an older addon (keeps `WebData.lua`), upload, download,
background watching, site down. It works. Fixed:

- [x] **Started with the computer before the network is up, it gave up** and never synced
  until the next login. In background mode it now keeps trying every 30 seconds.
- [x] The Mac "unknown publisher" steps on the site now cover macOS 15 and later.

**It has not been launched:** there is no GitHub release, so the site's download buttons
are hidden, and the build workflow has never run. See "Blocked on the owner".

## Blocked on the owner

- [ ] **Merge the branch** `claude/great-babbage-az3gvq` into `main` and deploy, so the
  site serves the 0.10.12 zip.
- [ ] **Launch the helper program:** run the **Build the GoopKOS program** workflow by
  hand once (Actions tab) and try the Windows build on a real PC, then push the tag
  `helper-v0.1.0` to publish it. Check `GOOPKOS_HELPER_KEY` is set in Vercel
  (`/api/helper/config` answers 503 without it and the program cannot sync).
- [ ] **Run `pnpm db:apply`** on the live database if it has not been done since the
  `death_id`, `flags`, `hp`, `dead` and `reporter_account` columns were added. The site
  code reads them.
- [ ] **Restart `pnpm watch`** so it loads the new shared code.
- [ ] **Deploy to Vercel** after `db:apply`.
- [ ] **Try 0.10.12 in game**: `/kos version`, then log in with a friend online and check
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
