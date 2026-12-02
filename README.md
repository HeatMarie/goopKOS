# GoopKOS

Shared kill-on-sight list for WoW Forever. Flag a Horde player in game with
one keypress; they show up on a page everyone can read.

```
addon/GoopKOS/     Lua addon — capture, peer sync, nameplate highlight, the in-game window
apps/helper/       The friends' installer/sync program (packaged as .exe / Mac app)
apps/watcher/      Node script that ships your saved data to the API (and reads Discord)
apps/web/          Next.js app — API routes, the list page, the Discord Activity
scripts/           addon-zip.mjs and build-helper.mjs
.github/workflows/ Builds the helper program for Windows and Mac
packages/core/     Shared types, the SavedVariables parser, the API client
db/schema.sql      Postgres tables
```

Design notes, status, the bounty/pledge plans and gotchas live in [docs/](docs/README.md). Open questions: [docs/questions.md](docs/questions.md).

## Why there is a watcher

WoW addons cannot reach the network — no sockets, no HTTP, nothing. The only
way data leaves the game is that WoW writes the addon's table to a `.lua`
file on disk at logout or `/reload`. The watcher reads that file and posts it.
Only one person in the group needs to run it, because the addon syncs
incidents between everyone's clients in game first.

## Setup

### 1. Database

```bash
createdb goopkos
psql -d goopkos -f db/schema.sql
```

No `psql`, or a hosted database like Neon? `pnpm db:apply` runs the same file
against `DATABASE_URL` in `apps/web/.env`. `schema.sql` is safe to re-run, and
that is also how an existing database picks up new columns: **run it after
pulling a change that touches `db/schema.sql`, before the site is deployed.**

### 2. Web

```bash
pnpm install
cp apps/web/.env.example apps/web/.env
# set DATABASE_URL and GOOPKOS_API_KEYS
pnpm dev        # http://localhost:3000
```

`GOOPKOS_API_KEYS` is a comma-separated list — one key per person running a
watcher. Right now that is just you.

Other settings in `apps/web/.env`: `GOOPKOS_HELPER_KEY` (the shared key the
helper program fetches from `/api/helper/config`; it can only upload incidents
and read the export), `NEXT_PUBLIC_DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`
and `DISCORD_PUBLIC_KEY` (Discord, below), and optionally
`GOOPKOS_GITHUB_REPO` (where the download buttons look for releases).

Requirements: Node 22+ (the watcher and helper run TypeScript directly) and
pnpm 9. `DATABASE_URL` can be a local Postgres or a hosted one such as Neon.

### 3. Addon

Copy `addon/GoopKOS/` into your WoW AddOns folder:

```
World of Warcraft\_forever_\Interface\AddOns\GoopKOS\
```

Forever may share retail's AddOns directory — if the addon does not appear at
character select, try `_retail_\Interface\AddOns\` instead.

`GoopKOS.toc` is set to `## Interface: 16001`, matching Forever. The sync
`PASSWORD` in `Sync.lua` is shared by everyone, so it ships inside the zip.

Friends get it from the **Get GoopKOS** panel on the list page, which offers
two things: the **full program** (the helper, below) and **just the addon**,
`apps/web/public/GoopKOS.zip`, with manual install steps. After changing
anything in `addon/GoopKOS`, rebuild the zip and commit it:

```bash
pnpm addon:zip
```

### Helper program (for friends)

`apps/helper` is the no-fuss alternative to the watcher. It finds WoW
Forever, installs and updates the addon from the site, and syncs the saved
data and `WebData.lua` both ways. It asks once whether to run in the
background (optionally starting with the computer) or only when opened, and
keeps its settings in `%APPDATA%\GoopKOS`. It gets its API key from the site,
so nobody pastes keys.

```bash
pnpm --filter @goopkos/helper start        # run from source
pnpm --filter @goopkos/helper start --settings   # change how it runs
pnpm helper:build                          # package for this OS -> dist/helper/
```

A program can only be built on the OS it is for. The **Build the GoopKOS
program** workflow builds Windows and Apple-silicon Mac versions; push a tag
like `helper-v0.1.0` to publish them as a GitHub release. The site's
download buttons light up on their own once a release exists.

### 4. Watcher

```bash
cp apps/watcher/.env.example apps/watcher/.env
# set GOOPKOS_API_KEY to one of the keys from step 2
pnpm watch
```

