# Testing

## Run everything

```bash
pnpm test
```
= `node --experimental-strip-types --test addon/test/addon.test.mjs
packages/core/test/threat.test.mjs packages/core/test/golden.test.mjs
packages/core/test/incident.test.mjs`. 154 tests, no game or database needed. (The flag is needed on this Node
(22.14) to run TypeScript files directly.)

Typecheck the web app: `npx tsc --noEmit -p apps/web` (the root `pnpm
typecheck` script is broken: there is no root `tsconfig.json`). The watcher and
helper have no tsconfig; they run as TypeScript directly.

## What each suite proves

- **`addon/test/addon.test.mjs`** runs the real addon Lua (Capture, Rivalry,
  UI, Tooltip, Sync, Recent, Window) in a Lua interpreter (fengari) against a
  fake WoW API (`PRELUDE`). Two modes:
  - `boot()`: minimal fake `CreateFrame`. Logic tests: lookup, scoring, death
    ids, crew, sync wire format, roster/leaderboard.
  - `boot({ ui: true })`: `UI_STUBS` replaces frames with stand-ins where every
    method chains, and frames/text are recorded. Tests build every tab, check
    drawn text with `textOnScreen`, simulate clicks (`scripts.OnClick`), mouse
    wheel, events (`fire("PLAYER_DEAD")`), and assert on saved data. Settings
    tests were mutation-checked (removing the setting checks makes them fail).
  - **Limit:** proves logic and click behavior. It does **not** prove how the
    window looks (sizes, overlaps, fonts). Only opening it in game does.
- **`packages/core/test/threat.test.mjs`**: the engine with numbers worked out by
  hand (comments show the arithmetic): decay, pounce bands, sabotage, camp length
  and doubling and cap and reset, camp tags and merging, the board, claims,
  hated, tiers, determinism. Mutation-checked.
- **`golden.test.mjs`**: the TypeScript engine against
  `golden/engine-v1.json` (21 scenarios, including a 420-event season), and a
  check that the generated rules files are current. `addon.test.mjs` runs the
  **same file through the Lua engine**, so the two cannot drift.
- **`incident.test.mjs`**: validation (death id, flags, hp, dead) and safe
  `WebData.lua` escaping.

**Changing a rule:** edit `rules-v1.json`, `pnpm rules:gen`, change both engines if
the algorithm changed, `node --experimental-strip-types scripts/golden-update.mjs`,
READ the diff of `engine-v1.json`, and commit it all together. Add a scenario to
`golden/scenarios.mjs` for any bug found.
- **SQL** was verified with PGlite (Postgres in WASM) in a scratch folder
  (not committed): old-schema migration, re-run, ingest new/duplicate/late
  death id, `ganksWith`, Discord summary query, export query. To repeat:
  install `@electric-sql/pglite` somewhere outside the repo and replay
  `db/schema.sql` (drop the `create extension` line; PGlite has no pgcrypto and
  `gen_random_uuid()` is built in). **Consider committing this as a real test.**

## Gaps to close (production grade)

- (done) Golden vectors shared between Lua and TypeScript scoring.
- A committed SQL test (the PGlite script) so the schema/queries are guarded.
- Ledger/pledge settlement tests (see pledges.md edge cases) before building.
- A simulation test: random season of events, assert determinism and that Lua
  and TS replay agree.

## In-game checks still to do (owner, read-only unless noted)

Restart WoW first (new files). Then:
1. `/kos version` says 0.9.0. `/kos open` opens the window; try every tab.
2. Minimap skull appears; click, right-click, drag.
3. Target or mouse over a few Horde players, `/kos death`, tick some, press
   **Log N killers**, then `/kos list` shows "with ...".
4. Report anything overlapping, cut off, or ugly (send a screenshot).
5. `/run print(BNGetInfo())`: already done, works (BattleTag is 2nd value).
6. **Honor-kill event test** (not done): in a safe moment, register for
   `CHAT_MSG_COMBAT_HONORABLE_KILL`/`PARTY_KILL` on a throwaway frame and print
   what arrives after a kill. Do not register `COMBAT_LOG_EVENT_UNFILTERED`
   (forbidden; shows a "blocked action" popup).
7. **Mailbox test** (not done): open a mailbox with a mail containing gold and
   see whether `GetInboxHeaderInfo` returns sender and money.

## Installing a build into the game

Copy `addon/GoopKOS/*` into
`C:\Program Files (x86)\World of Warcraft\_forever_\Interface\AddOns\GoopKOS\`
**except `WebData.lua`** (the watcher owns it). Restart WoW. `pnpm addon:zip`
rebuilds `apps/web/public/GoopKOS.zip` and `addonVersion.ts`; bump `## Version`
in `GoopKOS.toc` first.
