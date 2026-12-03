# Pledge system (gold bounties) - spec

**Status: addon side BUILT (v0.9.0, committed). Website, database and Discord are
not built yet (see [roadmap.md](roadmap.md), slice 4).** This is the owner's idea; keep the owner's wording of the use cases.

## What is built (addon only)

- `addon/GoopKOS/Ledger.lua`: storage in `GoopKOSDB.ledger` (`pledges`, `cancels`,
  `pays`), `L.Settle` (pure: who is owed, void, expired, withdrawn), amounts
  (`10g`, `5s`, `1g50s`, bare number = gold, cap 10,000g), sync messages `PLEDGE`,
  `PLEDGE_X`, `PAY`, `/kos pledge Name 10g [1h|6h|24h|standing]`, `/kos ledger`.
- Window: **Bounties tab** has the pledge bar (presets 5g/10g/25g/50g/100g, a custom
  box, 1h/6h/24h/Until killed, Pledge gold, Withdraw mine); rows show the gold and
  time left; gold on someone never scored still lists. **Ledger tab** (new): owed to
  you / you owe, "Got it. Mark paid" and "I sent it", tab shows how many need you.
  Hit List has a **Pledge gold** button that jumps to the Bounties tab.
- Decisions taken while building (change them if the group disagrees):
  - Timing: a kill counts if it happened from 30 s before the pledge to 2 min after
    a timed pledge ended, and before any withdrawal. First qualifying kill spends it.
  - Own pledge on the enemy is replaced when you pledge again (one active each).
  - Withdraw allowed any time before a kill (the 1-hour claim lock waits for "I'm on it").
  - Standing pledges end when they are 90 days old (same retention as incidents).
  - Only the pledger's "sent" and only the killer's "paid" count when reading.
  - **Identity is the character name**, so an alt of the pledger can collect the
    pledge. Fix comes with slice 2 (accounts).
- Also built since: pledging again adds to your pledge (0.10.0), and banners for gold
  pledged, owed and claimed (0.9.1).
- Not built: the "Who killed you?" one-click pledge, mailbox
  auto-detect, site/Discord/DB (`kos_pledge`, `kos_payment`, `/api/ledger`), the
  TypeScript twin of `L.Settle` (needed before the site shows owed lists).
- Tests: ledger tests in `addon/test/addon.test.mjs` (parse, settlement edge cases,
  forged messages, sync catch-up, UI clicks).

## What the owner asked for

1. Anyone can pledge gold on an enemy: "I'll pay 10g to whoever kills them."
   Many people can pledge on the same target ("I'll add 5s"), forming a pool.
2. If a pledger kills the target themselves, **their own pledge is void**.
   Everyone else's pledges are owed to the killer.
3. Payment is by mail, then the killer marks it **paid** in the addon.
4. **Timed pledge:** e.g. someone camps your corpse for 30 minutes, you put
   50g on them for 1 hour; if nobody gets them in that hour the pledge expires
   by itself.
5. **Standing pledge:** stays until the bounty is taken care of.
6. **Do it from the in-game window.** People will not type commands or remember
   to add a line. (See "UI".)
7. Needs its own tables. Production grade.

## Why pledges are NOT incidents

Scoring counts every incident that is not a `revenge` as a kill on us. Storing a
pledge as an incident would raise the enemy's score. So pledges and payments are
a separate **ledger**: own saved-variable list, own sync message types, own
database tables, own API. Do not add pledge kinds to `INCIDENT_KINDS`.

## Concepts and rules

- **Pledge:** `{id, target, amount (copper), by (account), byChar, createdAt,
  mode: "timed"|"standing", durationSec, expiresAt, state}`.
- **Account vs character:** the "self-kill voids own pledge" rule compares
  accounts (BattleTag), otherwise an alt could collect its owner's pledge. So
  pledges depend on account identity (game-design.md 2.6).
- **One active pledge per pledger per target.** A new one replaces the old one.
- **Minimum duration** about 10 minutes; offered durations: 1h, 6h, 24h, until
  killed. Standing pledges: optional safety expiry of about 30 days (undecided).
- **Cancel/withdraw:** allowed until the target is claimed. Withdrawals locked
  for 1 hour after someone taps "I'm on it" (claims, game-design.md 2.2).
- **Settlement:** when a revenge is logged on the target, every pledge that was
  active at the kill's `occurredAt` (created before it, not expired, not
  withdrawn) and not by the killer's account becomes an **owed** entry
  (pledger owes killer). Pledges are **one claim**: once settled they are spent.
