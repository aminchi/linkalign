// USB GPS receivers for the desktop app.
// Reads NMEA 0183 sentences (GGA, RMC, GSA, GNS) from a serial port via Web Serial, or position
// reports from gpsd (Linux), and turns them into browser-style positions { coords, timestamp }.
// Electron side: electron/gps.cjs (port chooser, permissions, gpsd socket).

const bridge = typeof window !== "undefined" ? window.linkalignGps : null;
export const usbGpsSupported = !!(bridge && typeof navigator !== "undefined" && navigator.serial);

// ---------------------------------------------------------------- NMEA
const nmeaChecksumOk = line => {
  const star = line.lastIndexOf("*"); if (star < 0) return false;
  let c = 0; for (let i = 1; i < star; i++) c ^= line.charCodeAt(i);
  return c === parseInt(line.slice(star + 1, star + 3), 16);
};
const coord = (v, hemi) => {
  if (!v) return null;
  const dot = v.indexOf("."), degLen = dot - 2; if (degLen < 1) return null;
  const d = parseInt(v.slice(0, degLen), 10) + parseFloat(v.slice(degLen)) / 60;
  return hemi === "S" || hemi === "W" ? -d : d;
};
const num = v => (v === "" || v == null ? null : parseFloat(v));

/** One NMEA line → { type, … } or null when the line isn't a valid sentence we use. */
export function parseNmea(raw) {
  const line = raw.trim();
  if (!/^\$[A-Z]{2}[A-Z]{3},/.test(line) || !nmeaChecksumOk(line)) return null;
  const f = line.slice(1, line.lastIndexOf("*")).split(","), type = f[0].slice(2);
  switch (type) {
    case "GGA": return { type, quality: +f[6] || 0, lat: coord(f[2], f[3]), lon: coord(f[4], f[5]), sats: num(f[7]), hdop: num(f[8]), alt: num(f[9]) };
    case "GNS": return { type: "GGA", quality: /[ADPRFE]/.test(f[6] || "") ? 1 : 0, lat: coord(f[2], f[3]), lon: coord(f[4], f[5]), sats: num(f[7]), hdop: num(f[8]), alt: num(f[9]) };
    case "RMC": return { type, valid: f[2] === "A", lat: coord(f[3], f[4]), lon: coord(f[5], f[6]) };
    case "GSA": return { type, mode: +f[2] || 1, pdop: num(f[15]), hdop: num(f[16]) };
    default: return { type };
  }
}

// ---------------------------------------------------------------- GPS source
const BAUDS = [9600, 4800, 38400, 115200];
const UERE = 2.5; // m – typical consumer receiver: horizontal accuracy ≈ 2.5 m × HDOP

