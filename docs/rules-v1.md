# Rules v1 (built)

The scoring rules as they are implemented. Numbers live in
`packages/core/rules/rules-v1.json`; `pnpm rules:gen` writes
`packages/core/src/rulesData.ts` and `addon/GoopKOS/RulesData.lua`. Two engines
implement them and must agree: `packages/core/src/threat.ts` (site, Discord) and
`addon/GoopKOS/Engine.lua` (game). `packages/core/test/golden/engine-v1.json` is
the shared answer key. See [architecture.md](architecture.md).

Origin of every number: the owner's answers in [questions.md](questions.md)
(2026-12-01). "Proposal" means I picked a value that was not specified.

## Inputs

Each incident: `name` (the enemy), `kind` (`revenge` = one of us got them;
anything else = they got one of us), `reportedBy` (the victim for a kill on us,
the avenger for a revenge), `occurredAt`, and optional `flags`, `hp`, `dead`
(plus `clientId` for ordering ties). Names match ignoring case and extra spaces.
Events after the "as of" time are ignored. Order is (time, kill before camp
before revenge, clientId), so any client with the same incidents gets the same
answer.

## 1. Record: us/them (never fades)
`theirs` = incidents that are not revenge. `ours` = revenges. Crew totals sum
all enemies. Someone with `theirs = 0` is not on the list.

## 2. Threat (rises, fades, halves when collected)

Every kill on us adds **1** (a kill is a kill: no diminishing returns; owner
decision), plus:

| Extra | When | Amount |
| --- | --- | --- |
| **Pounced** | our health % when they first engaged is under 40 | 30-39: +1, 20-29: +2, 10-19: +3, under 10: +4 |
| **Quest / escort sabotage** | victim tagged it (`flags` bit 2) | +6 |
| **Camp** | see below | a separate bonus, see below |

**Camp.** An enemy camps when they kill the *same person* more than once with
gaps of at most **30 minutes**, or when a victim tags **Camped me** (`flags`
bit 1) with the time they were dead (`dead`; default **10 minutes** if unknown).
Several victims, several tags and kill chains that overlap or are within 30
minutes of each other are **one camp event** (so three of us tagging the same
camp counts once, and a gank of three at once is not a camp). Camp length = last
minute minus first. Camp bonus = **3 + 1 per full 10 minutes**, length capped at
60 minutes (so 3 to 9).

**Repeat camps double the camp bonus** (owner): the n-th camp event by the same
enemy gets `bonus x 2^min(n-1, 5)`: 3, 6, 12, 24, 48, 96, 96... The count starts
over if the previous camp ended more than **60 days** before this one began.
Applies to the camp bonus only, not the whole threat.

**Fading.** Each contribution halves every **14 days** (**30 days** for camp
bonuses: a camper is remembered longer; owner). Threat = sum of what is left.
A single kill is 1.0 today, 0.5 in 14 days, 0.05 in 60.

**Collected.** When a revenge lands on someone on the board (below), their
threat (both kinds) is multiplied by **0.5**.

**Hunt bonus (0.9.6, proposal).** Committing to a hunt (`/kos hunt`, Hunt tab) and
then getting that person tags the revenge with `flags` bit 4 (hunted). That revenge
pays `claim.huntBonus` (**+3**) on top of the bounty or the flat 5, for the avenger
only. Passing by and killing someone you never committed to pays the bounty only.
Trust-based like the other tags. Old addons ignore bit 4 and score it without the
bonus, so everyone should update.

Tiers (proposal for the names; min values): Pest 0.5, Menace 4, Terror 10,
Scourge 25.

## 3. Hated (a grudge meter, separate from Threat)

Per victim (person reporting kills on us): each kill adds **2**, capped at **6**
per victim, fading with a **60 day** half-life. Hated = sum over victims. A
revenge by a victim clears *their* grudge against that enemy (they got them) and
leaves everyone else's. So someone can be deeply hated and barely a threat.
Tiers (proposal for the names): Disliked 1, Despised 4, Loathed 9, Archenemy 16.

## 4. The Most Wanted board and bounties

The **top 5** enemies by Threat, among those with Threat at least **0.5**, are
the Most Wanted (ties broken by name). A bounty is **not** automatic for everyone
(owner). Their bounty = `max(5, round(threat))`.

**Revenge payout** (to whoever logged it, at the moment it happened):
- target on the board: the bounty, then their threat is halved (so they may drop
  off the board);
- anyone else: a flat **5** points (owner: "if it's red it's dead").
Every revenge adds 1 to `ours`.

A second revenge on the same body finds the bounty already collected and pays the
flat amount (or the new, halved bounty if they are still on the board).

## 5. Leaderboard
Points per avenger (by `reportedBy`), kills, last time. Ties: points, then kills,
then most recent, then name.

## Built since these rules were written
- Players by BattleTag (Players view on the Leaderboard).
- Gold pledges and the ledger (addon side, [pledges.md](pledges.md)): they never touch
  the incident list, so they cannot change a score.
- Monthly seasons and ranks ([game-design.md](game-design.md) 2.5): season points are
  the payback feed from the start of the UTC month.
- Alerts (banners for Most Wanted and anyone on the list nearby).

## Not built yet (owner decided, see [roadmap.md](roadmap.md))
- A custom display name and an alias list for old character-only history.
- Posted bounties on anyone, spendable points, hate marks.
- Kill disputes: anyone can say "he didn't kill"; everyone votes; with proof, half
  the doubters' points go to the killer; a proven liar loses half their points
  into the pot on whoever killed *them*.
- Achievements and a month recap.
- A bonus for *our* camping of a known camper (owner joked about it; wording
  unclear, see questions.md N1).
- A Discord digest, honor-kill auto-verification.