Leave `GOOPKOS_SAVEDVARS` unset and it searches your drives for `GoopKOS.lua`
on startup. `pnpm --filter @goopkos/watcher find` just prints what it finds.

## Running everything

With setup done, these are the processes for a full local run. Each in its own
terminal, from the repo root:

```bash
pnpm install     # once
pnpm dev         # 1. web app and API on http://localhost:3000
pnpm watch       # 2. watcher: saved data <-> API, WebData.lua, Discord channel
```

The database must be reachable (`DATABASE_URL`). The watcher posts to
`GOOPKOS_API_URL` in `apps/watcher/.env`: `http://localhost:3000` for your
local web app, or the deployed site. WoW itself only needs the addon
installed. `pnpm test` runs the addon, scoring-engine and golden tests (no services needed).

## The window

`/kos open`, the skull on your minimap (click; right-click for settings; drag it
round the rim) or a key binding opens one window with four tabs. It reads the
same data as the chat commands, so nothing has to be set up:

| Tab | What it has |
| --- | --- |
| **Hit List** | Everyone on the list: class color, level, us/them score, **Threat**, **Hated**, bounty, last seen. Scrolls with the mouse wheel; **Find** filters by name. Click someone for their board place, where they were last, who reported them, how often they camped us, who they run with and the note, then **Got revenge** logs it. **Add** logs someone by name with a note, like `/kos add` |
| **Bounties** | The Most Wanted board: only the five with a bounty, highest first, with Threat, score, last zone and who they run with, plus the latest paybacks. Select one and **Log revenge on selected** |
| **Leaderboard** | Points and kills per avenger, your row marked, the crew record, the most hated enemies and the latest paybacks |
| **Settings** | Checkboxes for the nameplate badge, the death window, the Revenge? prompt, chat lines from friends, sharing, and the minimap button; sharing status; buttons to try the death window, print the commands and reload |

Settings are saved with your list (`GoopKOSDB`, as `...Off` flags, so everything
is on until you turn it off), and the window remembers where you dragged it.

The scoring is not hard-wired into the window. It shows `KOS:Roster()` and
`KOS:Leaderboard()` from `Rivalry.lua`, which read the scoring engine (see
"The game"). Changing how points work means editing `packages/core/rules/rules-v1.json`
and, for a rule change, the two engines (below); the window follows.

## One death, several killers

Everyone you tick in the death window is stored with the same `deathId`
(`YourName-d<unix time>`, one per time you die). A pick made a minute later,
because you forgot someone, joins the same death for ten minutes. Scoring does
not change: each killer still counts once toward their own score. The id only
shows who runs together: `/kos list`, `/kos check` and the tooltip add
"ganks with Bbb, Ccc", and the site and Discord `/kos check` show
**⚔ with ...** and "Ganks with ...". Revenge never counts, and incidents logged
alone (`/kos`, `/kos add`, the website) have no death id. A Discord channel
message naming several people is also one death.

It travels with the incident everywhere: peer sync (an extra last field, so
older addons ignore it; if a long note would push the message past the 240
byte limit, the id is dropped before the entry is), the saved data, the
watcher and helper uploads, the API, the `death_id` column, and back into the
game through `WebData.lua`.

## Testing the addon on your own computer

