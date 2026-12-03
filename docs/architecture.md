# Architecture

## The idea

A shared kill-on-sight list for WoW: Forever. Flag an enemy in game; it appears
on a website and in Discord; everyone's addon highlights them.

## Pieces

```
addon/GoopKOS/      Lua addon (runs in the game)
apps/watcher/       Node script: ships your saved data to the API, writes WebData.lua, reads a Discord channel
apps/helper/        Friend-facing program: installs/updates the addon, syncs both ways (packaged .exe / Mac app)
apps/web/           Next.js app on Vercel: API routes, list page, Discord Activity, Discord interactions
packages/core/      Shared TypeScript: types, validation, the scoring engine, SavedVariables parser, Lua writer, API client
db/schema.sql       Postgres tables (idempotent; re-run to migrate)
scripts/            addon-zip, build-helper, db-apply, gen-rules, golden-update
.github/workflows/  Builds the helper for Windows and Mac
```

## Why a watcher/helper exists

WoW addons cannot use the network. The game writes the addon's table to
`SavedVariables\GoopKOS.lua` at logout or `/reload`. The watcher/helper reads
that file and POSTs it. Only one person per group needs to run one, because the
addon syncs between players in game first.

## Data flow

```
game (Capture.lua) ──SavedVariables──▶ watcher/helper ──POST /api/incidents──▶ Postgres (Neon)
      ▲   │                                                   │
      │   └─ peer sync (addon channel "goopkos") ◀─────────┐  │
      │                                                    │  ▼
      └── WebData.lua ◀── watcher/helper ◀── GET /api/export ┘  site + Discord
```

- **Peer sync** (`Sync.lua`): password-protected chat channel. Broadcasts each
  new incident (`NEW`), announces the last 30 days of its list a few seconds after
  login (`FULL`; `JOIN_DELAY` is 5 s), announces versions (`VER`) and who is who
  (`ID`: character -> BattleTag). Hunts and sightings (`HUNT`, `SEEN`) and gold
  pledges (`PLEDGE`, `PLEDGE_X`, `PAY`) use the same channel. Messages:
  `v1\t<KIND>\t<tab-separated fields>`, capped at 240 bytes. Fields are appended
  only (older addons ignore extra trailing fields): clientId, name, class, level,
  kind, note, zone, occurredAt, reportedBy, deathId, flags, hp, dead, account.
  The channel password ships in the public zip, so anything received is checked
  (`sanitize` in `Sync.lua`: a bad kind or time drops the entry, an impossible number is cleared) before it is merged.
- **Idempotency:** every incident has a `clientId` (`reporter-timestamp-counter`).
  The API upserts on it, so resends and duplicates land once. A duplicate that
  carries a death id the stored copy lacks fills it in (never overwrites).
- **Site to game:** the watcher or helper writes the last 90 days into
  `AddOns\GoopKOS\WebData.lua` every minute; the addon merges new ones by
  clientId at login or `/reload`.

## Incident model

`kind` is one of `killed_me`, `ganked`, `revenge`. **Every kind except
`revenge` counts as a kill on us.** This matters: anything stored as an
incident affects scoring. That is why pledges must NOT be incidents (see
pledges.md).

