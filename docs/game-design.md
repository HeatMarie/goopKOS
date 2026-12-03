# Game design: rivalry and bounties

Goal from the owner: make the bounty hunter game "an extra game for us in the
game", production grade, to impress people. Scoring has been decided in rounds with
the owner (see [questions.md](questions.md)) and may still be tuned: the rules are
in one table so they are easy to change.

**Where things stand (2026-12-02).** Section 1 is what was first built and is kept for
history; the rules as they are **now** are in [rules-v1.md](rules-v1.md). Each part of
section 2 below says whether it is built.

## 1. The first version (replaced)

Everything here except us/them was replaced by Threat, Hated and the Most Wanted board
(section 2.11, built).

**Rivalry score per enemy: us/them** (Dre's idea, still how the game works).
- `ours`: times one of us got them back (kind `revenge`).
- `theirs`: times they got us (any other kind).
- New enemy who kills someone: 0/1. Someone gets them back: 1/1.

**Bounty** on an enemy was `1 + theirs - ours`, never below 1. **No longer used.**

| Score | Bounty |
| --- | --- |
| 0/1 | 2 |
| 0/5 | 6 |
| 1/1 | 1 |
| 10/2 | 1 |

Points go to whoever logged the revenge, replayed in time order. Leaderboard =
points and kills per avenger. Revenge never counts as a kill on us and a
revenge-only name is not on the list.

**Where it shows:** `/kos list`, `/kos score`, tooltip, nameplate badge
(`[KOS +N]` when N >= 2), Revenge? prompt, the Hit List / Bounties /
Leaderboard tabs, the website (score, bounty, Payback section), Discord
`/kos check`.

**Death id / gangs:** killers logged from one death share a `deathId`; shown as
"runs with". Scoring ignores it.

## 2. The full design

Loop: **Wanted, Hunt, Kill, Verify, Payout, Standing.** Status of each part:

| Part | Status |
| --- | --- |
| 2.1 Value modifiers | Partly: recency is the Threat fade. Gank size, Clean Sweep, streak bonus and the daily cap are not built |
| 2.2 Hunting | Built as the Hunt (2 hours, shared, live sightings, +3 bonus). Assists are not built; the tier names became Threat tiers |
| 2.3 Verification | Replaced by the owner's answer: trust, with disputes and votes. Not built; honor-kill events are untested |
| 2.4 Fair numbers | Built: golden vectors, deterministic replay, cached analysis. Rules version in `VER` and void/tombstones are not built |
| 2.5 Standing | Built: monthly seasons, six ranks, Characters / Players / Crew boards. Achievements, recap and winner history are not built |
| 2.6 Account identity | Partly: BattleTag stamped and grouped. Display name and alias list are not built |
| 2.7 Surfaces | In game built; the Discord digest and site hunter profiles are not |
| 2.8 Ignore instances | Not done: only battlegrounds and arenas stop tracking |
| 2.9 to 2.11 Camping, offenses, Threat | Built: see rules-v1.md |


### 2.1 Bounty value modifiers (all in one rules table)
- **Recency:** recent kills worth more; old ones fade (so bounties reset).
- **Gank size:** a premium for a target who killed several of us in one death.
- **Clean Sweep:** get back every member of one gang within 24 h for a bonus
  (uses the death id).
- **Streak:** revenges within 10 minutes build a capped multiplier.
- **Daily cap per target:** about 3 payouts per target per day (anti-farming).

### 2.2 Hunting
- **Tiers:** Pest (1-2 kills on us), Wanted (3-5), Most Wanted (6+). Shown on
  nameplate and board.
- **Claim ("I'm on it"):** soft lock visible to everyone for 60 minutes, then
  expires. First logged kill still gets paid. Sync message type, expiring.
- **Proximity alert:** banner (and optional sound, rate-limited) when a Wanted
  or Most Wanted target appears on nameplates. Nameplate events already exist.
- **Assists:** group members present when a kill is logged share points. The
  addon can read the party roster when logging.

### 2.3 Verification (evidence levels)
- **Verified:** the Revenge? prompt saw the enemy die near you in combat, or an
  honor-kill chat event fired (see research: Warlords Forever uses
  `PARTY_KILL`, `CHAT_MSG_COMBAT_HONOR_GAIN`, `PLAYER_PVP_KILLS_CHANGED` on
  Forever; **must be tested in game before relying on it**).
- **Manual:** `/kos revenge`, window button. Pays half, shown with an asterisk.
- **Contested:** anyone can flag within 24 h; an officer clears it.
- Peer verification idea (EzKOS): other clients check the named killer really
  was in your death recap.

### 2.4 Keeping numbers fair across machines
- **Golden test vectors:** one shared fixture file (scenarios with expected
  scores) run by both the Lua and TypeScript tests. Today they only agree by
  discipline.
- **Determinism:** replay ordered by (occurredAt, clientId). Late-arriving
  incidents can shift history slightly; document and accept.
- **Rules version:** clients announce their rules version in the `VER` message;
  window warns when a friend is on old rules. Seasons pin a rules version.
- **Void/tombstones:** officers can void an incident; the void syncs like any
  entry; keep tombstones ~90 days (Warlords Forever does this).
- **Performance:** cache the replay with a dirty flag.

### 2.5 Standing
- **Seasons:** monthly; season points reset, lifetime totals stay; recap and
  winner.
- **Ranks** from lifetime points (e.g. Tracker, Hunter, Marshal).
- **Achievements:** Clean Sweep, Revenge Served Cold (kill within a minute of
  dying to them), Nemesis Down, Ten-Streak.
- **Leaderboards:** Points, Kills, Best streak, Biggest bounty collected, Most
  Wanted. Per person (account), weekly/monthly/all-time (EzKOS has these).

### 2.6 Account identity
`BNGetInfo()` works on Forever (second return is the BattleTag). Plan: stamp
each incident with the reporter's account name so a player's alts roll up into
one leaderboard row. Enemies stay per character (the game only shows character
names). **Privacy:** do not show the full BattleTag publicly; show the part
before `#` or a name the player picks in Settings (also the fallback if
`BNGetInfo` ever fails). Old incidents stay under character names unless we add
an alias list. Also needed so a player's alt cannot collect their own pledge.

### 2.7 Surfaces
- **In game:** Bounties/Leaderboard tabs (exist), a "My Contracts" tab,
  nameplate tiers, alert banner.
- **Discord:** weekly digest posted by the watcher (it already has a bot token),
  `/kos bounties`, `/kos leaderboard`.
- **Site:** board, hunter profiles, season history.

### 2.8 Ignore battlegrounds and instances (owner confirmed)
Today we skip battlegrounds and arenas only (`pvp`/`arena` in
`Recent.lua inPvPInstance`). **TODO:** extend to all instances (dungeons,
raids, scenarios). Small change, not made yet.

### 2.9 Camping: how long, how many times (owner idea; BUILT, see rules-v1.md)

Question: if someone camps our body, can we show for how long and how many
times they killed us?

**Kill count** already exists (`theirs` per enemy, each incident has a time and
zone).

**Camp sessions from existing data (no new fields).** Group one enemy's
non-revenge incidents into a session when consecutive kills are close in time
(suggested gap under 20 minutes) and in the same zone. Show: "Gankface camped
us in the Barrens: 4 kills over 38 minutes", plus their longest camp and when
they last did it. Works retroactively, merges every reporter (a camp that hit
three of us is one session), and can use the death id. Needs a rules entry
(`CAMP_GAP`) and a replay helper in both Lua (`Rivalry.lua`) and TypeScript
(`rivalry.ts`), with golden test vectors. Suggested home: Roster field
`camps` (`{count, longestSeconds, lastAt, lastZone}`), shown in the Hit List
detail panel, the site row, and Discord `/kos check`. Limitation: only counts
deaths somebody logged (no combat log on Forever, so each kill needs the death
window), and a single kill has no measurable duration.

**Camping without killing (they stand at the corpse).** Produces no incident,
so nothing records it. Would need a **death episode** record: when you died,
when you returned (`PLAYER_DEAD`, `PLAYER_ALIVE`/`PLAYER_UNGHOST`), seconds
spent dead, and which enemies were in view while dead. Adds an optional field
(same pattern as `deathId`: addon, sync field appended last, core types, API,
column, `WebData.lua`).
**Unknown, must be tested in game first:** whether a ghost can see enemy
nameplates/units on Forever. If not, episode tracking is only the death
duration, not who was camping.

**Tie to bounties (optional).** A long camp could raise the bounty (fits the
"streak" and "gank size" modifiers in 2.1) and trigger a "Camper" tag on the
nameplate/board and a Camper achievement. This is also the use case behind the
timed-pledge idea (pledges.md): camped for 30 minutes, put 50g on them for an
hour.

**Suggested order:** (1) sessions from existing incidents; (2) in-game test of
ghost visibility; (3) death episodes only if the test says it is worthwhile.

### 2.10 Offenses and weights (owner request; BUILT, see rules-v1.md; "infamy" is now called Threat, see 2.11)

Problem: a plain kill count treats every kill the same, but some enemies are
worse than others: corpse campers, players who wait until you are almost dead
from a mob, players who wait until the end of an escort/long quest to jump you.
We still want to show that "shitforbrains" killed us 37 times, but the really
scummy players should carry a higher target.

**Two numbers per enemy.**
- **Kills:** the raw tally (`theirs`). Always shown. Unchanged.
- **Infamy:** weighted score. Each kill weighs `1 + modifiers`. Infamy drives
  the bounty and the Pest/Wanted/Most Wanted tier. Bounty becomes roughly
  `max(1, round(infamy - payback))`, where revenges reduce it as today.

**Modifiers (all weights in the one rules table, tuned by simulation):**

| Offense | Detection | Weight (proposal) |
| --- | --- | --- |
| Corpse camp (repeat kills in a session, see 2.9) | automatic from incidents | large |
| Pounced on a weakened player (we were fighting a mob / low HP when they first engaged) | automatic if the addon snapshots our HP% and combat state when an enemy player is first seen; recap timestamps may help (**test**) | medium |
| Quest / escort sabotage | **manual tag** (one click), the addon cannot reliably know quest state | large |
| Ganking a much lower level (e.g. 5+ levels) | automatic (levels known) | small |
| Outnumbered (death id crew size 3+) | automatic | small |
| Fair fight (full HP, not in combat) | automatic | none (weight 1) |

**Diminishing returns on plain kills** so farming plain kills cannot outrank a
real offender: kills 1-5 weigh 1, 6-15 weigh 0.5, 16+ weigh 0.25 (proposal).

**Illustrative numbers (to be tuned, not final):** one fair kill 1; pounced on
a half-dead player 2; waited until the end of an escort 3; 37 plain kills about
15; a 4-kill camp over 38 minutes about 12; three players ganking a low level 3
each.

**UI:**
- **Offense tags in the "Who killed you?" window**: one row of buttons under
  the killer checkboxes ([Camped me] [Waited till I was low] [Quest / escort]
  [Outnumbered]); no typing. Stored as a small bitmask `flags` on each incident
  (appended sync field, DB int column, same pattern as `deathId`).
- **Rap sheet** in the Hit List detail and on the site: "37 kills, camped us
  3x, pounced on weakened players 9x, quest sabotage 1x". Tags like Camper on
  nameplate/board.

**Trust and fairness:** tags are self-reported by the victim; cap total weight
per kill; show "confirmed by N of us"; one person cannot inflate someone alone.

**Engineering:** weights derive deterministically from incident data (derived
offenses from timing/level/death id, manual offenses from `flags`), replayed in
Lua and TypeScript with golden test vectors, plus a simulation test to tune the
numbers before showing the group.

**Decided by the owner (2026-12-01):**
- First offenses to ship: **camp, quest sabotage, pounced.**
- **Pounced** = our HP is **below 40%** when they first engage; the lower, the
  worse. Weight by HP% at first hit: 30-39% +1, 20-29% +2, 10-19% +3, under 10%
  +4 (proposal for the exact steps). Only our HP decides it (no mob condition
  needed). Needs an HP% snapshot when an enemy player is first seen (own
  health, expected readable; verify in game).
- A **long camp raises the bounty even without extra kills.**
- **Repeat camps double.** If they camp more than once, the same victim or a
  different one, the camp bonus doubles from the last time: base +4 gives 4, 8,
  16, 32. (Owner's wording: "it doubles from the last time".)

**Camp detection (so a camp can exist without a kill):** (1) several kills in
one session (2.9); (2) the victim taps [Camped me] and the addon uses measured
time dead (death to `PLAYER_ALIVE`/`PLAYER_UNGHOST`) as the camp length, an
upper bound; (3) enemy seen near the corpse as a ghost, only if the ghost
visibility test (decisions.md) says that works. Camp events are deduplicated:
tags from several victims inside the same session, and the same enemy camping
again within about 30 minutes, are **one camp event**. Doubling counts distinct
camp events per enemy.

**To confirm with the owner:** (a) cap on doubling (suggest 5 doublings) and
whether the count resets after a quiet stretch (suggest 30 days); (b) the
doubling applies to the camp bonus, not the whole bounty (assumed); (c) camp
threshold: about 10 minutes counts as a camp, 30 minutes as a long camp with a
bigger base bonus.

**Still open:** diminishing-returns thresholds for plain kills; exact
weights; quest sabotage weight (suggest large, manual tag only).

### 2.11 Threat level, selective bounties, Most Wanted (owner design; BUILT except posted bounties, see rules-v1.md and the roadmap)

Owner direction (2026-12-01): there should be a **threat / hated level** that
goes up and down, which feeds the bounty. **Not everyone always has a bounty.**
A bounty is either placed on someone, or the **top X Horde by threat** carry
one. When a bounty is claimed it is removed and the target's threat drops. We
must **always** see their kills on us and our kills on them (Dre's K/D).

**Three layers (replace the single `1 + theirs - ours` formula):**
1. **Record (us/them):** permanent tally: `theirs` kills on us, `ours` our
   revenges. Only changes when an event happens. Always shown for everyone.
2. **Threat:** dynamic, per enemy. `threat(now) = sum of w_i * 0.5^((now - t_i)/H)`
   where `w_i` is each kill's weight from 2.10 (offenses, camp doubling, pounced
   by HP%, quest sabotage, diminishing returns on plain kills) and `H` is the
   half-life (proposal 14 days). Rises with offenses, falls with time and with
   our revenge. Doubling of repeat camps (2.10) lives here.
3. **Bounty:** exists only for (a) the **Most Wanted board**: top X enemies by
   threat above a minimum threat floor (X and floor in the rules table;
   proposal X = 5), recomputed deterministically from incidents on every client;
   and (b) **posted bounties**: a member places one on any enemy, as a synced
   event on its own stream (like pledges; not an incident), standing until
   claimed or cancelled. Bounty value derives from threat (proposal:
   `max(1, round(threat))`, plus a flat bonus for a posted bounty on a
   low-threat target).

**Claim:** a revenge logged on a target that has a bounty pays the killer the
bounty value, removes the bounty, reduces the target's threat (proposal: halve
it, so a real menace drops off the board but can climb back), and adds 1 to
`ours`. Threat and the board come from replaying incidents in order, so there is
no stored state to disagree between clients.

**UI:** Hit List keeps everyone with us/them plus a **Threat** column (number
and trend arrow vs yesterday) and a **Bounty** column (value or a dash).
Bounties tab shows only active bounties (Most Wanted + posted). Tier names for
threat are optional flavor (e.g. Nuisance, Menace, Terror, Nemesis).

**Impact on what was built:** the old `rivalry.ts` scoring was replaced by `threat.ts`
and `Engine.lua` (golden vectors first, as planned); the window reads `Roster` and has
the Threat, Hated and Bounty columns. Existing us/them stays.

**Open questions:** all answered (questions.md A1 to A7: top 5, halve on a claim, 14 day
half-life, anyone can post a bounty and it is free to start, a flat 5 for anyone else,
both Threat and Hated). Posted bounties are the part still to build.

## 3. Phases

The phases became the slices in [roadmap.md](roadmap.md), which tracks what is done.
Original grouping, for reference:

1. **Foundation:** account identity, rules table, golden tests, evidence levels,
   tiers, proximity alerts, ranks, first season, ignore all instances.
2. **Contracts:** claims, assists, achievements, voids/tombstones, Discord
   digest, **pledge system** (pledges.md).
3. **Economy extras:** spending points on bounties (optional, needs group
   agreement), mailbox auto-detect for payments (needs an in-game test).

## 4. Dre's suggestion (recorded)
Track K/D per enemy vs us: new killer is 0/1, someone gets them back and it is
1/1, and taking out a 0/5 is worth more than a 10/2. **Already implemented**
(us/them, see section 1). Possible small addition: show a ratio column or a "nemesis"
tag for the enemy who has beaten us most.
