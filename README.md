# GoopKOS

Shared kill-on-sight list for WoW Forever. Flag a Horde player in game with
one keypress; they show up on a page everyone can read.

```
addon/GoopKOS/     Lua addon — capture, peer sync, nameplate highlight
apps/watcher/      Node script that ships your saved data to the API
apps/web/          Next.js app — API routes and the list page
packages/core/     Shared types, the SavedVariables parser, the API client
db/schema.sql      Postgres tables
```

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

### 2. Web

```bash
pnpm install
cp apps/web/.env.example apps/web/.env
# set DATABASE_URL and GOOPKOS_API_KEYS
pnpm dev
```

`GOOPKOS_API_KEYS` is a comma-separated list — one key per person running a
watcher. Right now that is just you.

### 3. Addon

Copy `addon/GoopKOS/` into your WoW AddOns folder:

```
World of Warcraft\_forever_\Interface\AddOns\GoopKOS\
```

Forever may share retail's AddOns directory — if the addon does not appear at
character select, try `_retail_\Interface\AddOns\` instead.

`GoopKOS.toc` is set to `## Interface: 16001`, matching Forever. The sync
`PASSWORD` in `Sync.lua` is shared by everyone, so it ships inside the zip.

Friends get the addon from the **Get the addon** button on the list page,
which serves `apps/web/public/GoopKOS.zip` with install steps. After changing
anything in `addon/GoopKOS`, rebuild the zip (Windows) and commit it:

```bash
pnpm addon:zip
```

### 4. Watcher

```bash
cp apps/watcher/.env.example apps/watcher/.env
# set GOOPKOS_API_KEY to one of the keys from step 2
pnpm watch
```

Leave `GOOPKOS_SAVEDVARS` unset and it searches your drives for `GoopKOS.lua`
on startup. `pnpm --filter @goopkos/watcher find` just prints what it finds.

## Using it

| Command | What it does |
| --- | --- |
| `/kos` | Logs your current target as `ganked` |
| `/kos camped the flight path` | Same, with everything after the slash as the note |
| `/kos add Gankface camped Bob at the FP` | Logs someone by name without targeting them (`ganked`, rest is the note). A pasted "First Last" or "First-Last" stays whole if you've seen them; otherwise quote it: `/kos add "First Last"`. Skips the faction check |
| `/kos recent` | Opens a window of the last 8 enemy players you targeted, moused over or saw a nameplate for. Click one to log them as `ganked` |
| *dying* | The same window opens as "Who gooped you?": enemy players from WoW's death recap first (marked "hit you", so a ganker shows even when a monster got the last hit), then enemies seen in the last 3 minutes. Click one to log them as `killed_me` |
| *key bindings* | Esc → Options → Keybindings → AddOns → GoopKOS: "KOS my target" and "Show recent enemies" |
| `/kos help` (or `?`) | Prints every command and the scoring rules |
| `/kos list` | Prints who is on the list: one line per person, class-colored, with the score (`0/3`, us/them), the bounty (`+4`), when, and who reported it. Biggest bounty first; the top 20 print |
| `/kos score` | The payback leaderboard (points per player) and the three enemies worth the most right now |
| `/kos revenge` / `/kos got` | Logs that you got your target back (pays the bounty) (target their body). `/kos revenge Name [note]` works without a target. Also a key binding: "Got revenge on my target" |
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
writes the last 30 days into `AddOns\GoopKOS\WebData.lua`, and the addon
merges anything new by clientId at login or `/reload`.

Anyone on the list gets an orange `[KOS]` badge above their nameplate, which
is the actual point — you never have to read the list while you play. The
badge is its own frame on the base nameplate, so it shows with the default
nameplates or any nameplate addon.

## The game

Every enemy on the list is a rivalry with a score, **us/them**: `ours` is how
many times one of us got them back (`revenge` incidents), `theirs` is how many
times they got us (every other incident). A new enemy who kills someone is
**0/1**; when someone gets them back it is **1/1**.

Killing someone who owes us is worth more than farming someone we already beat.
A kill pays a **bounty** of `1 + theirs - ours`, never below 1:

| Score | Bounty |
| --- | --- |
| 0/1 | 2 |
| 0/5 | 6 |
| 1/1 | 1 |
| 10/2 | 1 |

Points go to whoever logged the revenge. Nothing extra is stored or synced:
the score and the points are replayed from the incident list in time order, by
`addon/GoopKOS/Rivalry.lua` in game and `packages/core/src/rivalry.ts` on the
site, which share the same rules. In game the bounty shows in `/kos list`,
`/kos check`, the tooltip, the Revenge? box and as `[KOS +4]` on the nameplate
when it is 2 or more. The site shows the score and bounty on every row, a
**Payback** section with the leaderboard and the latest kills on the Horde, and
who last got each enemy back.

The addon keeps 30 days of incidents (the site keeps everything), so in game the
score is a rolling 30 days and can differ from the site's all-time numbers.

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

The Discord Activity. The plan is to serve the same Next.js app at a second
route wrapped in the Embedded App SDK, so the page runs inside Discord
instead of being screenshotted into it. That needs an app registered in the
Discord developer portal, the OAuth handshake, and URL mappings, since
Discord proxies an Activity's network calls rather than letting it hit the
API directly.

Also not built: the bot (`/kos check <name>` with autocomplete, the "added"
notification, parsing a `GoopKOS.lua` dragged into the channel).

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