`pnpm test` runs the addon's Lua against a fake WoW API (including stand-in frames, so the window is built, drawn and clicked) and the core parser tests, no game or database needed. It proves the logic and the clicks, not how the window looks: for that, open it in game. To
see it in game, copy `addon/GoopKOS/*` into
`World of Warcraft\_forever_\Interface\AddOns\GoopKOS\` (leave
`WebData.lua`, the watcher owns it), then restart WoW, or `/reload` if the file
list did not change. `/kos version` shows what is loaded (0.7.0 for the
window). To try the multi-select window without dying, target or mouse over a
few Horde players, then type `/kos death`: tick some rows, press **Log N
killers**, and check `/kos list`: the people you ticked show "with ..." after each other.

## Using it

| Command | What it does |
| --- | --- |
| `/kos open` | Opens the GoopKOS window (also the minimap button, or the key binding "Open the GoopKOS window"). Same command closes it |
| `/kos bounties` · `leaderboard` · `settings` | Opens the window on that tab |
| `/kos` | Logs your current target as `ganked` |
| `/kos camped the flight path` | Same, with everything after the slash as the note |
| `/kos add Gankface camped Bob at the FP` | Logs someone by name without targeting them (`ganked`, rest is the note). A pasted "First Last" or "First-Last" stays whole if you've seen them; otherwise quote it: `/kos add "First Last"`. Skips the faction check |
| `/kos death` | Opens the "who killed you" window on demand, to try it without dying |
| `/kos recent` | Opens a window of the last 8 enemy players you targeted, moused over or saw a nameplate for. Click one to log them as `ganked` |
| *dying* | The same window opens as "Who gooped you?" with a checkbox on every row. Enemy players from WoW's death recap come first, already ticked and marked "hit you" (so a ganker shows even when a monster got the last hit), then enemies seen in the last 3 minutes. Tick everyone who got you and press **Log N killers**: each is logged as `killed_me`, so a 3-man gank makes all three wanted. They are saved as one death (see below) |
| *key bindings* | Esc → Options → Keybindings → AddOns → GoopKOS: "KOS my target" and "Show recent enemies" |
| `/kos help` (or `?`) | Prints every command and the scoring rules |
| `/kos list` | Prints who is on the list: one line per person, class-colored, with the score (`0/3`, us/them), the Threat tier, the bounty (`+7`, only for the Most Wanted), when, and who reported it. Most Wanted first, then by Threat; the top 20 print |
| `/kos score` | The payback leaderboard (points per player) and the Most Wanted board |
| `/kos revenge` / `/kos got` | Logs that you got your target back (pays their bounty if they are Most Wanted, else 5 points) (target their body). `/kos revenge Name [note]` works without a target. Also a key binding: "Got revenge on my target" |
| *killing someone on the list* | If they die near you while you are in a fight, a **Revenge?** box asks. Click **Got 'em!** to log it. Never logged automatically, since a groupmate or a guard may have done it |
| `/kos version` | Prints your addon version |
| `/kos recap` (or `deaths`) | Your last 3 deaths from WoW's death recap: each name once with a count, grouped into enemy players, friendly players and mobs |

Until everyone runs the addon, the list page (and the Discord Activity) has
**+ Add to KOS** and a **Remove** button on each row. Both are open to anyone
with the link, by choice. Inside Discord the "Your name" box fills itself from
Discord once `DISCORD_CLIENT_SECRET` is set in Vercel.

In Discord, `/kos add name: … why: …` adds someone and credits whoever typed
it; `/kos check name: …` answers privately. Both autocomplete from the list.
They need `DISCORD_PUBLIC_KEY` in Vercel, the Interactions Endpoint URL set to
`https://goop-kos.vercel.app/api/discord/interactions`, and one
`POST /api/discord/register` with a watcher key to register the command.

The watcher can also read one Discord channel: anyone can just type names
there, one per line or comma-separated (`Name - why` adds a note,
`revenge Name` logs revenge). Each message it uses gets a ✅. A message
with any line that isn't a name is treated as chat and skipped. It polls
the REST API (no gateway, nothing hosted), so it runs only while your
watcher does and catches up on start. Set `DISCORD_BOT_TOKEN` and
`DISCORD_KOS_CHANNEL_ID` in `apps/watcher/.env`.

Web and Discord adds reach the game through the watcher: every minute it
writes the last 90 days into `AddOns\GoopKOS\WebData.lua`, and the addon
merges anything new by clientId at login or `/reload`.

Anyone on the list gets an orange `[KOS]` badge above their nameplate, which
is the actual point — you never have to read the list while you play. The
badge is its own frame on the base nameplate, so it shows with the default
nameplates or any nameplate addon.

## The game

Three layers per enemy. The rules live in one file, `packages/core/rules/rules-v1.json`
(`pnpm rules:gen` writes the Lua and TypeScript copies), and the full spec is in
[docs/rules-v1.md](docs/rules-v1.md).

1. **us/them**: `ours` is how many times one of us got them back (`revenge`
   incidents), `theirs` is how many times they got us. A new enemy who kills
   someone is **0/1**; when someone gets them back it is **1/1**. It never fades,
   so "37 kills on us" stays 37.
2. **Threat**: how dangerous they are right now. Each kill adds 1, and more for
   the scummy ones: **pounced** on you when you were below 40% health (+1 to +4,
   lower is worse), **quest or escort sabotage** (+6, you tag it), and **camping**
   (killed more than once close together, or you tag it with the time you were
   dead): +3 and +1 for every 10 minutes up to an hour, and **each repeat camp
   doubles the camp bonus** (up to 5 doublings, starting over after 60 quiet
   days). Threat fades with a 14 day half-life (30 days for camp bonuses), and is
   halved when they are collected. Tiers: Pest, Menace, Terror, Scourge.
