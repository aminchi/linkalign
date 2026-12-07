// Radio discovery and HTTPS access for the desktop app (main process).
//   scan: Ubiquiti discovery (UDP 10001) on every IPv4 interface's broadcast address
//   http: one HTTP(S) request to a radio. Radios use self-signed certificates, so certificate
//         checks are skipped – which is why requests are limited to private, CGNAT and link-local IPs.
const dgram = require("dgram");
const os = require("os");
const net = require("net");
const http = require("http");
const https = require("https");

const PORT = 10001, PROBE = Buffer.from([1, 0, 0, 0]);

function broadcastAddresses() {
  const out = new Set(["255.255.255.255"]);
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) {
    if (a.family !== "IPv4" && a.family !== 4 || a.internal) continue;
    const ip = a.address.split(".").map(Number), m = a.netmask.split(".").map(Number);
    out.add(ip.map((o, i) => (o | (~m[i] & 255)) & 255).join("."));
  }
  return [...out];
}
const ownAddresses = () => new Set(Object.values(os.networkInterfaces()).flat().map(a => a && a.address));

function isLocalTarget(host) {
  if (net.isIP(host) !== 4) return false;
  const [a, b] = host.split(".").map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127) || a === 127;
}

function scan({ ms = 3000, targets = [] } = {}) {
  ms = Math.min(Math.max(+ms || 3000, 500), 15000);
  return new Promise(resolve => {
    const sock = dgram.createSocket({ type: "udp4", reuseAddr: true }), replies = [], own = ownAddresses();
    let closed = false; const timers = [];
    const finish = () => { if (closed) return; closed = true; timers.forEach(clearTimeout); try { sock.close(); } catch { } resolve({ replies }); };
    sock.on("error", finish);
    sock.on("message", (msg, rinfo) => {
      if (msg.length <= 4 || own.has(rinfo.address)) return; // our own probe echoed back
      replies.push({ ip: rinfo.address, data: msg.toString("base64") });
    });
    sock.bind(0, () => {
      sock.setBroadcast(true);
      const dests = [...broadcastAddresses(), ...targets.filter(t => isLocalTarget(t))];
      const send = () => { if (!closed) dests.forEach(d => { try { sock.send(PROBE, PORT, d, () => { }); } catch { } }); };
      send(); // UDP is lossy: probe three times
      timers.push(setTimeout(send, 400), setTimeout(send, 1200), setTimeout(finish, ms));
    });
  });
}

function request({ url, method = "GET", headers = {}, body = null }) {
  return new Promise(resolve => {
    let u; try { u = new URL(url); } catch { return resolve({ error: "bad URL" }); }
    if (!/^https?:$/.test(u.protocol)) return resolve({ error: "only http/https" });
    if (!isLocalTarget(u.hostname)) return resolve({ error: `${u.hostname} is not a local network address` });
    const lib = u.protocol === "https:" ? https : http;
    const req = lib.request(u, { method, headers, rejectUnauthorized: false, timeout: 8000 }, res => {
      const chunks = []; let size = 0;
      res.on("data", c => { size += c.length; if (size > 4e6) req.destroy(new Error("response too large")); else chunks.push(c); });
      res.on("end", () => {
        const h = {}; for (const [k, v] of Object.entries(res.headers)) if (k !== "set-cookie") h[k] = Array.isArray(v) ? v.join(", ") : v;
        resolve({ status: res.statusCode, headers: h, cookies: res.headers["set-cookie"] || [], body: Buffer.concat(chunks).toString("utf8") });
      });
    });
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.on("error", e => resolve({ error: e.message }));
    if (body != null) req.write(body);
    req.end();
  });
}

function register(ipcMain) {
  ipcMain.handle("net:scan", (_e, opts) => scan(opts || {}));
  ipcMain.handle("net:http", (_e, req) => request(req || {}));
}

module.exports = { register, scan, request, isLocalTarget };
