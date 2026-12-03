# Decisions and open questions

## Decided (by the owner)

- Keep the Vercel app; it is the Discord connection. The in-game window is an
  addition. (2026-12-01)
- Ignore **battlegrounds and instances** for tracking. (Today: only battlegrounds
  and arenas stop tracking; banners are quiet in every instance. Extending tracking to
  all instances is on the roadmap.)
- Build the **death id** properly end to end (done).
- Build the **in-game window** with Hit List, Bounties, Leaderboard, Settings
  (done, v0.7.0).
- Scoring system is **not decided**; build flexibly (rules in one place).
- Pledge UX must live in the **window, with buttons and presets, not typing**.
- Pledges need **their own tables** (separate ledger, not incidents).
- Wants **production-grade** quality throughout: tests, determinism, docs.
- The README is for **players** (install and use); developer setup and project notes
  live in docs/ (2026-12-02).
- Dre's K/D-per-enemy idea is already how the game works.

## Decided 2026-12-01 (answers recorded in questions.md, built in rules-v1.md)

- Top **5** carry an automatic bounty; claiming **halves** the target's Threat.
- Threat fades with a **14 day** half-life, **30 days** for camp bonuses.
- Anyone can post a bounty on anyone, free to start; you can add gold or your own
  points (not built yet).
- Killing someone with no bounty pays a flat **5**.
- Both **Threat and Hated**, each with tiers (names picked by me).
- Doubling cap **5**, reset after **60** days; camp bonus only.
- A camp is more than one kill on the same person; longer is worse.
- **A kill is a kill**: no diminishing returns.
- Pounced steps and sabotage weight as recommended (+1..+4, +6).
- Players by account: fallback BattleTag, custom name allowed, separate tabs for
  players and characters, points shown per character, alias list "sure?".
- Monthly seasons; **spendable** points; kills are trust-based with a dispute vote
  and point penalties; bragging rights only for now; **anyone** can void; ranks by
  kills.
- Real gold: yes. One claim per pledge, the amount can be raised; standing pledges
  30 days unless the pledger says no expiry; nothing private (public record);
  durations as recommended.

## Built since (choices made while building; change them if the group disagrees)

- **The Hunt** replaces the "I'm on it" claim: one hunt per person, lasts 2 hours, shared
  with the crew, +3 bonus for finishing it, no lock on anyone else (0.9.5).
- **"Month" instead of "season"** in everything players see (0.9.9). Season 1 is December 2026.
- **Rank thresholds** (10, 30, 75, 150, 300 month points) are placeholders until a month of play.
- **Colors:** pink = bounties and buttons, green = money and points, heat ramp = Threat,
  cyan ramp = Hated (dev-notes.md).
- **Entries from the sync channel are checked** before they are merged, because the
  channel password is public (0.10.9).

## Open questions

All open questions live in **[questions.md](questions.md)** (one list, with my
recommendation for each). When one is answered, record the decision here under
"Decided" and tick it there.

Decisions already recorded elsewhere:
- Camp, quest sabotage and pounced ship first; pounced = health below 40% at
  first engage, lower is worse; a long camp raises the bounty without extra
  kills; repeat camps double (game-design.md 2.10).
- A Threat level that goes up and down feeds the bounty; not everyone has a
  bounty (top X by threat, or one posted); a claim removes the bounty and lowers
  threat; us/them is always visible (game-design.md 2.11).

## Naming

The window is "the GoopKOS window" (user-facing) and `GoopKOSMainWindow` (code).
See glossary.md.
