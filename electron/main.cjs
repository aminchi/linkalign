// Desktop shell (Linux / Windows). The phone-only sensor features (compass, tilt)
// are unavailable on desktop; planning, dish calculator and the AI assistant work.
const { app, BrowserWindow, shell, session, ipcMain, nativeTheme } = require("electron");
// Linux: Chromium only uses speech-dispatcher (espeak-ng etc.) for speechSynthesis when asked to –
// without this the voice guide finds no voices and switches itself off
if (process.platform === "linux") app.commandLine.appendSwitch("enable-speech-dispatcher");
const path = require("path");
const radioNet = require("./net.cjs");

function createWindow() {
  const win = new BrowserWindow({
    width: 1100, height: 900, backgroundColor: nativeTheme.shouldUseDarkColors ? "#0e1116" : "#f3f5f8", /* matches the page theme before it loads */ title: "LinkAlign",
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: path.join(__dirname, "preload.cjs") },
  });
  win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  // open external links in the system browser, never inside the app
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith("file://")) { e.preventDefault(); shell.openExternal(url); } });
}

app.whenReady().then(() => {
  radioNet.register(ipcMain); // radio discovery + HTTPS to radios (see net.cjs)
  require("./gps.cjs").register({ ipcMain, session: session.defaultSession }); // USB GPS: serial port chooser + gpsd
  require("./piper.cjs").register(ipcMain); // natural Piper voices for the voice guide, if installed
  // allow only the permissions the app uses
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(["geolocation", "media"].includes(perm)));
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
