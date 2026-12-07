// Find Ubiquiti radios on the local network and read live link status from them.
//
// Discovery: Ubiquiti discovery protocol (UDP port 10001). A 4-byte probe is broadcast and every
// Ubiquiti device on the segment answers with TLV records (MAC, IP, model, firmware, SSID…).
// Connect: logs in to the radio's airOS web API (airOS 8: /api/auth, airOS 6: /login.cgi)
// and polls /status.cgi for signal, chain RSSI, noise floor, capacity…
//
// Browsers can't send UDP or accept the radios' self-signed HTTPS certificates, so the raw
// network access lives in the native shells:
//   desktop (Electron): electron/preload.cjs → window.linkalignNet → ipc in electron/main.cjs
//   Android:            the RadioNet Capacitor plugin (android/.../RadioNetPlugin.java)
// Both only talk to private / CGNAT / link-local addresses.

import { Capacitor, registerPlugin } from "@capacitor/core";

const NativeNet = registerPlugin("RadioNet");
export const backend = window.linkalignNet ? "desktop" : Capacitor.getPlatform() === "android" ? "android" : null;
const api = backend === "desktop" ? window.linkalignNet : NativeNet;

const b64ToBytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// ---------------------------------------------------------------- discovery
const hex = b => [...b].map(x => x.toString(16).padStart(2, "0")).join(":");
const ascii = b => new TextDecoder().decode(b).replace(/\0+$/, "");
const WMODE = { 1: "auto", 2: "adhoc", 3: "station", 4: "access point", 5: "repeater", 6: "secondary", 7: "monitor", 8: "mesh" };

export function parseDiscovery(bytes, fromIp) {
  if (bytes.length < 4 || bytes[0] !== 1) return null;
  const end = Math.min(bytes.length, 4 + ((bytes[2] << 8) | bytes[3]));
  const d = { ip: fromIp, ips: [] };
  for (let p = 4; p + 3 <= end;) {
    const t = bytes[p], len = (bytes[p + 1] << 8) | bytes[p + 2], v = bytes.subarray(p + 3, p + 3 + len);
    p += 3 + len;
    switch (t) {
      case 0x01: d.mac = hex(v); break;
      case 0x02: if (len >= 10) { d.mac ||= hex(v.subarray(0, 6)); d.ips.push([...v.subarray(6, 10)].join(".")); } break;
      case 0x03: d.firmware = ascii(v); break;
      case 0x0a: if (len >= 4) d.uptime = ((v[0] << 24) | (v[1] << 16) | (v[2] << 8) | v[3]) >>> 0; break;
      case 0x0b: d.hostname = ascii(v); break;
      case 0x0c: d.platform = ascii(v); break;
      case 0x0d: d.essid = ascii(v); break;
      case 0x0e: d.wmode = WMODE[v[0]] || String(v[0]); break;
      case 0x14: d.model = ascii(v); break;
      case 0x15: d.modelShort = ascii(v); break;
      case 0x16: d.version = ascii(v); break;
      case 0x17: d.defaultConfig = !!v[0]; break;
    }
  }
  d.model ||= d.platform || d.modelShort || "Ubiquiti device";
  if (!d.ip) d.ip = d.ips[0];
  return d;
}

/** Broadcast a discovery probe (plus unicast probes to `targets`) and collect answers. */
export async function scan({ ms = 3000, targets = [] } = {}) {
  if (!backend) throw new Error("network scanning needs the desktop or Android app");
  const { replies } = await api.scan({ ms, targets });
  const seen = new Map();
  for (const r of replies) {
    const d = parseDiscovery(b64ToBytes(r.data), r.ip); if (!d) continue;
    const key = d.mac || d.ip;
    if (!seen.has(key)) seen.set(key, d);
  }
  return [...seen.values()].sort((a, b) => ipNum(a.ip) - ipNum(b.ip));
}
const ipNum = ip => (ip || "").split(".").reduce((n, o) => n * 256 + (+o || 0), 0);

// ---------------------------------------------------------------- HTTP with a small cookie jar
async function request(url, { method = "GET", headers = {}, body = null } = {}) {
  if (!backend) throw new Error("connecting to radios needs the desktop or Android app");
  const r = await api.http({ url, method, headers, body });
  if (r.error) throw new Error(r.error);
  return r; // { status, headers: {lowercase: string}, cookies: [set-cookie…], body }
}

// ---------------------------------------------------------------- airOS session
export class AirOS {
  #cred = null; // kept in memory only, to reach the far-end radio with the same login
  constructor(host) { this.host = host; this.base = `https://${host}`; this.jar = {}; this.csrf = null; this.version = null; }

