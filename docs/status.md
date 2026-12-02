# Status

Last updated: 2026-12-01. Addon version **0.10.8**. Branch `main`, last commit
`c2347ff`. **Everything below is uncommitted.**

Start here, then [questions.md](questions.md) (what is open), [roadmap.md](roadmap.md)
(what is next) and [rules-v1.md](rules-v1.md) (the rules as built).

## What exists now (all uncommitted)

1. **README** matches the app.
2. **Multi-select "Who killed you?" window** with **Camped me** / **Quest / escort**
   tag buttons; `/kos death` opens it for testing.
3. **Death id** end to end (groups killers of one death; lasts while you are dead
   and 10 minutes after resurrecting).
4. **In-game window** (`UI.lua`, `Window.lua`): Hit List, Bounties, Leaderboard,
   Settings; minimap skull; key binding; `/kos open|bounties|leaderboard|settings`.
5. **Slice 1: Threat, Hated, Most Wanted** (see roadmap.md). Rules table +
   generator; scoring engine in TypeScript and Lua held together by golden vectors;
   new incident fields `flags`, `hp`, `dead` end to end; health-at-first-engage
   capture (pounced); camp and sabotage tags; Hit List/Bounties/Leaderboard on the
   new data; site and Discord on the same engine.
6. **Gold pledges, addon side** (v0.9.0): Ledger.lua, pledge bar on the Bounties tab,
   Ledger tab, `/kos pledge`, sync. See pledges.md. Site/DB/Discord not built.
7. **Look and feel (0.9.1):** no gold colour. Pink is the bounty accent (banners,
   stripes, titles); every payout number, points or gold, is green. **Pop-up banners**
   (`Alerts.lua`) with sound: Most Wanted enemy near you, bounty claimed, gold pledged
   to you / owed, a friend's pledge. Settings: banners on/off, sound on/off, Test banner.
   Custom pledge amounts accept `20s`, `1g`, `3g 50s`, `20 silver`, `1 gold`; Enter posts.
8. **Players by BattleTag (0.9.2, first part of slice 2):** every new incident carries
   the reporter's BattleTag (`account`); it syncs, saves, and goes through the watcher,
   API, `reporter_account` column and WebData.lua. The Leaderboard tab has a
   **Characters / Players** switch; Players adds up the characters of one BattleTag.
   Needs `pnpm db:apply` for the new column. Not done yet: custom display names,
   alias merging of old character-only history, self-collision rules for pledges.
9. **Competition layer (0.9.3):** `Season.lua`. Monthly seasons (UTC calendar month,
   Season 1 = December 2026), season standings, a rank ladder (Recruit 0, Scrapper 10,
   Hunter 30, Bounty Hunter 75, Nemesis 150, Legend 300 season points; placeholder numbers
   to tune after a season), a season banner with countdown and progress bar on the
   Leaderboard tab, rank column, rank shown in the header strip, a rank-up banner.
   Leaderboard scope: This season (default) / All time. Player identity announcements
   (`ID` message, `GoopKOSDB.accounts`) so a player's older kills group under their
   BattleTag once their addon is on 0.9.2+. Palette simplified: pink = bounties and
   buttons, green = money/points, white = neutral numbers, heat ramp = threat,
   cyan ramp = hated, rank ramp grey to pink.
   Not built: season winner history / "Hunter of the month", season rewards, a Season tab.
