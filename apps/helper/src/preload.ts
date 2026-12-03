import { contextBridge, ipcRenderer } from "electron";
import type { AppState, Bridge } from "./state.ts";

const bridge: Bridge = {
  get: () => ipcRenderer.invoke("get"),
  onState: (fn) => void ipcRenderer.on("state", (_e, s: AppState) => fn(s)),
  run: (action) => ipcRenderer.send("run", action),
  set: (setting, on) => ipcRenderer.send("set", setting, on),
};
contextBridge.exposeInMainWorld("goop", bridge);
