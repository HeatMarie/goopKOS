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
packages/core/      Shared TypeScript: types, validation, SavedVariables parser, Lua writer, API client, rivalry rules
db/schema.sql       Postgres tables (idempotent; re-run to migrate)
scripts/            addon-zip.mjs, build-helper.mjs, db-apply.mjs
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
  new incident (`NEW`), announces the whole list a few seconds after login
  (`FULL`; `JOIN_DELAY` is 5 s, the older README text said 20 s),
  announces versions (`VER`). Messages: `v1\t<KIND>\t<tab-separated fields>`,
  capped at 240 bytes. Fields are appended only (older addons ignore extra
  trailing fields): clientId, name, class, level, kind, note, zone, occurredAt,
  reportedBy, **deathId**.
- **Idempotency:** every incident has a `clientId` (`reporter-timestamp-counter`).
  The API upserts on it, so resends and duplicates land once. A duplicate that
  carries a death id the stored copy lacks fills it in (never overwrites).
- **Site to game:** the watcher writes the last 30 days into
  `AddOns\GoopKOS\WebData.lua` every minute; the addon merges new ones by
  clientId at login or `/reload`.

## Incident model

`kind` is one of `killed_me`, `ganked`, `revenge`. **Every kind except
`revenge` counts as a kill on us.** This matters: anything stored as an
incident affects scoring. That is why pledges must NOT be incidents (see
pledges.md).

Fields: clientId, name, class, level, kind, note, zone, occurredAt, reportedBy,
and optional deathId, **flags** (bit 1 camped, bit 2 quest sabotage), **hp** (our
health % when they first engaged), **dead** (seconds we were dead). Copies of the
same `clientId` upgrade each other: first death id and hp win, flags only gain
bits, dead only grows (addon `Merge`, SQL upsert). On the wire the extras are
dropped in order deathId, then hp and dead, then flags when a message would
exceed 240 bytes.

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
| `Alerts.lua` | Pop-up banner + sound (`KOS.Toast`), Most Wanted spotted via nameplate/target/mouseover |
| `UI.lua` | Shared widgets: `Panel`, `Button`, `Check`, `Input`, `List` (virtual scrolling), palette |
| `Sync.lua` | Peer sync, version nudge, wire format (`WireMessage`, `Deserialize`) |
| `Nameplates.lua` | The `[KOS]`/`[KOS +N]` badge on enemy nameplates |
| `Tooltip.lua` | Tooltip line and target warning |
| `Recent.lua` | Recent-enemies / "Who killed you?" window (multi-select, tag buttons), Revenge? prompt, engagement tracking (health at first hit), resurrect handling |
| `Window.lua` | The main window (5 tabs: Hit List, Bounties, Ledger, Leaderboard, Settings), minimap button |

Settings are `GoopKOSDB.<name>Off` flags (default on).

## Server pieces

- `apps/web/src/lib/ingest.ts`: upsert target, insert incident
  (`on conflict (client_id) do update set death_id ... where death_id is null`).
- `targets.ts`: list query, plus `gangs()` for "ganks with".
- `api/export`, `api/incidents`, `api/manual`, `api/targets`,
  `api/discord/{interactions,register,token}`, `api/helper/{config,download}`.
- Auth: watcher/helper keys (`GOOPKOS_API_KEYS`, `GOOPKOS_HELPER_KEY`); the web
  form and Remove are open to anyone with the link by choice.

## Database

`kos_target` (name, name_key unique, class, level, status, first/last seen),
`kos_incident` (target_id, kind, note, zone, occurred_at, reported_by, source,
client_id unique, **death_id**, **flags**, **hp**, **dead**). Apply/migrate with `pnpm db:apply`.

## Window data contract

`KOS:Roster()` returns entries `{name, class, level, ours, theirs, threat, hated,
threatTier, hatedTier, onBoard, boardRank, bounty, camps, last, zone, by, note,
with}` for everyone with at least one non-revenge incident, Most Wanted first then
by threat. `KOS:Leaderboard()` returns `{rows, ours, theirs, feed,
me, myRank}`. The window only reads these, so changing the scoring means
editing `Rivalry.lua` (and `rivalry.ts`), not the window.
