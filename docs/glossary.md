# Glossary

**Window / panel / dialog box.** What you called "dialog boxes". In WoW code
every on-screen thing is a **frame**; a movable window is a frame with a title,
a close X and a border. We say:
- **The GoopKOS window**: the main window (`GoopKOSMainWindow`), opened with
  `/kos open`, the minimap skull or a key binding. Has four **tabs**.
- **Tab**: a page in that window: Hit List, Bounties, Leaderboard, Settings
  (later: My Ledger / My Contracts).
- **"Who killed you?" window**: the death window (`GoopKOSRecentWindow`), also
  `/kos recent` ("Goop someone").
- **Revenge? prompt**: the small box that appears when someone on the list dies
  near you.
- **Minimap button**: the skull on the minimap.
- **Nameplate badge**: the orange `[KOS]` / `[KOS +N]` over enemy nameplates.
- **Toast / banner**: a short on-screen notice (planned for alerts).

**Incident.** One logged event about an enemy: kind `killed_me`, `ganked` or
`revenge`, with reporter, time, zone, note.

**Revenge.** An incident of kind `revenge`: one of us got them back. Pays the
bounty, never counts as a kill on us.

**Score (us/them).** Per enemy: `ours` (revenges) over `theirs` (all other
incidents).

**Bounty.** Points for getting an enemy back: `1 + theirs - ours`, minimum 1.
(Do not confuse with a **pledge**, which is gold.)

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

**Pledge** (planned). A gold promise on an enemy: "I'll pay X to whoever kills
them." **Timed** (expires after a duration) or **standing** (until claimed).

**Pool** (planned). All active pledges on one enemy added together.

**Ledger** (planned). The record of pledges and who owes whom; separate from
incidents so it cannot affect scores.

**Claim / "I'm on it"** (planned). A soft lock that tells everyone you are
hunting a target; expires after about an hour.

**Verified / manual / contested** (planned). Evidence level of a revenge.

**Season** (planned). A monthly scoring period; points reset, lifetime stays.

**Tombstone** (planned). A synced record that something was deleted/voided, kept
for a while so late-syncing clients also learn about it.

**Golden test vectors** (planned). A shared file of scenarios with expected
results, run by both the Lua and TypeScript tests so the two scorers cannot
drift apart.
