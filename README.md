# GoopKOS

A shared kill-on-sight list for **WoW Forever**. Flag a Horde player in game with
one keypress and they show up in everyone's addon, on a website, and in Discord.
Everyone on the list gets an orange `[KOS]` tag over their nameplate, so you
never have to read the list while you play.

On top of the list there is a small game: every enemy has a score against us, a
Threat level and a bounty, and getting revenge earns points and gold.

- **Website:** https://goop-kos.vercel.app
- **Setting up your own copy, or working on the code:** [docs/setup.md](docs/setup.md)
- **All the project notes:** [docs/](docs/README.md)

## Install

There are two ways to get GoopKOS. You only need one.

| | GoopKOS program | Just the addon |
| --- | --- | --- |
| **Pick it if** | you want it all done for you (best for most people) | you don't want another program on your computer |
| **Installing and updating the addon** | done for you | you copy the files yourself |
| **Sharing in game with friends who are online** | yes | yes |
| **Syncing with the website and Discord** | yes | no |

### Option 1: the GoopKOS program (recommended)

1. Open the website and press **Get the addon**.
2. Download GoopKOS for Windows or Mac and open the file. On Windows it installs
   itself; on a Mac, drag it to Applications.
3. It finds your WoW Forever folder and installs the addon. If it cannot find the
   folder, it asks you to choose it.
4. Start WoW. At character select, press **AddOns** and make sure **GoopKOS** is ticked.

When a newer addon is out, press **Update addon** in the program, then `/reload` in game.
Closing the window leaves GoopKOS syncing, with its icon by the clock; right-click the
icon to quit. Three switches in the window change that, start it with your computer, and
update the addon without asking.

If the download buttons are greyed out, the program has not been published yet:
use Option 2.

### Option 2: just the addon