10. **The Hunt (0.9.5):** `Hunt.lua`. A hunt is a commitment, not a map. `/kos hunt` (your
   target) or `/kos hunt Name` or the **Hunt** button on the Hit List: "I'm on it". One
   hunt per person, lasts 2 hours, shared with friends (`HUNT` message), ends when you
   give up (`/kos hunt stop`), when the target dies to us (anyone's kill), or expires.
   While it runs everyone's addon watches for the target; a sighting is shared (`SEEN`),
   only counts while fresh (2 min), and gives the hunter a "YOUR TARGET" banner. A small
   draggable tracker shows only active hunts (yours first), with live "SPOTTED ... NE, near"
   or "no sign of them". Nothing old is shown. A **Hunt tab** in `/kos open` (`/kos open` window, between Bounties and Ledger) has the card for your hunt, the crew's hunts, a target list and Give up / Hunt selected buttons. `/kos hunt hide|show` and a Settings box
   control the tracker. **Hunt bonus (0.9.6):** finishing the hunted target pays +3 on top (`flags` bit 4, `claim.huntBonus`; both engines, golden vector added). Not built: claims that block others,
   hunt history. Untested in the real client: tracker layout, `C_Map` on Forever.
11. **Profiles, sort/filter, the pot (0.9.7):** `Profile.lua`. A page for everyone: double-click
   a row (Hit List, Bounties, Hunt tab, Leaderboard) or `/kos profile Name`. Enemy page: worth
   (bounty + hunt bonus + gold), board place and movement since yesterday, record, threat,
   hated, kills this week/month, camps, who they hurt, who got them, runs with, why they
   matter. Player page: season and all-time points, hunts finished, best payback, favorite
   target, times killed, nemesis, characters. Hit List: filter chips (All, Wanted, Hunted,
   Hated, This week, remembered), sortable headers (click, flip, reset), a status tag per row
   (HUNT, streak xN, CAMP, EVEN, COOL), Profile button. Bounties: each head shows the pot
   (bounty + hunt bonus), "NEW / up 2 / down 1", and why they are on the board.
   Statuses and "why" are computed from the incidents, nothing new is stored or synced.
12. **People (0.9.8):** the Leaderboard has a third view, **Crew**: everyone who ever logged
   anything (not only scorers) with kills, K/D, deaths. A gank by several is one death.
   Player pages now show kills and deaths (all time, this week, this month), K/D, kill streak
   (now and best), hunts finished, best payback, favorite target, killed most by, characters.
13. **"Season" is now "month" everywhere players see it (0.9.9):** "This month", "DECEMBER 2026", "pts this month". The code and saved data still say season. The profile has THIS MONTH (calendar) and LAST 30 DAYS (rolling).
15. **Pledges add up (0.10.0):** pledging again on someone you already have gold on ADDS to your pledge (sum, longer time wins, until-killed beats a timer); the Bounties bar says "You already have X. ADDED to it: X + Y = Z" only when you do. Coins are coloured (gold, silver, copper) in the window. The pledge area has no box.
16. **KOS nearby (0.10.1):** anyone on the list (not just Most Wanted) raises a cyan "KOS NEARBY" banner with a lighter map-ping sound when they show up on a nameplate, target or mouseover; Most Wanted keeps the pink banner and the raid-warning sound. Settings: "Banner when anyone on the KOS list is nearby" (off = Most Wanted only). Two minutes between repeats per person; quiet in instances.
17. **"Close by" needs enemy nameplates (0.10.2):** the game only hands addons a unit when it is targeted, hovered or has a nameplate; with enemy nameplates off (the V key) only targeting works. `/kos nearby` explains why a banner did or did not fire; `/kos nearby on|off` sets the game's enemy-nameplate setting; a one-time chat tip says so at login.
18. **Nameplate badge (0.10.4):** the [KOS] tag sits above the name (40px up; first it was on the name, then below the bar, which was hard to see). `/kos badge up|down|left|right|above|below|reset` moves it. A plate with someone on the list appearing plays a short sound (30 s per person, not on top of a banner). Open idea: tell the crew when anyone on the list is seen, so people without nameplates in range still hear about it.
19. **Farther nameplates (0.10.5):** `/kos nearby far` draws nameplates out to 60 yards (`nameplateMaxDistance`, remembers the old value; `near` puts it back); Settings has a box that reads the game value. The game may cap it lower; the addon reports what it accepted.
14. **Docs** (this folder).
11. **Tests: 174 pass** (`pnpm test`): addon logic and UI against stubs, engine
   unit tests with hand-worked numbers, golden vectors for both engines, rules
   freshness, validation. SQL verified on a real Postgres engine (PGlite) in a
   scratch folder (not in the repo yet).

Uncommitted files: README.md, db/schema.sql, package.json, docs/ (new),
addon/GoopKOS/{Bindings.xml, Capture.lua, GoopKOS.toc, Recent.lua, Rivalry.lua,
Sync.lua, Tooltip.lua, Nameplates.lua?, UI.lua, Window.lua, Engine.lua,
RulesData.lua (new files marked in git status)}, addon/test/addon.test.mjs,
apps/watcher/src/discord.ts, apps/web/{public/GoopKOS.zip, src/...}, packages/core/
{rules/, src/{types,luaWrite,threat,rulesData,index}.ts, test/*}, scripts/
{db-apply, gen-rules, golden-update}.mjs. **Deleted:** packages/core/src/rivalry.ts and
its test (replaced by threat.ts and tests).

## Blocked on the owner (do these)

- [ ] **Run `pnpm db:apply`** on the Neon database. It adds `death_id`, `flags`,
  `hp`, `dead` (nullable or defaulted, safe to re-run). It was blocked for me by the
  permission classifier. **The new site code reads these columns**, so until it runs
  the local site errors (the deployed site is unaffected because it has old code).
- [ ] **Restart `pnpm watch`**, so it loads the new core (validation, WebData writer).
- [ ] **Deploy to Vercel** *after* `db:apply`, so the site/API/Discord use the new
  engine and accept the new fields.
- [ ] **Commit/push** when happy.
- [ ] **Try it in game** (restart WoW; files already copied; `/kos version` = 0.10.8).
  What to look at: `/kos open`, the Hit List columns, `/kos death` with the tag
  buttons, and the numbers. The UI is only tested against stub frames.
- [ ] **Answer the follow-ups** in questions.md (N1 to N7) when convenient.

## Things that changed behavior (watch for these)

- The old formula `1 + theirs - ours` is gone. Bounties exist only for the top 5 by
  Threat; everyone else pays a flat 5. Existing history re-scores under the new
  rules (the engine replays incidents), so the board will look different today.
- The addon keeps **90 days** (was 30); login announce sends the last 30 days.
- `[KOS +N]` on nameplates now means Most Wanted only.
- A second kill on the same person within 30 minutes counts as a camp (that is the
  owner's rule: "if you kill me more than once it's a camp").

## Known facts from the owner's machine

- `BNGetInfo()` works on Forever (BattleTag is the 2nd return). Accounts are
  possible (slice 2).
- WoW folder `C:\Program Files (x86)\World of Warcraft\_forever_\`; account folder
  `82125296#1`.
- Web `.env` points at the **live** Neon database; watcher `.env` points at the
  deployed site and holds a Discord bot token. **Local `pnpm dev` hits live data.**

## Environment quirks

See dev-notes.md. `node_modules` has hand-made junctions (`@goopkos/core` in
watcher/helper/web; `tmp`, `sprintf-js`, `readline-sync` at the root) because pnpm
copies instead of linking here. The dev web server and watcher started earlier in
this session are running old code: restart them.

## Next

1. Owner: run `db:apply`, restart watcher, play with it, report layout problems.
2. Slice 2 (players by account) is the next build; see roadmap.md.
3. Answer N1 to N7 so slices 3 to 6 can be built without guessing.