class UsbGps {
  constructor() {
    this.kind = null;          // "serial" | "gpsd" | null
    this.status = "off";       // off | connecting | nofix | fix | error
    this.message = "";
    this.fix = null;           // last position { lat, lon, alt, sats, hdop, mode, acc, time }
    this.info = { sats: null, hdop: null, mode: null };
    this.listeners = new Set();
    this.port = null; this.reader = null; this.portInfo = null; this.baud = null;
    this.onPorts = null;       // UI callback: (ports, choose) => void
    if (bridge) {
      bridge.onChoosePort(ports => this.onPorts && ports.length ? (this.portsShown = true, this.onPorts(ports, id => bridge.choosePort(id))) : bridge.choosePort(""));
      bridge.onGpsd(msg => this.#gpsd(msg));
    }
  }
  get connected() { return this.kind != null && this.status !== "error"; }
  subscribe(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  #emit() { for (const cb of [...this.listeners]) try { cb(this); } catch { } }
  #set(status, message = "") { this.status = status; this.message = message; this.#emit(); }

  /** Position in the shape of the browser Geolocation API, or null without a fix. */
  position() {
    const f = this.fix; if (!f || this.status !== "fix") return null;
    return { coords: { latitude: f.lat, longitude: f.lon, accuracy: f.acc, altitude: f.alt, altitudeAccuracy: null, heading: null, speed: null }, timestamp: f.time, source: this.kind };
  }

  // ---- serial (Web Serial)
  async connectSerial() {
    // ask for the port first: Chromium only allows it straight after the user's click
    const asking = navigator.serial.requestPort();
    asking.catch(() => { });
    await this.disconnect();
    this.#set("connecting", "Choose the GPS port…");
    let port;
    try { port = await asking; }
    catch (e) {
      this.#set("off", e?.name === "NotFoundError" && !this.portsShown
        ? "No serial ports found. Plug in the USB GPS, wait a few seconds and press Connect again. (On Linux, check you are in the \"dialout\" group.)"
        : "No port chosen.");
      this.portsShown = false; return false;
    }
    this.portsShown = false;
    this.port = port; this.kind = "serial"; this.portInfo = port.getInfo?.() || {};
    for (const baud of BAUDS) {
      if (this.port !== port) return false; // disconnected meanwhile
      this.#set("connecting", `Listening at ${baud} baud…`);
      try { await port.open({ baudRate: baud, bufferSize: 8192 }); }
      catch (e) {
        const msg = /access|denied|permission|busy|in use|failed to open/i.test(e.message)
          ? `Cannot open the port (${e.message}). Is another program such as gpsd using it? Then press "Use gpsd". On Linux your user must be in the "dialout" group.`
          : `Cannot open the port: ${e.message}`;
        this.kind = null; this.port = null; this.#set("error", msg); return false;
      }
      // one continuous read loop; it reports the first valid sentence, or gives up after 3 s of no NMEA
      const first = new Promise(res => { this.#onFirst = res; });
      const loop = this.#readLoop(port);
      const timer = setTimeout(() => this.#onFirst?.(false), 3000);
      const found = await first; clearTimeout(timer); this.#onFirst = null;
      if (found) { this.baud = baud; this.#set(this.fix ? "fix" : "nofix", this.fix ? "" : "Receiving GPS data – waiting for a position fix."); return true; }
      this.#probing = true;
      try { await this.reader?.cancel(); } catch { }
      await loop; this.#probing = false;
      try { await port.close(); } catch { }
    }
    this.kind = null; this.port = null;
    this.#set("error", "No GPS data on this port (tried 9600, 4800, 38400 and 115200 baud). Pick the right port, or check the receiver is a NMEA GPS.");
    return false;
  }
  #onFirst = null; #probing = false;
  async #readLoop(port) {
    const dec = new TextDecoder();
    let buf = "";
    const reader = port.readable.getReader(); this.reader = reader;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const s = parseNmea(buf.slice(0, i)); buf = buf.slice(i + 1);
          if (!s) continue;
          this.#onFirst?.(true); this.#onFirst = null;
          this.#nmea(s);
        }
        if (buf.length > 4096) buf = "";
      }
    } catch (e) {
      if (!this.#probing && this.port === port) { this.kind = null; this.port = null; this.#set("error", "GPS unplugged or stopped sending (" + e.message + ")."); }
    } finally { try { reader.releaseLock(); } catch { } if (this.reader === reader) this.reader = null; }
    if (!this.#probing && this.port === port && this.status !== "error") { this.kind = null; this.port = null; this.#set("error", "The GPS stopped sending data (unplugged?)."); }
  }
  #nmea(s) {
    if (s.type === "GSA") { this.info.mode = s.mode; if (s.hdop != null) this.info.hdop = s.hdop; return; }
    if (s.type === "GGA") {
      this.info.sats = s.sats; if (s.hdop != null) this.info.hdop = s.hdop;
      if (s.quality > 0 && s.lat != null && s.lon != null) this.#fix(s.lat, s.lon, s.alt, s.quality === 2 || s.quality === 4 || s.quality === 5 ? 0.5 : 1);
      else this.#nofix();
      return;
    }
    if (s.type === "RMC" && !s.valid) this.#nofix();
  }
  #fix(lat, lon, alt, factor = 1, acc = null) {
    const hdop = this.info.hdop;
    this.fix = { lat, lon, alt, sats: this.info.sats, hdop, mode: this.info.mode, time: Date.now(),
      acc: +(acc ?? (hdop ? UERE * hdop * factor : 10)).toFixed(1) };
    if (this.status !== "fix") this.status = "fix";
    this.message = ""; this.#emit();
  }
  #nofix() { if (this.status !== "nofix") { this.status = "nofix"; this.message = "Searching for satellites – keep the GPS outside or by a window."; this.#emit(); } }

  // ---- gpsd
  async connectGpsd() {
    await this.disconnect();
    this.#set("connecting", "Connecting to gpsd…");
    const r = await bridge.gpsdStart();
    if (r.error) { this.#set("error", r.error + "."); return false; }
    this.kind = "gpsd"; this.portInfo = { gpsd: r.version };
    this.#set("nofix", "Connected to gpsd – waiting for a position.");
    return true;
  }
  #gpsd(m) {
    if (this.kind !== "gpsd") return;
    if (m.class === "CLOSED") { this.kind = null; this.#set("error", "gpsd closed the connection."); return; }
    if (m.class === "SKY") { this.info.sats = m.uSat ?? (m.satellites || []).filter(s => s.used).length; if (m.hdop != null) this.info.hdop = m.hdop; if (this.fix) Object.assign(this.fix, { sats: this.info.sats, hdop: this.info.hdop }); this.#emit(); return; }
    if (m.class === "TPV") {
      this.info.mode = m.mode;
      if (m.mode >= 2 && m.lat != null && m.lon != null) {
        const eh = m.eph ?? (m.epx != null && m.epy != null ? Math.hypot(m.epx, m.epy) : null);
        this.#fix(m.lat, m.lon, m.altMSL ?? m.alt ?? null, 1, eh);
      } else this.#nofix();
    }
  }

  async disconnect() {
    const port = this.port, kind = this.kind;
    this.kind = null; this.port = null; this.fix = null; this.info = { sats: null, hdop: null, mode: null };
    if (kind === "gpsd") await bridge.gpsdStop();
    if (port) { try { await this.reader?.cancel(); } catch { } try { await port.close(); } catch { } }
    this.#set("off", "");
  }

  /** Wait for the next fix (resolves the position) or reject after timeout ms. */
  nextFix(timeout = 20000) {
    const now = this.position(); if (now && Date.now() - now.timestamp < 2000) return Promise.resolve(now);
    return new Promise((ok, err) => {
      const t = setTimeout(() => { off(); err(Object.assign(new Error("No GPS fix from the USB GPS yet"), { code: 3 })); }, timeout);
      const off = this.subscribe(g => { const p = g.position(); if (p) { clearTimeout(t); off(); ok(p); } else if (!g.connected) { clearTimeout(t); off(); err(Object.assign(new Error(g.message || "USB GPS disconnected"), { code: 2 })); } });
    });
  }
}

export const usbGps = new UsbGps();

// likely-GPS USB chips, to list them first: u-blox, Prolific, SiLabs CP210x, FTDI, WCH CH34x, GlobalSat/SiRF
const GPS_VENDORS = { 0x1546: "u-blox", 0x067b: "Prolific", 0x10c4: "Silicon Labs", 0x0403: "FTDI", 0x1a86: "WCH", 0x0e8d: "MediaTek", 0x091e: "Garmin" };
export function describePort(p) {
  // Electron reports vendorId as a decimal string; built-in (PCI/motherboard) ports can have one too
  const raw = p.vendorId ?? p.usbVendorId, v = raw == null || raw === "" ? NaN : Number(raw);
  const name = p.portName || "";
  const bluetooth = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i.test(name) || /rfcomm/i.test(name);
  const builtin = /^ttyS\d+$/.test(name) || v === 0x8086;
  const usb = !builtin && !bluetooth && (Number.isFinite(v) || /ttyUSB|ttyACM|usbserial|usbmodem/i.test(name));
  return { usb, bluetooth, likelyGps: v === 0x1546 || v === 0x091e || /gps|gnss|u-blox/i.test(p.displayName || ""), vendor: GPS_VENDORS[v] || null };
}
