// Exposes the two network calls the page needs for radio discovery/connection.
// Everything runs in the main process (electron/net.cjs), which only talks to local addresses.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("linkalignNet", {
  scan: opts => ipcRenderer.invoke("net:scan", opts),
  http: req => ipcRenderer.invoke("net:http", req),
});
