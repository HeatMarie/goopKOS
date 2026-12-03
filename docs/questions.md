# Open questions

**The one place for every open question.** Tick a box and write the answer
under it when decided, then move the decision to [decisions.md](decisions.md).
Each question has my recommendation so you can just say "go with yours".

Last updated: 2026-12-02. **A to E were answered by the owner and are recorded in
[rules-v1.md](rules-v1.md) (built) and [roadmap.md](roadmap.md) (what is left to build).**
Only the follow-ups below (N1 to N7), and section F, are still open. Nothing built
since 12-01 has needed a new answer; the placeholder rank thresholds (N5) are the next
numbers to settle.

Legend: **[blocks]** = needed before that part can be built. Design docs:
[game-design.md](game-design.md) sections 2.9 to 2.11, [pledges.md](pledges.md).

---

## NEW: follow-up questions (from your answers)

Small things your answers raised. Each has my recommendation. They do not block
the slices already built.

- [ ] **N1. Our own camping.** You said "if we camp someone, especially a Horde
  that's been known to camp, we get a bigger bonus ;)". Which do you mean?
  (a) killing the *same* enemy again and again pays more each time;
  (b) killing a **known camper** (one with camps on record) pays a bonus on top of
  their bounty; (c) both.
  Recommendation: (b), +50% on the payout for collecting someone who has camped us
  (it rewards getting the right people, and cannot be farmed by killing one
  person over and over).
  Answer:

- [ ] **N2. Spendable points.** Can your balance go negative? Can people give
  points to each other ("if someone wants to give me their points")? Is there a
  starting balance?
  Recommendation: never below zero, gifts allowed, everyone starts at 0, a gift
  can never be taken back.
  Answer:

- [ ] **N3. Hate marks.** Besides the automatic Hated number, a one-tap "I hate
  this one" on someone (your bad-day case). How much, and can you undo it?
  Recommendation: +4 hated per person who marks them, one mark per person per
  enemy, undo any time, and it clears when that person gets them back.
  Answer:

- [ ] **N4. Disputes: who votes and how long?** "He didn't kill" starts a vote.
  Everyone online, or everyone who is in the group? How long is it open, and what
  if it is a tie?
  Recommendation: any member can vote, open 24 hours, a tie counts as "real", and
  the killer's own addon-collected evidence (the Revenge? prompt saw the body)
  counts as proof.
  Answer:

- [ ] **N5. Ranks.** "Ranks we give to people for the amount of kills they do." Names
  and thresholds? (Warlords Forever uses Recruit, Blood Soldier, Warmaster,
  Battle Lord, Warlord, High Warlord at 0, 500, 2000, 4000, 7500, 25000 kills.)
  Recommendation: your own set with lower numbers, e.g. Tracker 0, Hunter 25,
  Marshal 100, Warden 250, Reaper 500, Legend 1000 kills.
  Answer:

- [ ] **N6. Tier names.** I picked Threat: Pest, Menace, Terror, Scourge and
  Hated: Disliked, Despised, Loathed, Archenemy. Fine, or change?
  Answer:

- [ ] **N7. Display name.** Fallback is the BattleTag; you can pick a different
  name. Should that name be unique, and can it change? Do you want your BattleTag
  hidden everywhere on the public site?
  Recommendation: unique, changeable any time, and the site shows only the chosen
  name (or the part before `#`).
  Answer:

---

## A. Threat and bounties (ask the group first) [blocks]

Context: us/them stays visible for everyone. A **Threat level** goes up and down
and feeds the bounty. Only some enemies have a bounty. See game-design.md 2.11.

- [x] **A1. Is Threat where the doubling happens, with the bounty just reading
  from it?** (I assumed yes.)
  Recommendation: yes.
  Answer: Yes

- [x] **A2. How many Horde carry an automatic bounty (the "top X"), and what is
  the minimum threat to qualify?**
  Recommendation: top 5, with a floor so a quiet server has none.
  Answer: Top 5 (we currently have around 200 on our list. I don't think it's quiet lol)

