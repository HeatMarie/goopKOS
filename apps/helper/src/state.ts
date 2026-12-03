/** Everything the window shows. The main process owns it and sends it whole on every change. */
export interface AppState {
  appVersion: string;
  /** null: still looking. "": not found, the person has to choose. */
  wowDir: string | null;
  addon: { installed: string | null; latest: string | null; busy: boolean; error: string | null };
  sync: { at: number | null; entries: number | null; busy: boolean; error: string | null };
  offline: boolean;
  /** A newer version of this program. ready: downloaded, a restart installs it. */
  appUpdate: { version: string; ready: boolean } | null;
  settings: Record<Setting, boolean>;
  /** The last thing that happened. */
  note: string;
}

export type Setting = "autostart" | "keepRunning" | "autoUpdate";
export type Action = "updateAddon" | "sync" | "chooseFolder" | "openSite" | "updateApp";

export interface Bridge {
  get(): Promise<AppState>;
  onState(fn: (s: AppState) => void): void;
  run(action: Action): void;
  set(setting: Setting, on: boolean): void;
}
