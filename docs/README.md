# GoopKOS docs

Working notes so nothing is lost between sessions. Start with **status.md**:
it says what is done, what is waiting on a person, and what to do next. The
project README (at the repo root) is for players: how to install and use GoopKOS.
**Open questions for you and the group: [questions.md](questions.md).**

| File | What it holds |
| --- | --- |
| [status.md](status.md) | Where the project stands right now: what is done, the latest code review, what is blocked on a person, known gaps |
| [setup.md](setup.md) | Hosting and developing: database, web app, addon releases, helper, watcher, Discord, running everything |
| [architecture.md](architecture.md) | How the pieces fit: addon, sync, watcher/helper, API, database, site, Discord. File map and data flow |
| [rules-v1.md](rules-v1.md) | **The rules as built**: Threat, Hated, Most Wanted, claims, payouts, with every number and where it came from |
| [roadmap.md](roadmap.md) | What is done (ticked) and everything still to build, in order, written to be filed as GitHub issues |
| [game-design.md](game-design.md) | The rivalry/bounty game: the full design, with the status of each part |
| [pledges.md](pledges.md) | Spec for the gold pledge system (timed and standing pledges, ledger, UI, data model). Addon side built; site, database and Discord not |
| [research-competitors.md](research-competitors.md) | What other WoW: Forever KOS and bounty addons do, and what we can learn |
| [questions.md](questions.md) | **Every open question in one list**, with my recommendation for each. Start here to answer things |
| [decisions.md](decisions.md) | Decisions already made |
| [testing.md](testing.md) | How to run and test everything, what the tests prove and do not, in-game checks still to do |
| [dev-notes.md](dev-notes.md) | Gotchas: WoW Forever limits, Windows/pnpm quirks, tool quirks, conventions |
| [glossary.md](glossary.md) | What things are called (window, tab, frame, incident, death id, pledge...) |

## Ground rules for this project

- **Production grade.** The owner wants this impressive: tested, deterministic,
  documented, safe to roll out. No corner cutting. When in doubt, write the test
  and the note.
- **Keep the Vercel app.** It is the connection to Discord and the public
  board. The in-game window is an addition, not a replacement.
- **Ask before outward-facing or hard-to-reverse actions** (database changes on
  the live Neon DB, deploys, pushing, posting to Discord).
- **Do not commit secrets.** `apps/web/.env` and `apps/watcher/.env` hold live
  database credentials and Discord tokens. They are gitignored. Never paste
  their contents into docs, commits, or chat.