- [x] **A3. When a bounty is claimed, what happens to the target's threat?**
  Options: halve it / reset to zero / subtract the bounty value.
  Recommendation: halve it (a real menace drops off the board but can climb
  back).
  Answer: yeah halve it is good. 

- [x] **A4. How fast does threat fade on its own?** (Half-life.)
  Recommendation: 14 days.
  Answer: 14 days is good. UNLESS it was a camped situation. If a person was camped it takes longer to decrease I would say 30 days. Sometimes you don't see the same character for 14 days. 

- [x] **A5. Who can place a bounty on someone who is not in the top X? Does it
  cost points?**
  Options: anyone / officers only; free / costs the poster points.
  Recommendation: anyone, free, limited to a few open at a time.
  Answer: anyone, free, and cost initial is free, but they can add cost in gold or their own points.

- [x] **A6. Points for killing someone who has no bounty?**
  Options: nothing / a small flat amount.
  Recommendation: a small flat amount (1) so every revenge still counts.
  Answer: flat amount I'd say 5 points. Sometimes like on days when you get camped, if it's red it's dead. you know? 

- [x] **A7. What do we call it?** Threat / Hated / Heat / Menace. Optional tier
  names such as Nuisance, Menace, Terror, Nemesis.
  Recommendation: "Threat" in the code, with tier names for flavor.
  Answer: I think we should have both Threat AND Hated. Like someone might just be hated because they messed with me on a bad dead. But their threat super low. Make sense? There should be a tiered system for each. I'll let you pick names, just make sure they make sense. We can always change them later. 

## B. Offenses and weights [blocks]

Decided already: camp, quest sabotage and pounced ship first; pounced means
your health was **below 40%** when they first engaged, and lower is worse; a
long camp raises the bounty even with no extra kills; repeat camps double.

- [x] **B1. Cap on the doubling, and does it ever reset?**
  Recommendation: cap at 5 doublings, reset after 30 days with no camp.
  Answer: cap at 5, and reset after 60 days.

- [x] **B2. Does the doubling apply to the camp bonus only, or the whole
  bounty?** (I assumed the camp bonus only.)
  Recommendation: camp bonus only.
  Answer: camp bonus only. 

- [x] **B3. What counts as a camp?**
  Recommendation: about 10 minutes is a camp, 30 minutes is a long camp with a
  bigger base bonus.
  Answer: frankly, if you kill me more than once it's a camp. But the longer they camp the bigger the threat. Now if we camp someone specially a horde that's been known to camp. Yeah we get a bigger bonus too ;)

- [x] **B4. Do plain kills count less as the pile grows** (so 37 plain kills do
  not outrank a real offender)? What thresholds?
  Recommendation: kills 1 to 5 count full, 6 to 15 count half, 16 and up count a
  quarter.
  Answer: A kill is a kill. They earn it. We don't need to decrease it. 

- [x] **B5. Pounced steps by your health at first hit.**
  Recommendation: 30 to 39% = +1, 20 to 29% = +2, 10 to 19% = +3, under 10% = +4.
  Answer: those recommendation numbers look good.

- [x] **B6. Weight of quest or escort sabotage** (manual one-click tag only).
  Recommendation: large, about the same as a long camp.
  Answer: agree with your recommendation.

## C. Who is on the leaderboard (account identity) [blocks]

We confirmed `BNGetInfo()` works on Forever, so identifying a person by
Battle.net account is possible.

- [x] **C1. How do we show people publicly?**
  Options: full BattleTag / only the part before the `#` / a name each person
  picks in Settings.
  Recommendation: the part before `#`, overridable in Settings (also the
  fallback if the game ever refuses to give it).
  Answer: I think fallback is the BattleTag, but we should allow them to pick a name if they want. Because maybe Hunter wants to be be called William Nye the Hunter guy. Who knows. And since this is with just friends it doesn't matter. But we want to tabs for characters, and another for players. 

