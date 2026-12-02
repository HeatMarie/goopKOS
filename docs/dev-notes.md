# Dev notes and gotchas

## WoW Forever addon rules (learned the hard way)

- `UnitName` drops Forever surnames; use `GetUnitName(unit, true)` ("First
  Last"). The addon uses it everywhere via `KOS.FullName`.
- `C_DeathRecap.GetRecapEvents` is readable; ids keep counting up and old ones
  drop, so scan for the newest.
- **Never register `COMBAT_LOG_EVENT_UNFILTERED`**: forbidden, shows the
  "blocked from an action" popup. Deaths are therefore not auto-logged.
- Addons cannot call `ChatFrame_RemoveChannel`; the sync channel may show in
  chat settings (messages never print).
- **Never write fields onto Blizzard frames** (nameplates, Minimap): taint, and
  the game blames the addon. Keep state in our own frames/tables, keyed by the
  Blizzard frame. The minimap button only *parents* to `Minimap`, like every
  minimap button.
- Only use font objects that certainly exist (`GameFontNormal`,
  `GameFontNormalLarge`, `GameFontNormalSmall`, `GameFontHighlight`,
  `GameFontHighlightSmall`, `GameFontDisable`). A missing inherited font makes
  `CreateFontString` error. (`GameFontNormalHuge` was avoided for that reason.)
- Addon messages: 240-byte cap; throttle sends (0.25 s) or get disconnected.
- Addons cannot hit the network; cannot move gold; chat sends need a click.
- Forever blocks addon messages in instances and across factions.
- Interface version in the TOC: `16001`. SavedVariables: `GoopKOSDB`.

## Conventions

- Settings are `GoopKOSDB.<name>Off` (default on). `KOS.Option("huntOff")` answers "is
  it ON?" (true unless the flag is set), so it reads backwards. Window position:
  `GoopKOSDB.windowPos`; minimap angle: `GoopKOSDB.minimapAngle`.
- Chat lines go through `KOS.Say` so the voice stays in one place.
- New incident fields are **appended** to the sync `FIELDS` list (older addons
  stop reading after their last known field). Bump the TOC version.
- Server inserts are idempotent on `client_id`. Migrations are `if not exists`
  in `db/schema.sql`; run with `pnpm db:apply`.
- Strings written into `WebData.lua` go through `luaString` (decimal escapes),
  because WoW executes that file as code and names/notes come from a public
  form.
- UI code uses `KOS.UI` (`UI.lua`). Lists are virtual (fixed rows reused as you
  scroll). Window data comes from `KOS:Roster()` / `KOS:Leaderboard()`.
- Scoring **numbers** live in `packages/core/rules/rules-v1.json` (run
  `pnpm rules:gen`; the generated `RulesData.lua`/`rulesData.ts` are never edited
  by hand). Scoring **logic** lives in two engines, `Engine.lua` and `threat.ts`,
  that must stay identical: change both, update the golden vectors, read the diff.
- Engine code is Lua 5.1 only (no `//`, no bit operators, no `goto`) and must
  iterate deterministically (sort anything that came from `pairs`).
- Anything that arrives from the sync channel is checked (`sanitize` in `Sync.lua`)
  before it is merged: the channel password is in the public zip.
- A timer or event handler that calls a missing function only fails when it fires, and the
  tests stub timers. `addon/test/lint.test.mjs` checks every called `KOS` function is defined.
- Anything stored as an **incident** affects scoring; new kinds of record
  (pledges, bounties, votes) go in their own ledger stream.

## This Windows machine

- Shell is Git Bash (PowerShell also available). Paths have a space
  ("Heather Bjoin"): quote them.
- **pnpm links are broken** here: it copies workspace packages instead of
  linking. Node 22 refuses to run `.ts` under `node_modules`, so the watcher
  failed on `@goopkos/core`. Fix applied: directory junctions
  `apps/{watcher,helper,web}/node_modules/@goopkos/core` ->
  `packages/core`, plus root `node_modules/{tmp,sprintf-js,readline-sync}`
  junctions for the fengari test library. A fresh `pnpm install` may undo them.
  Recreate with PowerShell `New-Item -ItemType Junction -Path <link> -Target
  <dir>` after removing the copied directory.
- Node 22.14: use `--experimental-strip-types` to run TypeScript.
- Docker Desktop is installed but its daemon was not running; there is no
  local Postgres. The web `.env` points at the live Neon database, so local
  `pnpm dev` hits live data. Be careful.
- The watcher `.env` points at the deployed site and holds a Discord bot token.

## Look and feel rules (learned from a real screenshot, 0.9.3)

- The owner sees the real window; the tests only see stub frames. Layout, colour and
  spacing problems only show in game, so ask for a screenshot after any UI change.
- Never tint with a plain multiple of the accent colour (pink x 0.2 = muddy maroon on
  the navy panel). Use `tintTex(tex, a)` in Window.lua: it blends from the panel's own
  field colour towards the accent, which reads as a glow.
- One meaning per colour: pink = bounties and buttons, green = money and points,
  white = neutral numbers, heat ramp = threat, cyan ramp = hated, grey-to-pink ramp = ranks.
- Do not stack big text in a banner next to buttons; give each line a job. Show
  empty places as "open spot" rows instead of leaving a hole under a short list.

## Line endings

`.gitattributes` keeps Lua, TOC and XML files LF in the repo and on checkout, so the zip
built by `pnpm addon:zip` is the same on every machine. (Before it existed, the zip built
on Windows had CRLF files.)

## Tool/automation quirks (for the assistant)

- When splicing a function into a file by text markers, assert each marker occurs
  exactly once (a marker that also appeared near the top of Window.lua once duplicated
  a whole block). Search from the right place (`rfind` before the next function).

- Backslashes in text passed through some tool calls get halved or turned into
  escapes (`\\t` became a tab). When writing Lua/JS that needs backslashes via a
  script, build them with `chr(92)` / `String.fromCharCode(92)` or a placeholder
  replaced afterwards; files written with the Write tool keep them verbatim.
- Python's text mode on Windows can rewrite line endings; check CRLF files
  (the TOC) before multi-line replaces.
- Permission classifier blocks actions on the live database and similar
  outward-facing steps; hand those to the owner instead of working around.

## Config reference

`apps/web/.env`: `DATABASE_URL`, `GOOPKOS_API_KEYS`, `GOOPKOS_HELPER_KEY`,
`NEXT_PUBLIC_DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_PUBLIC_KEY`,
optional `GOOPKOS_GITHUB_REPO`, `NEXT_PUBLIC_SITE_URL`.
`apps/watcher/.env`: `GOOPKOS_API_URL`, `GOOPKOS_API_KEY`, `GOOPKOS_SAVEDVARS`,
`GOOPKOS_ADDON_DIR`, `GOOPKOS_POLL_MS`, `GOOPKOS_PULL_MS`, `DISCORD_BOT_TOKEN`,
`DISCORD_KOS_CHANNEL_ID`, `DISCORD_POLL_MS`.
(Values are secrets: never copy them into docs.)
