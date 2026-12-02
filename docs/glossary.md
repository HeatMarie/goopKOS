# Glossary

**Window / panel / dialog box.** What you called "dialog boxes". In WoW code
every on-screen thing is a **frame**; a movable window is a frame with a title,
a close X and a border. We say:
- **The GoopKOS window**: the main window (`GoopKOSMainWindow`), opened with
  `/kos open`, the minimap skull or a key binding. Has six **tabs**.
- **Tab**: a page in that window: Hit List, Bounties, Hunt, Ledger, Leaderboard, Settings.
- **Profile**: the page for one enemy or one player (`/kos profile`, or double-click a row).
- **"Who killed you?" window**: the death window (`GoopKOSRecentWindow`), also
  `/kos recent` ("Goop someone").
- **Revenge? prompt**: the small box that appears when someone on the list dies
  near you.
- **Minimap button**: the skull on the minimap.
- **Nameplate badge**: the orange `[KOS]` / `[KOS +N]` over enemy nameplates.
- **Toast / banner**: a short on-screen notice with a sound (`KOS.Toast`, `Alerts.lua`).

**Incident.** One logged event about an enemy: kind `killed_me`, `ganked` or
`revenge`, with reporter, time, zone, note.

**Revenge.** An incident of kind `revenge`: one of us got them back. Pays the
bounty, never counts as a kill on us.

**Score (us/them).** Per enemy: `ours` (revenges) over `theirs` (all other
incidents).

**Threat.** How dangerous an enemy is right now: rises with kills, pounces, camps and
sabotage, fades with time, halves when collected. Tiers: Pest, Menace, Terror, Scourge.

**Hated.** How many of us an enemy has wronged, separate from Threat. Tiers: Disliked,
Despised, Loathed, Archenemy.

**Most Wanted.** The five enemies with the highest Threat. Each carries a bounty.

**Bounty.** Points for getting an enemy back: for the Most Wanted, `max(5, round(Threat))`
and then their Threat halves; for anyone else a flat 5. (The old `1 + theirs - ours`
formula is gone. Do not confuse a bounty, which is points, with a **pledge**, which is gold.)

**Hunt.** "I'm on it": a commitment to one enemy, shared with the crew, with live
sightings and a +3 bonus for finishing it.

**Camp.** Killing the same person more than once close together, or a victim tagging
**Camped me**. Camps add to Threat and repeat camps double the bonus.

**Pounced.** An enemy first engaged you when your health was under 40%.

**Season (shown to players as "month").** One UTC calendar month; points reset, lifetime
totals stay. **Rank**: Recruit, Scrapper, Hunter, Bounty Hunter, Nemesis, Legend by month points.

**Death id.** A shared id on every incident logged from one death of yours; used
to show who runs together ("runs with" / "ganks with"). Scoring ignores it.

**Crew / runs with.** Other enemies logged in the same deaths as this one.

**Roster.** The list of everyone currently on the list with their score, bounty,
last seen and crew (`KOS:Roster()`).

**Avenger.** A person who logged revenges; the leaderboard ranks avengers by
points.

**Watcher / helper.** The programs that move data between the game's saved
file and the website. The watcher is for the owner; the helper is the friend
friendly packaged version.

**WebData.lua.** File the watcher writes so web/Discord adds reach the game.

**Peer sync.** The addon-to-addon sharing over the `goopkos` chat channel.

**Pledge.** A gold promise on an enemy: "I'll pay X to whoever kills
them." **Timed** (expires after a duration) or **standing** (until claimed).

**Pool.** All active pledges on one enemy added together.

**Ledger.** The record of pledges and who owes whom; separate from
incidents so it cannot affect scores.

**Verified / manual / contested** (planned). Evidence level of a revenge. The owner chose
trust plus disputes instead (roadmap slice 5).

**Tombstone** (planned). A synced record that something was deleted/voided, kept
for a while so late-syncing clients also learn about it.

**Golden test vectors.** A shared file of scenarios with expected
results, run by both the Lua and TypeScript tests so the two scorers cannot
drift apart.