- [x] **C2. Points to the account only, or account with the character shown?**
  Recommendation: account on the board, character shown in detail.
  Answer: Accounts with Characters shown and the points each character has earned.

- [x] **C3. Merge old character-only history into accounts with an alias list?**
  Recommendation: yes, a small list the owner maintains.
  Answer: sure?

## D. Seasons, verification, officers

- [x] **D1. Monthly seasons?** Season points reset, lifetime totals stay.
  Recommendation: yes.
  Answer: yes.

- [x] **D2. Points spendable (e.g. to post bounties) or a pure score?**
  Recommendation: pure score at first.
  Answer: spendable. Lets make it fun. Because like if someone wants to give me their points ;) I'm all about it. Gotta gamble a little. 

- [x] **D3. How strict is verification of a kill?**
  Recommendation: a kill the addon saw (verified) pays full, one typed in by
  hand pays half and shows an asterisk.
  Answer: No need. It's trust based. HOWEVER, we should be able to be like he didn't kill. and then let everyone vote if the kill was real or not. If there is proof (that we can get on our own) that the kill was real, half of the points of the people who said it wasn't real goes to the person who did the kill. HOWEVER, if the person was caught in a lie... Half the points of that person gets put in the pot for the bounty on the person who actually kills him. 

- [x] **D4. Real stakes, such as a gold prize for the monthly winner, or
  bragging rights only?**
  Answer: Just bragging rights for now. We will add real prizes later. Or can do that on our own until a later date.

- [x] **D5. Who are the officers who can void a kill or clear a flagged one?**
  Answer: anyone can. We really wont have officers. Just the ranks we give to people for the amount of kills they do. 

## E. Gold pledges (later, see pledges.md)

- [x] **E1. Real gold in the game at all?** If no, skip all of section E.
  Answer: Real Gold in the game, yes.

- [x] **E2. One claim per pledge, or recurring?**
  Recommendation: one claim.
  Answer: One claim per pledge until bounty is complete. HOWEVER, the amount of the pledge can be increased.

- [x] **E3. Standing pledge: safety expiry (30 days) or none?**
  Recommendation: 30 days.
  Answer: Standard 30 days, UNLESS the player states they don't it want it to expire.

- [x] **E4. Public pledge reputation (paid / unpaid) or private?**
  Recommendation: public, since it is what keeps an honor system honest.
  Answer: nothing is private is here. We will all know who doesn't pay their tab.

- [x] **E5. Durations offered, minimum amount, cap on open pledges per person.**
  Recommendation: 1 hour, 6 hours, 24 hours, until killed; cap 5 open.
  Answer: I like your recommendations.

---

## F. Things to try in game (they decide what is possible)

These are not group questions. They are quick experiments, and I can help build a
read-only `/kos probe` command that runs them and prints the results, if you
want.

- [ ] **F1. Honor-kill events.** Do `CHAT_MSG_COMBAT_HONOR_GAIN`, `PARTY_KILL`
  and `PLAYER_PVP_KILLS_CHANGED` fire for you after a kill? If yes, kills can
  be auto-verified.
- [ ] **F2. Death recap.** Does it give event timestamps and health on Forever?
  That tells us whether a player hit came after a mob fight (for "pounced").
  If not, we use our own health snapshot when an enemy first appears.
- [ ] **F3. Ghost visibility.** Can you see enemy nameplates near your corpse
  while dead? Decides whether we can know who was camping you, not just how
  long you were dead.
- [ ] **F4. Mailbox.** Can the addon read who sent gold and how much when you
  open the mailbox? That would let it suggest "mark as paid".
- [ ] **F5. The window and the new tabs.** Open it (`/kos open`), try every tab (Hit
  List, Bounties, Hunt, Ledger, Leaderboard, Settings), the minimap skull and the
  settings. Report anything overlapping or ugly, with a screenshot.
- [x] BattleTag: `BNGetInfo()` works. Done.

## G. Things only you can do (not questions)

See [status.md](status.md): run `pnpm db:apply`, restart `pnpm watch`, deploy,
commit, and try the window in game.
