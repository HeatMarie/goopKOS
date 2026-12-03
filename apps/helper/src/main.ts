import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, shell, Tray } from "electron";
import { autoUpdater } from "electron-updater";
import { configDir, loadConfig, saveConfig } from "./config.ts";
import { compareVersions, fetchRemoteConfig, installAddon, installedVersion, type RemoteConfig } from "./install.ts";
import { asInstall, findInstalls, type Install } from "./locate.ts";
import type { Action, AppState, Setting } from "./state.ts";
import { Syncer } from "./sync.ts";

const SITE = (process.env.GOOPKOS_SITE || "https://goop-kos.vercel.app").replace(/\/+$/, "");
const CHECK_MS = Number(process.env.GOOPKOS_UPDATE_MS) || 30 * 60_000; // between checks for a newer addon
const RETRY_MS = Number(process.env.GOOPKOS_RETRY_MS) || 30_000; // the same, while the site can't be reached
const WIN = process.platform === "win32";
const LOGIN = { args: ["--background"] }; // Windows: started with the computer, stay out of the way

app.setPath("userData", configDir());
if (WIN) app.setAppUserModelId("app.goopkos.desktop"); // notifications need it

const cfg = loadConfig();
let install: Install | null = null;
let remote: RemoteConfig | null = null;
let syncer: Syncer | null = null;
let win: BrowserWindow | null = null;
let tray: Tray | null = null; // kept here so it isn't garbage collected
let quitting = false;
let offered = ""; // the addon version we already showed a notification for
let checkTimer: NodeJS.Timeout | undefined;

const state: AppState = {
  appVersion: app.getVersion(),
  wowDir: null,
  addon: { installed: null, latest: null, busy: false, error: null },
  sync: { at: null, entries: null, busy: false, error: null },
  offline: false,
  appUpdate: null,
  settings: { autostart: false, keepRunning: cfg.mode !== "once", autoUpdate: cfg.autoUpdate === true },
  note: "",
};

function push(): void {
  state.addon.installed = install && installedVersion(install.addons);
  if (syncer) Object.assign(state.sync, syncer.status);
  win?.webContents.send("state", state);
}

function note(text: string): void {
  state.note = text;
  push();
}

// ---- the addon and the sync ------------------------------------------------

const addonIsOld = () =>
  !!remote && !!state.addon.installed && compareVersions(remote.addonVersion, state.addon.installed) > 0;

async function updateAddon(): Promise<void> {
  if (!install || !remote || state.addon.busy) return;
  state.addon.busy = true;
  state.addon.error = null;
  push();
  try {
    const result = await installAddon(SITE, remote, install.addons);
    const v = installedVersion(install.addons);
    if (result === "installed") note(`Addon ${v} installed. Start WoW and tick GoopKOS under AddOns.`);
    if (result === "updated") note(`Addon updated to ${v}. Type /reload in game to use it.`);
  } catch (err) {
    state.addon.error = err instanceof Error ? err.message : String(err);
  }
  state.addon.busy = false;
  push();
}

async function syncNow(): Promise<void> {
  if (!syncer || state.sync.busy) return;
  state.sync.busy = true;
  push();
  const current = syncer;
  await current.once();
  if (syncer !== current) return; // replaced meanwhile: the new one reports for itself
  state.sync.busy = false;
  push();
}

/** Asks the site for the newest version, then installs, updates or offers it. */
async function check(): Promise<void> {
  clearTimeout(checkTimer);
  try {
    const fresh = await fetchRemoteConfig(SITE);
    const newKey = fresh.apiKey !== remote?.apiKey;
    remote = fresh;
    state.addon.latest = fresh.addonVersion;
    state.offline = false;
    push();
    if (install) {
      if (!state.addon.installed || (state.settings.autoUpdate && addonIsOld())) {
        await updateAddon();
      } else if (addonIsOld() && offered !== fresh.addonVersion) {
        offered = fresh.addonVersion;
        if (!win?.isFocused()) {
          const n = new Notification({ title: "Addon update ready", body: `GoopKOS ${fresh.addonVersion} is out. Click to update.` });
          n.on("click", showWindow);
          n.show();
        }
      }
      if (newKey || !syncer) {
        syncer?.stop();
        syncer = new Syncer(SITE, fresh.apiKey, install, note, push);
        syncer.startWatching();
        state.sync.busy = false; // a round by the old one must not hold this one up
        void syncNow();
      }
    }
  } catch {
    state.offline = true;
    push();
  }
  clearTimeout(checkTimer);
  checkTimer = setTimeout(() => void check(), state.offline ? RETRY_MS : CHECK_MS);
}

function useInstall(found: Install | null): void {
  install = found;
  state.wowDir = found?.gameDir ?? "";
  state.addon.error = null;
  syncer?.stop();
  syncer = null;
  state.sync.busy = false;
  if (found) {
    cfg.wowDir = found.gameDir;
    saveConfig(cfg);
  }
  push();
  void check();
}

function findWow(): Install | null {
  const saved = cfg.wowDir ? asInstall(cfg.wowDir) : null;
  if (saved) return saved;
  const found = findInstalls();
  return found.find((f) => /_forever_$/i.test(f.gameDir)) ?? found[0] ?? null;
}