- **Timing is by timestamps, not arrival order**, so sync lag cannot change who
  is owed. A kill inside the pledge window pays even if logged a minute later.
  Allow a grace window of about 2 minutes for clock disagreement.
- **Group kills:** the killer who logged it gets the pool; splitting is up to
  them.
- **Amounts:** parse `10g`, `5s`, `1g50s`; store whole copper; cap to a sane
  maximum.

### Pledge states
`active` -> `expired` (time ran out unclaimed) | `withdrawn` | `settled`
(owed to a killer) | `void` (pledger killed it).

### Owed entry states
`owed` -> `sent` (pledger taps "I sent it") -> `paid` (**killer** taps paid;
this is the one that counts) | `overdue` (unpaid after about 7 days) | `void`
(officer) | `disputed`.

### Payment verification
Honor system: addons cannot move gold and mail is not something we can
confirm. Possible later extra (**needs an in-game test**): when the killer opens
their mailbox the addon may be able to read sender and attached money and
suggest "mark Dre's 5s paid?". Trade verification (Bounty Ledger) needs the two
players within trade range (about 11 yards) so is not suitable as the main path.
Public reputation per person (paid / unpaid / collected) is what keeps an honor
system honest.

## UI (in the main window, no typing)

The owner's point: players will not type commands. Everything below uses
buttons and presets, remembers the last choice, and offers a default set in
Settings.

- **Bounties tab:** each target shows its pool ("17g 5s from 3 people") and time
  left ("38m left"). Select a target, press **Pledge**. An inline bar appears:
  amount presets (e.g. 10g 25g 50g 100g plus a custom box), duration buttons
  (1h, 6h, 24h, Until killed), **Post**.
- **"Who killed you?" window:** after ticking killers, a bounty row with the same
  presets, off by default or remembering the last choice. **One click** logs the
  kill and posts the bounty on everyone ticked. Corpse-camping case: die, tick,
  press the 50g / 1h preset.
- **My Ledger tab (new):** *Owed to me* (killer marks paid), *I owe* (pledger
  marks sent), history, overdue highlighted.
- **Toasts/chat:** "Your 50g on X expired unclaimed", "You collected 17g 5s on
  X: 3 people owe you", "Dre sent 5s".
- **Settings:** default pledge amount and duration, toasts on/off.

## Data model (proposed)

Addon (`GoopKOSDB.ledger`, separate from `incidents`): lists of `pledges` and
`payments`, each with a `clientId` like incidents.

Sync: new message kinds on the existing channel, e.g. `PLEDGE`, `PLEDGE_CANCEL`,
`PAY_SENT`, `PAY_RECEIVED`, appended-field style, 240-byte cap. Add to FULL
announce. Older addons ignore unknown kinds (they only accept NEW/FULL/VER).

Server tables (proposed):
```
kos_pledge  (id uuid pk, client_id text unique, target_id fk, pledger_account text,
             pledger_name text, amount_copper bigint, mode text, created_at tz,
             expires_at tz null, cancelled_at tz null, source text)
kos_payment (id uuid pk, client_id text unique, pledge_id fk, owed_to_account text,
             owed_to_name text, amount_copper bigint, state text, sent_at tz null,
             paid_at tz null, settled_by_incident text)   -- the revenge clientId
```
Settlement is **derived** (replayed from incidents + pledges + timestamps) in
both Lua and TypeScript with golden test vectors, same as scoring. Payment
state changes (sent/paid) are the only mutable facts and are synced events.

API: `POST /api/ledger` (watcher/helper), `GET /api/ledger`, site page for pools
and owed lists, Discord `/kos pledge` and announcements via the watcher bot.

## Edge cases to test (write these as tests first)
- Pledger kills the target: own pledge void, others owed to them.
- Alt of the pledger kills it (same account): void.
- Pledge arrives after the kill but was created before it: counts.
- Kill logged after expiry but occurred inside the window: counts; outside: not.
- Two revenges logged for the same death: first valid settles, second finds
  nothing active (or a defined tie-break).
- Withdraw during claim lock refused; withdraw otherwise allowed.
- Replace an active pledge; amount overflow; negative or zero amount rejected.
- Duplicate sync messages idempotent (clientId).
- Old addon (no ledger) in the channel does not break anything.

## Open questions

All answered by the owner (questions.md section E): real gold yes; one claim per
pledge, and the amount can be raised; standing pledges expire after 30 days unless
the pledger says no expiry; nothing private, everyone sees who does not pay; durations
1h, 6h, 24h, until killed with a cap of 5 open. **Not yet built from those answers:**
the 30-day safety expiry (standing pledges now end at 90 days with the incidents) and
the cap of 5 open pledges per person.
