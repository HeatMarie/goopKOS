# Testing

## Run everything

```bash
pnpm test
```
runs every suite below with `node --experimental-strip-types --test`. No game or
database needed. (The flag lets Node run TypeScript files directly.) The addon suite
needs the dev dependencies (`pnpm install`): it runs the Lua in `fengari`.

Typecheck the web app with `pnpm typecheck`. The watcher and helper have no tsconfig;
they run as TypeScript directly.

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
- **`addon/test/strict.test.mjs`** runs the same Lua on a **strict** fake client, the way
  a new player meets it: frames only have the methods their real type has and check
  their arguments, errors in event handlers, timers and clicks are collected instead of
  swallowed (`fire` in the suite above uses `pcall`), saved data starts as nil, files
  load in TOC order, timers run on demand. It logs in, opens every tab, enters, clicks
  and double-clicks every button, scrolls and types, with an empty list and a full one;
  runs the death window (enemies seen, nobody seen, late recap, monsters only, a used
  recap), banners, nameplate tags, the tooltip, the Revenge? box and the slash commands;
  checks that a window that fails to build says so in chat; and works out where every
  region lands (it records `SetPoint` and `SetSize`) to catch anything that falls outside
  its window. That last part measures positions, not looks: fonts and colours still need
  a screenshot from the game. The fake API both suites
  share is in `addon/test/stubs.mjs`.
- **`addon/test/lint.test.mjs`**: static checks, no Lua interpreter needed. Every
  `KOS:Method()` / `KOS.Func()` / `KOS.Module.Func()` that is called is defined somewhere (a call
  to a missing function only fails when its timer or event finally fires, which the
  behavior tests never reach), the TOC lists every `.lua` file, the version in the TOC
  is the one in `addonVersion.ts`, and `GoopKOS.zip` holds the current addon files.
- **`packages/core/test/lua.test.mjs`**: the SavedVariables parser: the shapes WoW writes,
  escapes, comments, `__proto__`, hostile and truncated input.
- **`packages/core/test/client.test.mjs`**: the API client splits a long upload into
  batches under the server's limit and adds the answers up.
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
- **`account.test.mjs`**: BattleTag validation.

### Changing a rule

Edit `rules-v1.json`, `pnpm rules:gen`, change both engines if
the algorithm changed, `node --experimental-strip-types scripts/golden-update.mjs`,
READ the diff of `engine-v1.json`, and commit it all together. Add a scenario to
`golden/scenarios.mjs` for any bug found.

### SQL

Not covered by `pnpm test`. It was verified with PGlite (Postgres in WASM) in a
scratch folder (not committed): old-schema migration, re-run, ingest
new/duplicate/late death id, `ganksWith`, Discord summary query, export query. To
repeat: install `@electric-sql/pglite` somewhere outside the repo and replay
`db/schema.sql` (drop the `create extension` line; PGlite has no pgcrypto and
`gen_random_uuid()` is built in). Committing this as a real test is on the
[roadmap](roadmap.md).

## Gaps to close (production grade)

- [x] Golden vectors shared between Lua and TypeScript scoring.
- [x] Ledger/pledge settlement tests (in `addon.test.mjs`).
- [ ] A committed SQL test (the PGlite script) so the schema/queries are guarded.
- [x] A simulation test: random histories, assert determinism and that Lua
  and TS replay agree.
- [ ] Tests for `apps/web` (ingest, `listTargets`, the Discord handlers): none yet.
- [ ] CI that runs `pnpm test`, `pnpm typecheck` and `pnpm rules:check` on every push.
- [ ] Hunt, Profile and Alerts have behavior tests but no mutation checks.

## In-game checks still to do (owner, read-only unless noted)

Restart WoW first (new files). Then:
(`BNGetInfo()` is already confirmed: it works, the BattleTag is the second value.)
1. `/kos version` says 0.10.12. `/kos open` opens the window; try every tab.
   A few seconds after login `/kos status` should say the sharing channel is connected.
2. Minimap skull appears; click, right-click, drag.
3. Target or mouse over a few Horde players, `/kos death`, tick some, press
   **Log N killers**, then `/kos list` shows "with ...".
4. Report anything overlapping, cut off, or ugly (send a screenshot).
5. **Honor-kill event test** (not done): in a safe moment, register for
   `CHAT_MSG_COMBAT_HONORABLE_KILL`/`PARTY_KILL` on a throwaway frame and print
   what arrives after a kill. Do not register `COMBAT_LOG_EVENT_UNFILTERED`
   (forbidden; shows a "blocked action" popup).
6. **Mailbox test** (not done): open a mailbox with a mail containing gold and
   see whether `GetInboxHeaderInfo` returns sender and money.

## Installing a build into the game

Copy `addon/GoopKOS/*` into
`C:\Program Files (x86)\World of Warcraft\_forever_\Interface\AddOns\GoopKOS\`
**except `WebData.lua`** (the watcher owns it). Restart WoW. `pnpm addon:zip`
rebuilds `apps/web/public/GoopKOS.zip` and `addonVersion.ts`; bump `## Version`
in `GoopKOS.toc` first.
