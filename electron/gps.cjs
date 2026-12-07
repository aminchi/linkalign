// USB GPS support for the desktop app (main process).
//  - Web Serial: the page reads the GPS itself (navigator.serial). Electron has no built-in port chooser,
//    so the port list is sent to the page, which shows its own list and answers with the chosen port.
//  - gpsd: if the gpsd daemon is running (Linux), its JSON stream on 127.0.0.1:2947 is forwarded to the page.
const net = require("net");

function register({ ipcMain, session }) {
  // ---- Web Serial: port chooser + permissions (serial only, only for the app's own page)
  const ownPage = origin => !origin || origin === "file://" || origin.startsWith("file:");
  session.on("select-serial-port", (event, portList, webContents, callback) => {
    event.preventDefault();
    const ports = portList.map(p => ({ portId: p.portId, portName: p.portName, displayName: p.displayName,
      vendorId: p.vendorId, productId: p.productId, serialNumber: p.serialNumber }));
    let answered = false;
    const answer = (_e, id) => { if (answered) return; answered = true; callback(ports.some(p => p.portId === id) ? id : ""); };
    ipcMain.once("serial:chosen", answer);
    setTimeout(() => { ipcMain.removeListener("serial:chosen", answer); answer(null, ""); }, 120000);
    webContents.send("serial:choose", ports);
  });
  // serial only for the app's own page; every other permission check keeps Electron's default (allowed)
  session.setPermissionCheckHandler((_wc, permission, origin) => permission === "serial" ? ownPage(origin) : true);
  session.setDevicePermissionHandler(d => d.deviceType === "serial" && ownPage(d.origin));

  // ---- gpsd client
  const clients = new Map(); // webContents id -> socket
  ipcMain.handle("gpsd:start", event => new Promise(resolve => {
    const wc = event.sender, old = clients.get(wc.id); if (old) old.destroy();
    const sock = net.connect({ host: "127.0.0.1", port: 2947 });
    let buf = "", ok = false;
    const fail = msg => { if (!ok) resolve({ error: msg }); };
    sock.setTimeout(3000, () => { if (!ok) { sock.destroy(); fail("gpsd did not answer on port 2947"); } });
    sock.on("error", e => { fail(e.code === "ECONNREFUSED" ? "gpsd is not running" : e.message); clients.delete(wc.id); });
    sock.on("connect", () => sock.write('?WATCH={"enable":true,"json":true};\n'));
    sock.on("data", chunk => {
      buf += chunk; let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        let msg; try { msg = JSON.parse(line); } catch { continue; }
        if (msg.class === "VERSION" && !ok) { ok = true; sock.setTimeout(0); clients.set(wc.id, sock); resolve({ ok: true, version: msg.release }); }
        if (["TPV", "SKY", "DEVICES"].includes(msg.class) && !wc.isDestroyed()) wc.send("gpsd:data", msg);
      }
      if (buf.length > 1e6) buf = "";
    });
    sock.on("close", () => { if (clients.get(wc.id) === sock) { clients.delete(wc.id); if (!wc.isDestroyed()) wc.send("gpsd:data", { class: "CLOSED" }); } });
  }));
  ipcMain.handle("gpsd:stop", event => { const s = clients.get(event.sender.id); if (s) { s.write('?WATCH={"enable":false};\n'); s.destroy(); clients.delete(event.sender.id); } return true; });
}

module.exports = { register };
