import type { Action, AppState, Bridge, Setting } from "../src/state.ts";

const goop = (window as unknown as { goop: Bridge }).goop;
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
let state: AppState | null = null;

function ago(at: number): string {
  const min = Math.floor((Date.now() - at) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  return `at ${new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

/** 0.10 beats 0.9. */
const newer = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true }) > 0;

/** The one thing that matters right now, and the button for it if there is one. */
function headline(s: AppState): { title: string; detail: string; button?: [string, Action] } {
  const { installed, latest, busy, error } = s.addon;
  if (s.wowDir === null) return { title: "Starting up", detail: "Looking for WoW Forever." };
  if (s.wowDir === "") {
    return { title: "Where's WoW?", detail: "Choose your World of Warcraft folder to get started.", button: ["Choose folder", "chooseFolder"] };
  }
  if (busy) return { title: installed ? "Updating the addon" : "Installing the addon", detail: "This takes a few seconds." };
  if (error) return { title: "The addon didn't install", detail: error, button: ["Try again", "updateAddon"] };
  if (s.offline) return { title: "Can't reach the site", detail: "Check your internet. GoopKOS will keep trying." };
  if (!latest || !installed) return { title: "Starting up", detail: "Checking for updates." };
  if (newer(latest, installed)) {
    return { title: "Addon update ready", detail: `Version ${latest} is out. You have ${installed}.`, button: ["Update addon", "updateAddon"] };
  }
  return { title: "You're all set", detail: `The addon is up to date (${installed}).` };
}

function render(): void {
  if (!state) return;
  const s = state;
  const h = headline(s);
  el("title").textContent = h.title;
  el("detail").textContent = h.detail;
  const primary = el("primary");
  primary.hidden = !h.button;
  if (h.button) {
    primary.textContent = h.button[0];
    primary.dataset.run = h.button[1];
  }

  el("sync").textContent = s.sync.busy
    ? "Syncing..."
    : s.sync.error
      ? `Couldn't sync: ${s.sync.error}`
      : s.sync.at
        ? `${s.sync.entries} entries, synced ${ago(s.sync.at)}`
        : "Not synced yet";
  el<HTMLButtonElement>("syncBtn").disabled = s.sync.busy || !s.wowDir || s.offline;
  el("folder").textContent = s.wowDir || "Not chosen";
  el("folder").title = s.wowDir ?? "";
  for (const box of document.querySelectorAll<HTMLInputElement>("[data-set]")) {
    box.checked = s.settings[box.dataset.set as Setting];
  }
  el("note").textContent = s.note;
  el("version").textContent = `Version ${s.appVersion}`;
  const up = el("appUpdate");
  up.hidden = !s.appUpdate;
  if (s.appUpdate) up.textContent = s.appUpdate.ready ? `Restart to get ${s.appUpdate.version}` : `Get version ${s.appUpdate.version}`;
}

function show(s: AppState): void {
  state = s;
  render();
}

document.addEventListener("click", (e) => {
  const action = (e.target as HTMLElement).closest<HTMLElement>("[data-run]")?.dataset.run;
  if (action) goop.run(action as Action);
});
document.addEventListener("change", (e) => {
  const box = e.target as HTMLInputElement;
  if (box.dataset.set) goop.set(box.dataset.set as Setting, box.checked);
});

if (navigator.userAgent.includes("Mac")) document.documentElement.classList.add("mac");
goop.onState(show);
void goop.get().then(show);
setInterval(render, 30_000); // keeps "5 min ago" honest