3. **Hated**: how many of us they have wronged (2 per person, up to 6 each, 60 day
   half-life, cleared for a person when they get them back). Separate from Threat:
   someone can be deeply hated and barely a threat. Tiers: Disliked, Despised,
   Loathed, Archenemy.

**Bounties are not for everyone.** The five enemies with the highest Threat are
the **Most Wanted** and carry a bounty equal to their Threat (at least 5).
Getting one pays that to whoever logged it, removes the bounty and halves their
Threat. Getting anyone else pays a flat **5 points**.

Nothing extra is stored or synced: Threat, Hated, the board and the points are
replayed from the incident list by the scoring engine, `addon/GoopKOS/Engine.lua`
in game and `packages/core/src/threat.ts` on the site. **Golden test vectors**
(`packages/core/test/golden/engine-v1.json`) must be reproduced by both, so the
two cannot disagree. After changing a rule, run
`node --experimental-strip-types scripts/golden-update.mjs`, read the diff, and
commit it with the change.

How the extra facts get recorded: when an enemy player first targets you the
addon notes your health % (**pounced**); the "Who killed you?" window has **Camped
me** and **Quest / escort** buttons, and the time you were dead is added when you
resurrect. They travel with the incident (`flags`, `hp`, `dead`) through sync,
the saved data, the watcher/helper, the API and the database.

In game the bounty shows in `/kos list`, `/kos check`, the tooltip, the Revenge?
box and as `[KOS +7]` on the nameplate for the Most Wanted. The site shows Threat,
Hated and the bounty on every row, the Most Wanted cards, camps, and a **Payback**
section with the leaderboard and the latest kills on the Horde.

The addon keeps 90 days of incidents (the site keeps everything) and announces
the last 30 to friends at login, so in game the numbers are the last 90 days and
can differ slightly from the site's all-time view.

Revenge is its own incident kind (`revenge`). It never counts as a kill on
us: the site shows it as "🗡 N back", Discord has a "We got revenge on them"
choice on `/kos add`, and someone who only appears in revenge entries is not
listed and gets no badge.

## Updating the addon

Bump `## Version` in `GoopKOS.toc`, run `pnpm addon:zip` (it also writes
`apps/web/src/lib/addonVersion.ts` for the download button), commit and push.
In game, every addon says its version on the sync channel at login; anyone
running an older one gets one chat line pointing at the site. Friends unzip
over the old folder; their list lives in `WTF` and is kept.

## How sync works

The addon joins a password-protected chat channel and does two things: it
broadcasts each new incident, and twenty seconds after login it announces its
whole list. Anyone online merges what they are missing. So an incident logged
at 2am with nobody else on still propagates the next time that person overlaps
with *anyone* in the group — not just with whoever runs the watcher.

Every incident carries a `clientId` of `reporter-timestamp-counter`. The API
upserts on it, so re-sending the same file, or two people reporting the same
gossiped incident, lands exactly once. There is no merge logic anywhere.

## Not built yet

Parsing a `GoopKOS.lua` dragged into the Discord channel, and a Discord
"added" notification. (The Activity, the `/kos add` and `/kos check` commands
and the channel reader all exist; see above.)

## Found in game

- `UnitName` drops Forever surnames; `GetUnitName(unit, true)` returns
  "First Last". The addon uses the latter everywhere.
- `C_DeathRecap.GetRecapEvents` is readable: source names are not secret.
  Recap ids keep counting up and old ones drop (1-17 empty, 18-30+ filled
  in one test), so the addon scans for the newest instead of assuming 1.
- Registering `COMBAT_LOG_EVENT_UNFILTERED` is forbidden in Forever and
  shows the "blocked from an action" popup at load, so deaths are not
  auto-logged. Nothing in the addon currently produces `killed_me`.
- Addons may not call `ChatFrame_RemoveChannel`, so the sync channel can show
  up in chat settings. Its messages never print.

## Untested

Everything that touches the WoW client. The Lua parses cleanly and the logic
is straightforward, but none of it has run in game. In particular:

- Where the `[KOS]` badge lands under a nameplate addon. It anchors to the top
  of the base plate; if it overlaps the name, raise `BADGE_Y` in
  `Nameplates.lua`.

The watcher, the parser, the schema and the ingest path have been run
end to end against a real Postgres.