1. On the website press **Get the addon**, then **Just the addon** and download `GoopKOS.zip`.
2. Unzip it so you end up with this folder:

   ```
   World of Warcraft\_forever_\Interface\AddOns\GoopKOS\
   ```

   If WoW does not list the addon at character select, try `_retail_\Interface\AddOns\` instead.
3. Start WoW and tick **GoopKOS** under AddOns.

**Updating:** download the new zip and unzip it over the old folder. Your list is
stored separately (in `WTF`) and is kept. The addon tells you in chat when a
newer version exists.

Without the program, your list still shares with every other GoopKOS user online
(see "Sharing" below). The program is what also carries it to the website and back.

## First steps in game

- Type **`/kos open`**, or click the skull on your minimap, to open the GoopKOS window.
- Target an enemy player and type **`/kos`** to add them. That is the whole thing.
- Type **`/kos help`** to see every command.

You can also bind keys: Esc → Options → Keybindings → AddOns → GoopKOS. There are
bindings for **Goop my target**, **Who can I goop?** (recent enemies),
**Got revenge on my target** and **Open the GoopKOS window**.

## The window

`/kos open` opens one window with six tabs:

| Tab | What it has |
| --- | --- |
| **Hit List** | Everyone on the list: class color, level, us/them score, Threat, Hated, bounty, last seen. Mouse wheel scrolls, the box filters by name, the chips narrow it (Wanted, Hunted, Hated, This week), and the column headings sort. Click someone for details. **Got revenge**, **Hunt**, **Pledge gold** and **Add** are the buttons. Double-click a row for their full profile |
| **Bounties** | The Most Wanted board (the five biggest bounties), the gold pledged on each, and the bar to pledge gold yourself |
| **Hunt** | Your hunt, what the crew is hunting, and a list to pick a target from |
| **Ledger** | Gold people owe you after you got someone, and gold you owe. Mark it sent or paid here |
| **Leaderboard** | Points and kills per player this month or all time, as characters, players (grouped by BattleTag) or the whole crew. Your rank, the month countdown, the most hated enemies and the latest paybacks |
| **Settings** | Switches for the nameplate tag, the death window, pop-up banners and sounds, the Revenge? prompt, chat lines from friends, sharing, and the minimap button |

## Commands

| Command | What it does |
| --- | --- |
| `/goopkos ...` | The same as `/kos ...`. Use it if another addon has taken `/kos` |
| `/kos open` | Opens or closes the window. `/kos bounties`, `/kos leaderboard`, `/kos settings`, `/kos hunts`, `/kos ledger` open it on that tab |
| `/kos` | Logs your current target as `ganked` |
| `/kos camped the flight path` | The same, with everything after `/kos` as the note |
| `/kos add Name [note]` | Logs someone by name without targeting them. For a two-word name, quote it: `/kos add "First Last" note` |
| `/kos recent` | A window of the last 8 enemy players you targeted, moused over or saw on a nameplate. Click one to log them |
| `/kos revenge [Name] [note]` (or `/kos got`) | You got them back. Target their body, or give a name |
| `/kos hunt [Name]` | Commit to hunting someone (your target by default). `/kos hunt stop` gives up, `/kos hunt hide` and `show` control the on-screen tracker |
| `/kos pledge Name 10g [1h\|6h\|24h\|standing]` | Put gold on someone's head. Amounts look like `10g`, `5s`, `1g50s` |
| `/kos profile [Name]` | A full page on an enemy or a player |
| `/kos list` | Prints who is on the list, Most Wanted first |
| `/kos score` | The payback leaderboard and the Most Wanted board |
| `/kos check [Name]` | Is someone on the list? Uses your target if you give no name |
| `/kos death` | Opens the "Who killed you?" window without dying, to try it |
| `/kos recap` | Who killed you, from the game's death recap |
| `/kos nearby [on\|off\|far\|near]` | Why a "KOS nearby" banner did or did not appear. `on`/`off` switch the game's enemy nameplates, `far` draws them out to 60 yards |
| `/kos badge up\|down\|left\|right\|above\|below\|reset` | Move the `[KOS]` tag on nameplates |
| `/kos plates on\|off` · `/kos sync on\|off` | The nameplate tag, and sharing with other GoopKOS users |
| `/kos status` | Your entries, faction, whether sharing is connected, and what the pop-ups depend on (settings, enemies seen, nameplates) |
| `/kos version` | The addon version you have |

## When you die

The **Who gooped you?** window opens by itself. Enemy players from the game's death
recap come first, already ticked and marked "hit you"; then enemies you saw in the
last three minutes. Tick everyone who got you and press **Log N killers**: each is
logged as a kill on you, and a gank by three makes all three wanted.

Two buttons tag how it happened. **Camped me** means they kept killing you (the time
you spent dead is added when you resurrect). **Quest / escort** means they sabotaged
a quest. Both make the enemy more dangerous on the list.

**You do not need enemy nameplates on for this.** The window is filled from the game's
death recap first, which lists every player who hit you whether or not you saw them.
Nameplates only add the enemies who were around you, as a second source.

If the recap names no player and the addon saw no enemy near you, there is nobody to
offer, so no window opens. It says so in chat (at most once every five minutes) and
you can log the killer by name with `/kos add Name`.

Everyone you log from one death is saved as one death, so the list can show who runs
together ("ganks with ...").

## When you get revenge

If someone on the list dies near you while you are in a fight, a **Revenge?** box
asks. Press **Got 'em!** to log it. It is never logged automatically, because a
groupmate or a guard may have done it. You can also use `/kos revenge`, the key
binding, or **Got revenge** in the window.

## The game

Every enemy has three things:

1. **us/them**: how many times one of us got them back, over how many times they got us.
   A new enemy who kills someone is **0/1**; when someone gets them back it is **1/1**.
   This never fades.
2. **Threat**: how dangerous they are right now. Each kill adds 1, and more for the
   scummy ones: **pouncing** on you when you were below 40% health, **sabotaging a quest**,
   and **camping** (killing the same person again and again, or you tag it). A repeat
   camper gets a bigger camp bonus each time. Threat fades over about two weeks, and
   halves when someone collects them. Tiers: Pest, Menace, Terror, Scourge.
3. **Hated**: how many of us they have wronged. Someone can be deeply hated and barely
   a threat. Tiers: Disliked, Despised, Loathed, Archenemy.

**Bounties are not for everyone.** The five enemies with the highest Threat are
**Most Wanted** and carry a bounty equal to their Threat (at least 5 points). Getting
one pays that to whoever logs it and halves their Threat. Getting anyone else pays a
flat **5 points**. Finishing a hunt you committed to pays **+3** on top.

**Gold pledges:** anyone can pledge gold on an enemy ("10g to whoever gets them").
Pledges add up into a pool. Whoever gets revenge is owed the pool and the pledger pays
by in-game mail, then marks it sent; the killer marks it paid. Your own pledge on
someone is void if you get them yourself. Addons cannot move gold, so this is an honor
system with a public record.

**Months and ranks:** points reset on the first of each month (UTC) and your rank
(Recruit, Scrapper, Hunter, Bounty Hunter, Nemesis, Legend) follows your points that
month. Lifetime totals stay on the All time view.

The exact numbers and where each came from are in [docs/rules-v1.md](docs/rules-v1.md).

The addon keeps 90 days of history, so in game the numbers are the last 90 days and
can differ slightly from the website's all-time view.

## Pop-ups, tags and tooltips

- A **`[KOS]` tag** floats above anyone on the list on their nameplate (`[KOS +7]` for
  the Most Wanted, showing the bounty). It works with the default nameplates and most
  nameplate addons. Enemy nameplates must be on (press **V**, or `/kos nearby on`),
  because the game only shows the addon people who have a nameplate, are targeted or
  are under your mouse.
- A **banner** with a sound appears when a Most Wanted enemy is nearby (pink), or anyone
  else on the list (cyan, can be switched off). Banners also announce bounties claimed,
  gold pledged to you or owed, and rank-ups.
- Mouse over an enemy player and the **tooltip** says whether they are on the list.
- Targeting someone on the list prints a chat line, once a minute per person.

## Sharing

The addon joins a private chat channel and shares new entries with other GoopKOS
users as they happen, and announces your last 30 days of entries at login. So an
entry made at 2am with nobody else online still reaches everyone the next time you
overlap with *anyone*, not only with whoever runs the GoopKOS program.

The channel is hidden from your chat. Turn sharing off in Settings or with
`/kos sync off` (needs a `/reload`).

## The website and Discord

The website lists everyone with their score, Threat, Hated and bounty, the Most Wanted
cards, and a Payback leaderboard. Until everyone runs the addon it also has
**+ Add to KOS** and a **Remove** button on each row. Both are open to anyone with the
link, by choice.

Entries added on the website or in Discord reach your game through the GoopKOS program,
which refreshes them every minute. Type **`/reload`** in game to load them.

In Discord:

- `/kos add name: ... why: ...` adds someone and credits whoever typed it (autocompletes
  from the list).
- `/kos check name: ...` tells you, privately, whether someone is on the list and what
  getting them is worth.
- If your group has connected the KOS channel, anyone can type names there, one per line
  or separated by commas (`Name - why` adds a note, `revenge Name` logs a revenge).
  A message the bot has used gets a ✅. A message with anything else in it is treated as chat.
- The website also runs as a Discord Activity.

## Troubleshooting

| Problem | What to try |
| --- | --- |
| GoopKOS is not listed at character select | The folder must be `...\_forever_\Interface\AddOns\GoopKOS\` and contain `GoopKOS.toc`. If it still does not appear, try `_retail_\Interface\AddOns\` |
| Nothing happens when I type `/kos`, or something else answers | Another addon may own `/kos`: type `/goopkos open` instead, or click the minimap skull. Otherwise check GoopKOS is ticked under AddOns and type `/reload`. `/kos version` should print a number |
| The window does not open | If something is broken the addon now says so in chat in red: send that line to Heat. `/kos status` shows the rest |
| No "Who killed you?" window when I died | It opens when the game's death recap names a player who hit you (nameplates not needed), or the addon saw an enemy player in the last three minutes. Check `/kos recap` right after dying to see what the game recorded, check Settings → "Open Who killed you? when I die", and note it is off in battlegrounds. `/kos death` opens it by hand, `/kos add Name` logs someone directly |
| I do not see `[KOS]` tags or banners | Press **V** to turn enemy nameplates on, or type `/kos nearby on`. `/kos nearby` explains what it sees for your target. Banners are off inside instances and battlegrounds |
| Entries from the website are missing | Type `/reload` after the GoopKOS program says the kill list changed. The program must be running or have run recently |
| Friends' entries are not arriving | `/kos status` should show it is connected to the sharing channel. Sharing needs you to be logged in at the same time as someone else, and `/kos sync on` |
| The list looks different from the website | The addon shows the last 90 days; the website shows everything |
| `/kos add Name` logged the wrong name | Two-word names need quotes: `/kos add "First Last"` |

## More

- Terms and privacy: linked at the bottom of the website.
- Bugs and ideas: open an issue on GitHub.
