// Exposes the two network calls the page needs for radio discovery/connection.
// Everything runs in the main process (electron/net.cjs), which only talks to local addresses.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("linkalignNet", {
  scan: opts => ipcRenderer.invoke("net:scan", opts),
  http: req => ipcRenderer.invoke("net:http", req),
});

// Natural voices (Piper TTS, if installed) – see electron/piper.cjs
contextBridge.exposeInMainWorld("linkalignPiper", {
  voices: () => ipcRenderer.invoke("piper:voices"),
  speak: req => ipcRenderer.invoke("piper:speak", req),
});

// USB GPS: serial port chooser (Web Serial) and gpsd stream – see electron/gps.cjs
contextBridge.exposeInMainWorld("linkalignGps", {
  onChoosePort: cb => { ipcRenderer.removeAllListeners("serial:choose"); ipcRenderer.on("serial:choose", (_e, ports) => cb(ports)); },
  choosePort: portId => ipcRenderer.send("serial:chosen", portId || ""),
  gpsdStart: () => ipcRenderer.invoke("gpsd:start"),
  gpsdStop: () => ipcRenderer.invoke("gpsd:stop"),
  onGpsd: cb => { ipcRenderer.removeAllListeners("gpsd:data"); ipcRenderer.on("gpsd:data", (_e, msg) => cb(msg)); },
});