  #headers(extra = {}) {
    const h = { ...extra };
    const c = Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join("; "); if (c) h.Cookie = c;
    if (this.csrf) h["X-CSRF-ID"] = this.csrf;
    return h;
  }
  #keep(r) {
    for (const sc of r.cookies || []) { const [kv] = sc.split(";"), i = kv.indexOf("="); if (i > 0) this.jar[kv.slice(0, i).trim()] = kv.slice(i + 1).trim(); }
    if (r.headers["x-csrf-id"]) this.csrf = r.headers["x-csrf-id"];
  }
  async #req(path, opt = {}) { const r = await request(this.base + path, { ...opt, headers: this.#headers(opt.headers) }); this.#keep(r); return r; }

  async login(username, password) {
    try { await this.#req("/"); } catch (e) { throw new Error(`cannot reach ${this.host} over HTTPS (${e.message})`); }
    // airOS 8.x
    const form = `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;
    let r = await this.#req("/api/auth", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form });
    if (r.status === 200) { this.version = 8; this.#cred = { username, password }; return this; }
    if (r.status === 401 || r.status === 403) throw new Error("wrong username or password");
    // airOS 6.x
    await this.#req("/login.cgi");
    const bnd = "----linkalign" + Math.random().toString(36).slice(2);
    const part = (k, v) => `--${bnd}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`;
    r = await this.#req("/login.cgi", { method: "POST", headers: { "Content-Type": `multipart/form-data; boundary=${bnd}` }, body: part("uri", "/status.cgi") + part("username", username) + part("password", password) + `--${bnd}--\r\n` });
    const s = await this.#req("/status.cgi");
    if (s.status === 200 && s.body.trim().startsWith("{")) { this.version = 6; this.#cred = { username, password }; return this; }
    if (r.status === 404) throw new Error("this device has no airOS login (airFiber/LTU/UISP firmware?) – use Open web UI");
    throw new Error("login failed – check username and password");
  }

  async status() {
    const r = await this.#req("/status.cgi");
    if (r.status === 401 || r.status === 403 || (r.status >= 300 && r.status < 400)) throw new Error("session expired");
    if (r.status !== 200) throw new Error("status.cgi HTTP " + r.status);
    const s = JSON.parse(r.body);
    if (this.version === 6 && !s.wireless?.sta) { try { const t = await this.#req("/sta.cgi"); if (t.status === 200) s.wireless.sta = JSON.parse(t.body); } catch { } }
    return normalizeStatus(s);
  }

  /** Location stored in the radio's settings (System → Location), or null. */
  async configuredLocation() {
    for (const path of ["/getcfg.sh", "/cfg.cgi"]) {
      try {
        const r = await this.#req(path); if (r.status !== 200) continue;
        const loc = parseConfigLocation(r.body); if (loc) return loc;
        if (/^[\w.]+=/m.test(r.body)) return null; // a config was returned, it just has no location
      } catch { }
    }
    return null;
  }

  /** Log in to another radio (normally the far end, over the link) with this session's login and read its location. */
  async peerLocation(ip) {
    if (!this.#cred) throw new Error("not logged in");
    const p = new AirOS(ip);
    await p.login(this.#cred.username, this.#cred.password);
    try {
      const st = await p.status();
      return { gps: st.gps, configured: await p.configuredLocation(), hostname: st.hostname, model: st.model };
    } finally { p.logout(); }
  }

  async logout() { try { await this.#req(this.version === 8 ? "/api/auth/logout" : "/logout.cgi", { method: this.version === 8 ? "POST" : "GET" }); } catch { } }
}

// chain values in status.cgi are relative RSSI (0…~90); signal(dBm) ≈ rssi + noise floor
const chainDbm = (arr, nf) => (arr || []).filter(v => v != null && v !== 0).map(v => v < 0 ? v : nf != null ? v + nf : null).filter(v => v != null);
const n = v => { const x = parseFloat(v); return isNaN(x) ? null : x; };

// airOS sometimes reports a model as its short product code (e.g. the far end's "platform").
// Map the common ones to the catalog names so matchRadio() can find them.
const MODEL_CODES = [
  [/^PBE-?5AC-?(GEN2|G2)\b/i, "PowerBeam 5AC Gen2"], [/^PBE-?5AC-?ISO/i, "PowerBeam 5AC ISO Gen2"], [/^PBE-?5AC-?620/i, "PowerBeam 5AC 620"],
  [/^PBE-?5AC-?500/i, "PowerBeam 5AC 500"], [/^LBE-?5AC-?(GEN2|G2)\b/i, "LiteBeam 5AC Gen2"], [/^LBE-?5AC-?LR/i, "LiteBeam 5AC LR"],
  [/^NBE-?5AC-?(GEN2|G2)\b/i, "NanoBeam 5AC Gen2"], [/^NBE-?5AC-?19/i, "NanoBeam 5AC"], [/^LOCO-?5AC|^NS-?5ACL/i, "NanoStation 5AC Loco"],
  [/^NS-?5AC\b/i, "NanoStation 5AC"], [/^R5AC-?(PRISM|PTMP|PTP|LITE)/i, "Rocket 5AC Prism"], [/^LAP-?120/i, "LiteAP AC"],
  [/^PS-?5AC/i, "PrismStation 5AC"],
];
export function modelName(code) {
  const c = String(code || "").trim(); if (!c) return "";
  for (const [re, name] of MODEL_CODES) if (re.test(c)) return name;
  return c;
}

export function normalizeStatus(s) {
  const w = s.wireless || {}, h = s.host || {}, sta = (w.sta || [])[0] || null;
  const nf = n(sta?.noisefloor ?? w.noisef);
  const out = {
    hostname: h.hostname, model: modelName(h.devmodel), firmware: h.fwversion, uptime: n(h.uptime),
    mode: w.mode, essid: w.essid, freq: n(w.frequency), center: n(w.center1_freq), width: n(w.chanbw ?? w.chwidth),
    txPower: n(w.txpower), distance: n(sta?.distance ?? w.distance), noise: nf,
    stations: (w.sta || []).length, connected: !!sta || n(w.signal) != null && n(w.signal) < 0,
    signal: n(sta?.signal ?? w.signal), chains: chainDbm(sta?.chainrssi ?? w.chainrssi, nf),
    remote: sta?.remote ? { hostname: sta.remote.hostname, signal: n(sta.remote.signal), chains: chainDbm(sta.remote.chainrssi, n(sta.remote.noisefloor)), txPower: n(sta.remote.tx_power), model: modelName(sta.remote.devmodel || sta.remote.platform) } : null,
    peer: sta ? { mac: sta.mac, ip: sta.lastip, name: sta.name } : null,
    quality: n(sta?.airmax?.quality ?? w.polling?.quality ?? w.ccq), capacity: n(sta?.airmax?.capacity ?? w.polling?.capacity),
    txRate: n(sta?.tx_rate ?? w.txrate), rxRate: n(sta?.rx_rate ?? w.rxrate),
    ccq: n(sta?.ccq ?? w.ccq), latency: n(sta?.tx_latency),
  };
  out.gps = parseGps(s.gps);
  out.remoteGps = parseGps(sta?.remote?.gps);
  out.macs = [...new Set([...(s.interfaces || []).map(i => i.hwaddr), w.apmac, h.hwaddr].filter(Boolean).map(m => m.toLowerCase()))];
  if (out.freq && out.freq > 100) out.freq /= 1000; // MHz → GHz
  if (out.center && out.center > 100) out.center /= 1000;
  return out;
}

// ---------------------------------------------------------------- radio location
const validLatLon = (lat, lon) => isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(Math.abs(lat) < 1e-6 && Math.abs(lon) < 1e-6);

/** GPS block of status.cgi ({lat, lon, alt, fix, sats, dop}) → position, or null when there is no fix. */
export function parseGps(g) {
  if (!g || typeof g !== "object") return null;
  const lat = parseFloat(g.lat ?? g.latitude), lon = parseFloat(g.lon ?? g.lng ?? g.longitude);
  if (!validLatLon(lat, lon)) return null;
  const fix = parseFloat(g.fix ?? g.fix_type), sats = parseFloat(g.sats ?? g.satellites), dop = parseFloat(g.dop ?? g.hdop ?? g.pdop);
  if (fix === 0 && !(sats >= 4)) return null; // stale position without a fix
  return { lat, lon, alt: parseFloat(g.alt ?? g.altitude) || null, fix: isNaN(fix) ? null : fix, sats: isNaN(sats) ? null : sats, dop: isNaN(dop) ? null : dop,
    // rough horizontal accuracy: ~2.5 m × HDOP for a consumer GPS receiver
    acc: !isNaN(dop) && dop > 0 ? +(2.5 * dop).toFixed(1) : null };
}

/** system.cfg text ("system.latitude=…") → {lat, lon} or null. */
export function parseConfigLocation(text) {
  const kv = {};
  for (const line of String(text).split(/\r?\n/)) { const m = line.match(/^\s*([\w.]+)\s*=\s*(.*?)\s*$/); if (m) kv[m[1].toLowerCase()] = m[2]; }
  const find = re => Object.keys(kv).find(k => re.test(k));
  const kLat = find(/^(system|gps|location)\.(latitude|lat)$/), kLon = find(/^(system|gps|location)\.(longitude|lon|lng)$/);
  if (!kLat || !kLon) return null;
  const lat = parseFloat(kv[kLat]), lon = parseFloat(kv[kLon]);
  return validLatLon(lat, lon) ? { lat, lon } : null;
}
