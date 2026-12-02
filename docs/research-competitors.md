# Competitor research (WoW: Forever KOS and bounty addons)

Source: CurseForge pages read on 2026-12-01. We did **not** run any of them in
game and no user comments were visible, so treat this as "what they claim".

## Forever-flavored addons

| Addon | Author | Downloads | Notes |
| --- | --- | --- | --- |
| Warlords Forever | BionicBits | ~2,000 | Guild PvP suite. https://www.curseforge.com/wow/addons/warlords-forever |
| EzKOS | Jovl | ~900 | Guild KOS list + leaderboard. https://www.curseforge.com/wow/addons/ezkos |
| Revenge Forever | (user id) | ~650 | "War journal". https://www.curseforge.com/wow/addons/revenge-forever |
| Bounty Ledger | shenzoftw | ~100 | Gold bounties. https://www.curseforge.com/wow/addons/bounty-ledger |
| Spy Forever | Slipjack / Zerka | 1.2M (all versions) | Enemy detector, not bounties. https://www.curseforge.com/wow/addons/spy-forever |

Not Forever (ignore): Evild's Deadpool (TBC), Tripwire (TBC), PvPBanger Bounties
(Retail). Also seen in search: Highground Bounties (runs on Forever; not read),
G-Unit, WarlordsPvP, Spy Guild KOS Sync, Realm Bounty Hunter, Scout PvP.

## Per addon

**Warlords Forever**
- Guild bounties on a player or enemy guild; only author/officer removes;
  members alerted when target in view; a kill auto-claims (one-time or
  recurring). No gold payout system.
- Guild Titles ladder ranked by kill count (guild master configurable; default
  Recruit 0, Blood Soldier 500, Warmaster 2,000, Battle Lord 4,000, Warlord
  7,500, High Warlord 25,000). 141 achievements. No seasons.
- **Kill detection on Forever: `PARTY_KILL`, `CHAT_MSG_COMBAT_HONOR_GAIN`,
  `PLAYER_PVP_KILLS_CHANGED`.** Deaths via `C_DeathRecap`.
- Radar with sounds (new enemy, KOS alarm, stealth, guildmate spotted), kill
  streak announcer, healer badges on nameplates, minimap button, Enemy Reports.
- Sync: hidden guild addon channel, one shared book, newest timestamp wins,
  **deletions kept as tombstones 90 days**, writes checked against sender's
  guild rank, catch-up at login and every 15 min, paced messages (burst of ~10
  then 1 per 2 s), sightings at most every 2 s and once per target per 2 min,
  never in battlegrounds. Players keyed by GUID.
- Lists "unverified" items itself (e.g. enemy GUIDs in BGs, CanInspect on
  enemies).

**EzKOS**
- Auto-adds the killing blow from your death recap ("Ganked guildmate X in
  zone"); other recap names go to a private Recent enemies list (1 h, max 30)
  that members can add from within 30 minutes. Pet kills credited to owner when
  exactly one Hunter/Warlock hit you. Entries expire after 30 days unseen
  unless made permanent. **Guildmates' addons verify the added name was in your
  death.**
- Leaderboard: slayers and most wanted, all-time/month/week. `/kos share` to
  guild chat. Alerts: sound, red banner, popup with Target button; rally alerts
  on every PvP death (cannot be disabled). No nameplate marks, no achievements,
  no seasons.
- Counts kills/deaths only when both sides are flagged (/pvp). Ignores
  battlegrounds, arenas, dungeons.
- Limits it states: only the killing blow is auto-added, window frozen in
  combat, Discord only via guild chat link.

**Revenge Forever**
- Records every player who kills you (class, race, level, guild, zone, spell,
  count). Per-enemy "them vs you" tally with NEMESIS / AVENGED / BOUNTY stamps.
  `/revenge bounty <name> [reward]` notifies the clan; whoever takes the target
  claims it; payout not described ("Unpaid debts" tab exists).
- Clan board: revenges, bounties claimed, deaths, most wanted. Alerts: popup
  with 3D portrait, 6 sounds, red flash, skull on enemy, tooltip line, nemesis
  alert, celebration emotes. Off in instances and battlegrounds by default.
- Killer from Death Recap; if unavailable, enemies who were targeting you are
  "Probably killed by".

**Bounty Ledger**
- `/bounty post <gold> [note]` or button; locked to that exact character; min 1
  gold; max 5 open per player; expires after 7 days.
- Kill recorded from the kill event (open world only); BOUNTY CLAIMED banner;
  groupmates who saw it recorded as witnesses; poster can dispute.
- **Payout by in-game trade; both addons record it; "Verified" only when both
  records match; unpaid claim goes Overdue after 48 h.** Records SHA-256
  fingerprinted and chained to the player's previous record. Public reputation
  per poster/hunter (paid/unpaid/collected). Tabs: Wanted board, My Bounties,
  My Claims, My Deaths (one-click repost).
- Limits: open world, same faction, trade needs proximity (~11 yards), early
  release.

**Spy Forever** (not a bounty addon, but huge): enemy detection via nameplates,
target, focus, mouseover (combat log closed); KOS/ignore lists with reasons;
statistics of wins/losses per enemy; combat map; stealth alerts; sharing off by
default.

## WoW: Forever platform limits (from several pages)
- The combat log is closed to addons (`COMBAT_LOG_EVENT_UNFILTERED` forbidden).
- Some enemy cast IDs/auras are "secret values"; players have no realm, so key
  by GUID.
- Addon messages are blocked inside instances; addons cannot talk across
  factions.
- Addons cannot move gold or send chat except on a user click.

## What this means for GoopKOS
**Our differentiators:** works without a guild (own channel); website and
Discord; bounty that scales with the per-enemy score; death id groups gankers;
account roll-up (planned); in-game window with settings; pledge pool with
timed/standing pledges and ledger (planned). Revenge Forever's "them vs you"
tally is close to Dre's idea, so do not claim K/D tracking is unique; the
scaling bounty is ours.

**Gaps vs them:** proximity radar/sound alerts, achievements, title ladder,
streak announcer, weekly/monthly boards, entry expiry, payment tracking.

**Borrow:** tombstones for deletes; paced sending; peer verification of death
recaps; honor-kill events for verified kills (test first); ignore instances;
expiry of stale entries.