Fields: clientId, name, class, level, kind, note, zone, occurredAt, reportedBy,
and optional deathId, **flags** (bit 1 camped, bit 2 quest sabotage, bit 4 hunted:
the avenger finished a hunt they committed to), **hp** (our health % when they first
engaged), **dead** (seconds we were dead), **account** (the reporter's BattleTag). Copies of the
same `clientId` upgrade each other: first death id and hp win, flags only gain
bits, dead only grows (addon `Merge`, SQL upsert). On the wire the extras are
dropped in order deathId, then hp and dead, then flags when a message would
exceed 240 bytes.

## One death, several killers

Everyone ticked in the death window is stored with the same `deathId`
(`YourName-d<unix time>`, one per time you die). A pick made later, because you
forgot someone, joins the same death while you are dead and for ten minutes after
you resurrect. Scoring does not change: each killer still counts once toward their
own score. The id only shows who runs together (`ganks with ...` in `/kos list`,
`/kos check`, the tooltip, the site and Discord). Revenge never counts, and incidents
logged alone (`/kos`, `/kos add`, the website) have no death id. A Discord channel
message naming several people is also one death. The id travels with the incident
everywhere: peer sync (an extra field; a long note drops it first), the saved data,
uploads, the API, the `death_id` column, and back into the game through `WebData.lua`.

## Scoring

Three layers per enemy (us/them, Threat, Hated) and a Most Wanted board of the
top 5 by Threat that carry bounties. Full spec: [rules-v1.md](rules-v1.md).

It is a **pure function of the incident list and a time**, nothing stored:
- Rules: `packages/core/rules/rules-v1.json`, copied to `rulesData.ts` and
  `RulesData.lua` by `scripts/gen-rules.mjs` (a test fails if the copies are stale).
- Engines: `packages/core/src/threat.ts` (`analyze`) for the site and Discord and
  `addon/GoopKOS/Engine.lua` (`KOS.Engine.analyze`) for the game. Same algorithm,
  same inputs, same outputs.
- **Golden vectors** `packages/core/test/golden/engine-v1.json` (inputs from
  `scenarios.mjs`, expected from the TypeScript engine via
  `scripts/golden-update.mjs`) must be reproduced by both engines.
- Server: `apps/web/src/lib/engine.ts` (`loadAnalysis`) reads every incident and
  runs the engine (cached 10 s; Discord replies force a fresh one).
- Addon: `KOS:Analysis()` in `Rivalry.lua` caches the engine result (rebuilt when
  `KOS:BumpData()` is called or 5 s pass). `Roster`, `Leaderboard`, `Standing`,
  `EnemyInfo`, `ActiveNames` read it.

The addon keeps 90 days of incidents (`PRUNE_DAYS`) and announces only the last
30 at login. The site keeps everything, so in-game numbers are the last 90 days.

The death id does not change scoring. It only feeds "runs with" (`KOS:Crew`).
`flags`, `hp` and `dead` do change scoring (pounced, sabotage, camp).

## Addon files (load order from the TOC)

| File | Role |
| --- | --- |
| `WebData.lua` | Written by the watcher; site incidents to merge |
| `Capture.lua` | Core: names, faction gate, `Record`, `RecordMany`, `Merge`, `Lookup`, death ids, slash commands, `PrintList` |
| `RulesData.lua` | Generated rules table (`KOS.RULES`); do not edit |
| `Engine.lua` | The scoring engine (pure), `KOS.Engine.analyze` |
| `Rivalry.lua` | Glue for the UI and chat: `Analysis` (cached), `EnemyInfo`, `Standing`, `Roster`, `Leaderboard`, `Crew`/`CrewIndex`, `RulesText`, `PrintScore`, `PrintHelp` |
| `Season.lua` | Monthly seasons, rank ladder, rank-up banner |
| `Ledger.lua` | Gold pledges: storage, settlement (`L.Settle`), PLEDGE/PLEDGE_X/PAY sync, `/kos pledge` |
| `Alerts.lua` | Pop-up banner + sound (`KOS.Toast`), Most Wanted / anyone on the list spotted via nameplate/target/mouseover, nameplate settings (`/kos nearby`) |
| `Hunt.lua` | The Hunt: commitments shared with the crew, fresh sightings, the on-screen tracker |
| `Profile.lua` | Enemy and player profile pages, status tags, board movement |
| `UI.lua` | Shared widgets: `Panel`, `Button`, `Check`, `Input`, `List` (virtual scrolling), palette |
| `Sync.lua` | Peer sync, version nudge, wire format (`WireMessage`, `Deserialize`) |
| `Nameplates.lua` | The `[KOS]`/`[KOS +N]` badge on enemy nameplates |
| `Tooltip.lua` | Tooltip line and target warning |
| `Recent.lua` | Recent-enemies / "Who killed you?" window (multi-select, tag buttons), Revenge? prompt, engagement tracking (health at first hit), resurrect handling |
| `Window.lua` | The main window (6 tabs: Hit List, Bounties, Hunt, Ledger, Leaderboard, Settings), minimap button |

Settings are `GoopKOSDB.<name>Off` flags (default on).

## Server pieces

- `apps/web/src/lib/ingest.ts`: upsert target, insert incident
  (`on conflict (client_id)` upgrades a held copy: first death id and hp win, flags
  only gain bits, dead only grows). Callers commit, then call `forgetAnalysis()`.
- `targets.ts`: list query, plus `gangs()` for "ganks with".
- `api/export`, `api/incidents`, `api/manual`, `api/targets`,
  `api/discord/{interactions,register,token}`, `api/helper/{config,download}`.
- Auth: watcher/helper keys (`GOOPKOS_API_KEYS`, `GOOPKOS_HELPER_KEY`); the web
  form and Remove are open to anyone with the link by choice.

## Database

`kos_target` (name, name_key unique, class, level, status, first/last seen),
`kos_incident` (target_id, kind, note, zone, occurred_at, reported_by, source,
client_id unique, **death_id**, **flags**, **hp**, **dead**, **reporter_account**).
Apply/migrate with `pnpm db:apply`. Pledges are not in the database yet (see pledges.md).

## Window data contract

`KOS:Roster()` returns entries `{name, class, level, ours, theirs, threat, hated,
threatTier, hatedTier, onBoard, boardRank, bounty, camps, last, zone, by, note,
with}` for everyone with at least one non-revenge incident, Most Wanted first then
by threat. `KOS:Leaderboard()` returns `{rows, ours, theirs, feed,
me, myRank}`. The window only reads these, so changing the scoring means
editing the engines (`Engine.lua`, `threat.ts`) and `Rivalry.lua`, not the window.