async function chooseFolder(): Promise<void> {
  const opts = { title: "Choose your World of Warcraft folder", properties: ["openDirectory" as const], defaultPath: install?.gameDir };
  const picked = await (win ? dialog.showOpenDialog(win, opts) : dialog.showOpenDialog(opts));
  if (picked.canceled || !picked.filePaths[0]) return;
  const found = asInstall(picked.filePaths[0]);
  if (found) return useInstall(found);
  dialog.showErrorBox(
    "That isn't a WoW folder",
    "Choose the World of Warcraft folder, the one with _forever_ inside it. If it is the right one, start WoW once first.",
  );
}

// ---- starting with the computer --------------------------------------------

/** Versions before 0.3 were a console program with their own startup entry. */
function removeOldAutostart(): void {
  if (cfg.autostart === undefined) return;
  try {
    if (WIN) {
      const key = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
      execFileSync("reg", ["delete", key, "/v", "GoopKOS Helper", "/f"], { windowsHide: true, stdio: "ignore" });
    } else {
      rmSync(join(homedir(), "Library", "LaunchAgents", "com.goopkos.helper.plist"), { force: true });
    }
  } catch {
    /* it was never on */
  }
  if (cfg.autostart && app.isPackaged) app.setLoginItemSettings({ openAtLogin: true, ...LOGIN });
  delete cfg.autostart;
  saveConfig(cfg);
}

// ---- this program's own updates --------------------------------------------

function watchForAppUpdates(): void {
  if (!app.isPackaged) return;
  // A Mac only lets signed programs replace themselves, so there we link to the download.
  autoUpdater.autoDownload = WIN;
  autoUpdater.on(WIN ? "update-downloaded" : "update-available", ({ version }: { version: string }) => {
    state.appUpdate = { version, ready: WIN };
    push();
  });
  autoUpdater.on("error", () => {}); // offline, or no release yet: the next check gets it
  const look = () => void autoUpdater.checkForUpdates().catch(() => {});
  look();
  setInterval(look, 4 * 60 * 60_000);
}

// ---- window, tray and buttons ----------------------------------------------

function showWindow(): void {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    return;
  }
  win = new BrowserWindow({
    width: 460,
    height: 720,
    useContentSize: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    title: "GoopKOS",
    icon: join(__dirname, "icon.png"),
    backgroundColor: "#07061a",
    titleBarStyle: "hidden",
    titleBarOverlay: WIN ? { color: "#00000000", symbolColor: "#f3f0ff", height: 36 } : false,
    webPreferences: { preload: join(__dirname, "preload.js"), sandbox: true },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.once("ready-to-show", () => win?.show());
  win.on("close", (e) => {
    if (quitting || !state.settings.keepRunning) return;
    e.preventDefault();
    win?.hide();
  });
  win.on("closed", () => {
    win = null;
    if (!state.settings.keepRunning) app.quit();
  });
  void win.loadFile(join(__dirname, "index.html"));
}

function createTray(): void {
  const size = WIN ? 32 : 18;
  tray = new Tray(nativeImage.createFromPath(join(__dirname, "icon.png")).resize({ width: size, height: size, quality: "best" }));
  tray.setToolTip("GoopKOS");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Open GoopKOS", click: showWindow },
      { label: "Sync now", click: () => void syncNow() },
      { type: "separator" },
      { label: "Quit", click: () => app.quit() },
    ]),
  );
  if (WIN) tray.on("click", showWindow);
}

const actions: Record<Action, () => unknown> = {
  updateAddon,
  sync: syncNow,
  chooseFolder,
  openSite: () => shell.openExternal(SITE),
  updateApp: () => (state.appUpdate?.ready ? autoUpdater.quitAndInstall(true, true) : shell.openExternal(SITE)),
};

function setSetting(name: Setting, on: boolean): void {
  if (!Object.hasOwn(state.settings, name)) return;
  state.settings[name] = on;
  if (name === "autostart" && app.isPackaged) app.setLoginItemSettings({ openAtLogin: on, ...LOGIN });
  cfg.mode = state.settings.keepRunning ? "background" : "once";
  cfg.autoUpdate = state.settings.autoUpdate;
  saveConfig(cfg);
  push();
  if (name === "autoUpdate" && on && addonIsOld()) void updateAddon();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", showWindow);
  app.on("activate", showWindow);
  app.on("before-quit", () => {
    quitting = true;
  });
  app.on("window-all-closed", () => {}); // the tray keeps it alive; "closed" above quits when it should
  ipcMain.handle("get", () => state);
  ipcMain.on("run", (_e, action: Action) => {
    if (Object.hasOwn(actions, action)) void actions[action]();
  });
  ipcMain.on("set", (_e, name: Setting, on: boolean) => setSetting(name, on === true));

  void app.whenReady().then(() => {
    Menu.setApplicationMenu(WIN ? null : Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }]));
    removeOldAutostart();
    const login = app.getLoginItemSettings(WIN ? LOGIN : undefined);
    state.settings.autostart = login.openAtLogin;
    createTray();
    if (!process.argv.includes("--background") && !login.wasOpenedAtLogin) showWindow();
    // Looking for the game can take a second; let the window draw first.
    setTimeout(() => useInstall(findWow()), 300);
    watchForAppUpdates();
  });
}
