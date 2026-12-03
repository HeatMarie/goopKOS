# Setup and running

For whoever hosts GoopKOS or works on the code. Players only need the
[README](../README.md).

Requirements: **Node 22+** (the watcher and helper run TypeScript directly),
**pnpm 9**, and a Postgres database (local, or hosted such as Neon).

## What is where

```
addon/GoopKOS/     Lua addon: capture, peer sync, nameplate tag, the in-game window
apps/helper/       The friends' installer/sync program (packaged as .exe / Mac app)
apps/watcher/      Node script that ships saved data to the API and reads Discord
apps/web/          Next.js app: API routes, the list page, the Discord Activity
packages/core/     Shared types, validation, the scoring engine, the SavedVariables parser, the API client
db/schema.sql      Postgres tables
scripts/           addon-zip, build-helper, db-apply, gen-rules, golden-update
.github/workflows/ Builds the helper program for Windows and Mac
```

How the pieces fit together: [architecture.md](architecture.md).

## Why there is a watcher (or helper)

WoW addons cannot reach the network: no sockets, no HTTP. The only way data leaves
the game is that WoW writes the addon's table to a `.lua` file on disk at logout or
`/reload`. The watcher (yours) or the helper (friends') reads that file and posts it.
One person in the group running one is enough, because the addon syncs incidents
between everyone's clients in game first.

## 1. Database

```bash
createdb goopkos
psql -d goopkos -f db/schema.sql
```

No `psql`, or a hosted database like Neon? `pnpm db:apply` runs the same file against
`DATABASE_URL` in `apps/web/.env`. `schema.sql` is safe to re-run, and that is also how
an existing database picks up new columns: **run it after pulling a change that touches
`db/schema.sql`, before the site is deployed.**

## 2. Web

```bash
pnpm install
cp apps/web/.env.example apps/web/.env
# set DATABASE_URL and GOOPKOS_API_KEYS
pnpm dev        # http://localhost:3000
```

Settings in `apps/web/.env` (the `.env.example` has comments for each):

| Setting | What it is |
| --- | --- |
| `DATABASE_URL` | Local or hosted Postgres. **A local `pnpm dev` hits whatever this points at, which may be live data** |
| `GOOPKOS_API_KEYS` | Comma-separated: one key per person running a watcher |
| `GOOPKOS_HELPER_KEY` | The shared key the helper program fetches from `/api/helper/config`. It can only upload incidents and read the export. Change it in Vercel to cut off a leaked one |
| `NEXT_PUBLIC_DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_PUBLIC_KEY` | Discord (below) |
| `GOOPKOS_GITHUB_REPO` | Where the download buttons look for releases (default `HeatMarie/goopKOS`) |
| `NEXT_PUBLIC_SITE_URL` | The site's address, used in Discord replies |

## 3. The addon

Copy `addon/GoopKOS/` into your WoW AddOns folder:

```
World of Warcraft\_forever_\Interface\AddOns\GoopKOS\
```

Forever may share retail's AddOns directory: if the addon does not appear at character
select, try `_retail_\Interface\AddOns\` instead. Leave `WebData.lua` alone if you copy
files over a working install: the watcher owns it.

`GoopKOS.toc` is set to `## Interface: 16001`, matching Forever. The sync `PASSWORD` in
`Sync.lua` is the same for everyone, so it ships inside the zip.

Friends get the addon from the **Get GoopKOS** panel on the list page: the full program
(the helper) or just `apps/web/public/GoopKOS.zip`.

### Releasing a new addon version

1. Bump `## Version` in `addon/GoopKOS/GoopKOS.toc`.
2. `pnpm addon:zip`. It rebuilds `apps/web/public/GoopKOS.zip` and writes
   `apps/web/src/lib/addonVersion.ts` (the download button and `/api/helper/config`
   read it). `pnpm test` fails if either is out of date.
3. Commit and push; deploy the site.

In game every addon announces its version on the sync channel at login, and anyone
running an older one gets one chat line pointing at the site. The helper program
updates the addon by itself. Friends who unzip over the old folder keep their list
(it lives in `WTF`).

## 4. The helper program (for friends)

`apps/helper` is the no-fuss alternative to the watcher. It finds WoW Forever, installs
and updates the addon from the site, and syncs the saved data and `WebData.lua` both
ways, for every account in the `WTF` folder. It asks once whether to run in the
background (optionally starting with the computer) or only when opened, and keeps its
settings in `%APPDATA%\GoopKOS` (Windows) or `~/Library/Application Support/GoopKOS`
(Mac). It gets its API key from the site (`GOOPKOS_HELPER_KEY`), so nobody pastes keys.

```bash
pnpm --filter @goopkos/helper start              # run from source
pnpm --filter @goopkos/helper start --settings   # change how it runs
pnpm helper:build                                # package for this OS -> dist/helper/
```

Started with the computer, it keeps trying to reach the site every 30 seconds until
the network is up. On Windows it is a console program, so in background mode a console
window stays open (closing it stops the sync).

A program can only be built on the OS it is for. The **Build the GoopKOS program**
workflow builds Windows and Apple-silicon Mac versions: run it from the Actions tab for
test builds, or push a tag like `helper-v0.1.0` to publish them as a GitHub release.
The site's download buttons light up on their own once a release exists.

## 5. The watcher (for the owner)

```bash
cp apps/watcher/.env.example apps/watcher/.env
# set GOOPKOS_API_KEY to one of the keys from step 2
pnpm watch
```

Leave `GOOPKOS_SAVEDVARS` unset and it searches your drives for `GoopKOS.lua` on
startup. `pnpm --filter @goopkos/watcher find` just prints what it finds.

The watcher:

- uploads new incidents from the saved file to `GOOPKOS_API_URL` (`http://localhost:3000`
  for your local site, or the deployed one);
- every minute writes the last 90 days from the site into `AddOns\GoopKOS\WebData.lua`,
  which the addon merges by `clientId` at login or `/reload`;
- optionally reads one Discord channel (below).

Restart it after pulling changes: it loads the shared code once at start.

## Running everything locally

Each in its own terminal, from the repo root:

```bash
pnpm install     # once
pnpm dev         # 1. web app and API on http://localhost:3000
pnpm watch       # 2. watcher: saved data <-> API, WebData.lua, Discord channel
```

The database must be reachable (`DATABASE_URL`). WoW itself only needs the addon
installed.

## Discord

Three separate pieces, all optional:

- **Slash commands** `/kos add` and `/kos check` (autocomplete from the list). Needs
  `DISCORD_PUBLIC_KEY` in Vercel and the **Interactions Endpoint URL** in the Discord
  developer portal set to `https://goop-kos.vercel.app/api/discord/interactions`. Then
  register the command once with a watcher key:
  `POST /api/discord/register` with header `x-api-key: <a key from GOOPKOS_API_KEYS>`.
- **The Activity** (the site inside Discord). Needs `NEXT_PUBLIC_DISCORD_CLIENT_ID`;
  `DISCORD_CLIENT_SECRET` in Vercel fills the "Your name" box from Discord.
- **The KOS channel reader** (inside the watcher): anyone types names in one channel,
  one per line or comma-separated (`Name - why` adds a note, `revenge Name` logs a
  revenge). Each message it uses gets a ✅; a message with any line that is not a name is
  treated as chat. It polls the REST API (no gateway, nothing hosted), so it runs only
  while your watcher does and catches up on start. Set `DISCORD_BOT_TOKEN` (with the
  Message Content Intent on) and `DISCORD_KOS_CHANNEL_ID` in `apps/watcher/.env`.

## Tests and checks

```bash
pnpm test           # addon (Lua in a fake WoW), scoring engines, parser, client, static checks
pnpm typecheck      # the web app
pnpm rules:check    # the generated rules files are up to date
```

Details, and what the tests do and do not prove: [testing.md](testing.md).
Testing the addon in the real game: copy `addon/GoopKOS/*` over the installed folder
(leave `WebData.lua`), then restart WoW, or `/reload` if the file list did not change.
`/kos version` shows what is loaded.

## Changing the rules

The scoring numbers live in one file, `packages/core/rules/rules-v1.json`. See
[testing.md](testing.md#changing-a-rule) for the steps: regenerate, update both engines
if the algorithm changed, refresh and read the golden vectors, commit together.
