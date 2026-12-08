import L from "leaflet";
import "leaflet/dist/leaflet.css";
import iconUrl from "leaflet/dist/images/marker-icon.png";
import iconRetinaUrl from "leaflet/dist/images/marker-icon-2x.png";
import shadowUrl from "leaflet/dist/images/marker-shadow.png";
import { Capacitor } from "@capacitor/core";
import { Geolocation } from "@capacitor/geolocation";
import "./style.css";
import { BUILTIN_RADIOS, allRadios, radioById, customRadios, saveCustomRadios, hiddenRadios, setRadioHidden } from "./catalog.js";
import { importDesignFile, projectToKmz, matchRadio } from "./uisp.js";
import { backend as netBackend, scan as netScan, connectRadio } from "./radionet.js";
import { speech, voiceSettings } from "./speech.js";
import { usbGps, usbGpsSupported, describePort } from "./usbgps.js";

L.Icon.Default.mergeOptions({ iconUrl, iconRetinaUrl, shadowUrl });
const NATIVE = Capacitor.isNativePlatform();

// GPS: a connected USB GPS (desktop) first, then the native plugin on Android/iOS (proper permission
// prompts), then the web API
const usbWatches = new Map(); let usbWatchId = 0;
const geo = {
  async once(opts) {
    if (usbGps.connected) return usbGps.nextFix(opts?.timeout || 20000);
    if (NATIVE) return Geolocation.getCurrentPosition(opts);
    return new Promise((ok, err) => navigator.geolocation.getCurrentPosition(ok, err, opts));
  },
  async watch(opts, cb, onErr) {
    if (usbGps.connected) {
      const id = "usb" + ++usbWatchId; let last = 0;
      usbWatches.set(id, usbGps.subscribe(g => {
        const p = g.position();
        if (p && p.timestamp !== last) { last = p.timestamp; cb(p); }
        else if (!g.connected) onErr({ code: 2, message: g.message || "USB GPS disconnected" });
      }));
      return id;
    }
    if (NATIVE) return Geolocation.watchPosition(opts, (p, e) => e ? onErr(e) : p && cb(p));
    return navigator.geolocation.watchPosition(cb, onErr, opts);
  },
  clear(id) { if (usbWatches.has(id)) { usbWatches.get(id)(); usbWatches.delete(id); return; } NATIVE ? Geolocation.clearWatch({ id }) : navigator.geolocation.clearWatch(id); },
  available: () => usbGps.connected || NATIVE || !!navigator.geolocation,
};

// ---------------------------------------------------------------- helpers
const $ = id => document.getElementById(id);
const num = id => parseFloat($(id).value);
const D2R = Math.PI / 180, R2D = 180 / Math.PI, RE = 6371008.8;
const norm360 = a => ((a % 360) + 360) % 360;
const wrap180 = a => { a = norm360(a); return a > 180 ? a - 360 : a; };
const f1 = (x, d = 1) => (x == null || isNaN(x)) ? "–" : x.toFixed(d);
const css = name => getComputedStyle(document.documentElement).getPropertyValue("--" + name).trim(); // theme colour

// ---------------------------------------------------------------- theme: auto (follow system) / light / dark
const THEMES = { auto: "🖥 Auto", light: "☀️ Light", dark: "🌙 Dark" };
const sysLight = matchMedia("(prefers-color-scheme: light)");
let themePref = localStorage.getItem("theme") || "auto", themeReady = false; // ready = everything below is initialised
function applyTheme() {
  const t = themePref === "auto" ? (sysLight.matches ? "light" : "dark") : themePref;
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]').content = css("bg");
  $("themeBtn").textContent = THEMES[themePref];
  $("themeBtn").title = `Colour theme: ${themePref === "auto" ? `Auto (following the system, now ${t})` : t}. Click to change.`;
  // canvases and map lines are drawn with theme colours: redraw them
  if (themeReady) { refresh(); drawSweep(); if (netLast) drawNetChart(); }
}
$("themeBtn").onclick = () => {
  const order = Object.keys(THEMES); themePref = order[(order.indexOf(themePref) + 1) % order.length];
  localStorage.setItem("theme", themePref); applyTheme();
};
sysLight.addEventListener("change", () => themePref === "auto" && applyTheme());

// tabs
document.querySelectorAll("nav button").forEach(b => b.onclick = () => {
  document.querySelectorAll("nav button").forEach(x => x.classList.toggle("on", x === b));
  document.querySelectorAll("section.tab").forEach(s => s.classList.toggle("on", s.id === "t-" + b.dataset.tab));
  document.body.dataset.tab = b.dataset.tab;
  if (b.dataset.tab === "plan") setTimeout(sizeWorkspace, 50);
});

// ---------------------------------------------------------------- geometry
function haversine(la1, lo1, la2, lo2) {
  const dLa = (la2 - la1) * D2R, dLo = (lo2 - lo1) * D2R;
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * D2R) * Math.cos(la2 * D2R) * Math.sin(dLo / 2) ** 2;
  return 2 * RE * Math.asin(Math.sqrt(a));
}
function bearing(la1, lo1, la2, lo2) {
  const y = Math.sin((lo2 - lo1) * D2R) * Math.cos(la2 * D2R);
  const x = Math.cos(la1 * D2R) * Math.sin(la2 * D2R) - Math.sin(la1 * D2R) * Math.cos(la2 * D2R) * Math.cos((lo2 - lo1) * D2R);
  return norm360(Math.atan2(y, x) * R2D);
}
function interp(la1, lo1, la2, lo2, f) { // great-circle intermediate point
  const p1 = la1 * D2R, l1 = lo1 * D2R, p2 = la2 * D2R, l2 = lo2 * D2R;
  const d = haversine(la1, lo1, la2, lo2) / RE; if (d === 0) return [la1, lo1];
  const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
  const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
  const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
  const z = A * Math.sin(p1) + B * Math.sin(p2);
  return [Math.atan2(z, Math.hypot(x, y)) * R2D, Math.atan2(y, x) * R2D];
}
// elevation angle from h1 to h2 (AMSL, m) over distance d (m), with effective earth radius k
const elevAngle = (h1, h2, d, k) => (Math.atan((h2 - h1) / d) - d / (2 * k * RE)) * R2D;

// ---------------------------------------------------------------- link budget & capacity
const MCS = [ // [name, bits/subcarrier, coding rate, min SNR dB]
  ["MCS0 BPSK 1/2", 1, 1 / 2, 5], ["MCS1 QPSK 1/2", 2, 1 / 2, 8], ["MCS2 QPSK 3/4", 2, 3 / 4, 11],
  ["MCS3 16QAM 1/2", 4, 1 / 2, 14], ["MCS4 16QAM 3/4", 4, 3 / 4, 18], ["MCS5 64QAM 2/3", 6, 2 / 3, 22],
  ["MCS6 64QAM 3/4", 6, 3 / 4, 24], ["MCS7 64QAM 5/6", 6, 5 / 6, 26], ["MCS8 256QAM 3/4", 8, 3 / 4, 30],
  ["MCS9 256QAM 5/6", 8, 5 / 6, 32], ["1024QAM 3/4", 10, 3 / 4, 35], ["1024QAM 5/6", 10, 5 / 6, 37],
];
const SUBC = { 10: 26, 20: 52, 40: 108, 80: 234, 160: 468 };
function capacity(snr, bw, ss, maxMod) {
  if (SUBC[bw]) { // OFDM 802.11ac-style table, 4 µs symbol
    let best = null; MCS.forEach((m, i) => { if (i <= maxMod && snr >= m[3]) best = m; });
    if (!best) return { mcs: "No link (SNR too low)", phy: 0, tput: 0 };
    const sym = bw === 10 ? 8e-6 : 4e-6;
    const phy = SUBC[bw] * best[1] * best[2] / sym * ss / 1e6;
    return { mcs: best[0], phy, tput: phy * 0.62 };
  }
  // other widths / wideband (24/60 GHz) – Shannon with implementation gap, capped by the radio's top modulation
  if (snr < 3) return { mcs: "No link (SNR too low)", phy: 0, tput: 0 };
  const cap = MCS[maxMod][1] * MCS[maxMod][2];
  const se = Math.min(Math.log2(1 + 10 ** ((snr - 6) / 10)), cap);
  const phy = bw * se * ss * (bw > 500 ? 1 : 0.8);
  return { mcs: `~${se.toFixed(1)} bit/s/Hz`, phy, tput: phy * (bw > 500 ? 0.75 : 0.65) };
}
const gasLoss = f => f > 57 && f < 64 ? 15 : f > 22 && f < 25 ? 0.2 : 0.01; // dB/km rough

// ---------------------------------------------------------------- project model
// project = { name, settings, sites:[{id,name,lat,lon,gnd,radios:[{id,model,label,h,tx,cable}]}], links:[{id,a,b,freq,bw}], terrain:{key:[elev…]} }
const uid = () => Math.random().toString(36).slice(2, 9);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const SETTINGS = ["misc", "eirpMax", "clutter", "kf", "decl"];
const emptyProject = () => ({ name: "", settings: {}, sites: [], links: [], terrain: {} });
let proj = JSON.parse(localStorage.getItem("currentProject") || "null") || emptyProject();
let selLink = null;           // id of the link shown in details
let results = {};             // linkId -> calc result
const persist = () => localStorage.setItem("currentProject", JSON.stringify(proj));

const findRadio = rid => { for (const s of proj.sites) for (const r of s.radios) if (r.id === rid) return { site: s, radio: r, model: radioById(r.model) }; return null; };
const radioLabel = rid => { const f = findRadio(rid); return f ? `${f.site.name} – ${f.radio.label || f.model.name}` : "?"; };
const terrainKey = (a, b) => [a.lat, a.lon, b.lat, b.lon].map(v => (+v).toFixed(5)).join(",");

function setting(id) { return parseFloat($(id).value) || 0; }
function loadSettings() { SETTINGS.forEach(k => { if (proj.settings[k] != null) $(k).value = proj.settings[k]; }); }
SETTINGS.forEach(k => $(k).addEventListener("change", () => { proj.settings[k] = $(k).value; refresh(); }));

// ---------------------------------------------------------------- map
const map = L.map("map").setView([0, 20], 2);
// base maps: switch with the layer button at the top right of the map; the choice is remembered
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
const esriAttr = "Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community";
// Satellite shows street and place names on top by default, like Google's satellite view.
const esriLabels = () => [
  L.tileLayer(`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 20, maxNativeZoom: 19 }),
  L.tileLayer(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 20, maxNativeZoom: 19 }),
];
const esriImagery = () => L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 20, maxNativeZoom: 19, attribution: esriAttr });
const BASEMAPS = {
  "🗺 Street": L.tileLayer(`${ESRI}/World_Street_Map/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 20, maxNativeZoom: 19,
    attribution: "Map © Esri, HERE, Garmin, USGS, NGA, OpenStreetMap contributors, and the GIS User Community" }),
  "🛰 Satellite": L.layerGroup([esriImagery(), ...esriLabels()]),
  "🛰 Satellite (no labels)": L.layerGroup([esriImagery()]),
  "🗺 OpenStreetMap (detailed)": L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" }),
  "⛰ Topo": L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { maxZoom: 17, attribution: "© OpenStreetMap contributors, SRTM | style © OpenTopoMap (CC-BY-SA)" }),
};
// choices saved by earlier versions
const OLD_BASEMAPS = { "🛰 Hybrid": "🛰 Satellite" };
const savedBase = OLD_BASEMAPS[localStorage.getItem("basemap")] || localStorage.getItem("basemap");
(BASEMAPS[savedBase] || BASEMAPS["🗺 Street"]).addTo(map);
L.control.layers(BASEMAPS, null, { position: "topright", collapsed: true }).addTo(map);
map.on("baselayerchange", e => localStorage.setItem("basemap", e.name));
const layer = L.layerGroup().addTo(map);
let addMode = false;
function setAddMode(on) {
  addMode = on; $("addSiteMode").textContent = on ? "✖ Cancel" : "➕ Add site"; $("addSiteMode").classList.toggle("on", on);
  $("gpsStatus").textContent = on ? "Tap the map where the new site goes." : "";
}
$("addSiteMode").onclick = () => { setLinkMode(null); setAddMode(!addMode); };
map.on("click", e => { if (!addMode) return; setAddMode(false); addSite(e.latlng.lat, e.latlng.lng); });
// right-click (long-press on phones) on the map: add a site there
map.on("contextmenu", e => {
  const box = document.createElement("div");
  box.innerHTML = `<span class="mut">${e.latlng.lat.toFixed(5)}, ${e.latlng.lng.toFixed(5)}</span><div class="row"><button class="b p">➕ Add site here</button></div>`;
  box.querySelector("button").onclick = () => { map.closePopup(); addSite(e.latlng.lat, e.latlng.lng); };
  L.popup().setLatLng(e.latlng).setContent(box).openOn(map);
});

// link mode: tap a site, then another site, to link them
let linkMode = null; // null | { from: siteId | null }
function setLinkMode(m) {
  linkMode = m;
  $("linkMode").textContent = m ? "✖ Cancel linking" : "🔗 Link sites"; $("linkMode").classList.toggle("on", !!m);
  if (m) setAddMode(false);
  $("gpsStatus").textContent = !m ? "" : m.from ? `Linking from ${proj.sites.find(s => s.id === m.from)?.name}: now tap the other site.` : "Tap the first site of the link.";
  drawMap();
}
$("linkMode").onclick = () => {
  if (linkMode) return setLinkMode(null);
  if (proj.sites.length < 2) { $("gpsStatus").textContent = "Add at least two sites first."; return; }
  setLinkMode({ from: null });
};
addEventListener("keydown", e => { if (e.key === "Escape" && linkMode) setLinkMode(null); });
let statusTimer = null;
function flashStatus(msg, ms = 6000) { $("gpsStatus").textContent = msg; clearTimeout(statusTimer); statusTimer = setTimeout(() => { if ($("gpsStatus").textContent === msg) $("gpsStatus").textContent = ""; }, ms); }
function siteTapped(s) {
  if (!linkMode) return selectSite(s.id);
  if (!linkMode.from) return setLinkMode({ from: s.id });
  if (linkMode.from === s.id) return setLinkMode({ from: null }); // tapped the same site again: start over
  const a = proj.sites.find(x => x.id === linkMode.from), pair = pickRadioPair(a, s);
  if (!pair) { setLinkMode(null); flashStatus(a.radios.length && s.radios.length ? `Every radio pair between ${a.name} and ${s.name} is already linked. Add a radio to a site for another link.` : "Both sites need a radio. Add one in the site list."); return; }
  setLinkMode(null);
  const res = createLink(pair[0].id, pair[1].id);
  flashStatus(typeof res === "string" ? res : `Linked ${radioLabel(pair[0].id)} ↔ ${radioLabel(pair[1].id)}.`);
}
// best pair of radios for a new link between two sites: same family, not yet linked, both PtP
function pickRadioPair(sa, sb) {
  const linked = new Set(proj.links.flatMap(l => [l.a, l.b]));
  let best = null, score = -1;
  for (const ra of sa.radios) for (const rb of sb.radios) {
    if (proj.links.some(l => (l.a === ra.id && l.b === rb.id) || (l.a === rb.id && l.b === ra.id))) continue;
    const ma = radioById(ra.model), mb = radioById(rb.model);
    const sc = (ma.family === mb.family ? 4 : 0) + !linked.has(ra.id) + !linked.has(rb.id) + (ma.kind === "ptp" && mb.kind === "ptp");
    if (sc > score) { score = sc; best = [ra, rb]; }
  }
  return best;
}
$("fitMap").onclick = () => fitMap();
function fitMap() {
  const pts = proj.sites.map(s => [s.lat, s.lon]);
  if (pts.length > 1) map.fitBounds(L.latLngBounds(pts).pad(0.3)); else if (pts.length) map.setView(pts[0], 14);
}
function linkStatus(r) {
  if (!r || r.error) return "bad";
  if (r.cap.tput <= 0 || r.fade < 8 || (r.worst && r.worst.clr < 0)) return "bad";
  if (r.fade < 15 || (r.worst && r.worst.clr < 0.6) || r.warnings.length) return "warn";
  return "ok";
}
const linkColor = r => css(linkStatus(r));                                   // themed, for the screen
const EXPORT_COLORS = { ok: "#3ddc84", warn: "#ffb020", bad: "#ff5a5a" };     // fixed, for KMZ files
function drawMap() {
  layer.clearLayers();
  for (const l of proj.links) {
    const a = findRadio(l.a), b = findRadio(l.b); if (!a || !b) continue;
    const r = results[l.id];
    L.polyline([[a.site.lat, a.site.lon], [b.site.lat, b.site.lon]], { color: linkColor(r), weight: l.id === selLink ? 6 : 4, dashArray: r && r.hasTerrain ? null : "6 6" })
      .addTo(layer).on("click", e => { L.DomEvent.stopPropagation(e); linkPopup(l, e.latlng); })
      .bindTooltip(r && !r.error ? `${(r.D / 1000).toFixed(2)} km · ${f1(r.cap.tput, 0)} Mbps` : "link");
  }
  for (const s of proj.sites) {
    L.marker([s.lat, s.lon], { draggable: true }).addTo(layer)
      .bindTooltip((linkMode?.from === s.id ? "🔗 " : "") + esc(s.name), { permanent: true, direction: "top", offset: [0, -30], className: s.id === selSite ? "tt-sel" : "" })
      .on("dragend", ev => { const p = ev.target.getLatLng(); moveSite(s, p.lat, p.lng); })
      .on("click", () => siteTapped(s));
  }
}

// ---------------------------------------------------------------- elevation & terrain (Open-Meteo, ~90 m DEM)
async function elevations(pts) {
  const url = `https://api.open-meteo.com/v1/elevation?latitude=${pts.map(p => p[0].toFixed(6)).join(",")}&longitude=${pts.map(p => p[1].toFixed(6)).join(",")}`;
  const r = await fetch(url); if (!r.ok) throw new Error("HTTP " + r.status);
  return (await r.json()).elevation;
}
async function fetchGround(site) {
  try { site.gnd = +(await elevations([[site.lat, site.lon]]))[0].toFixed(1); persist(); renderSites(); refresh(); }
  catch { $("gpsStatus").textContent = `Could not fetch ground elevation for ${site.name} – enter it manually.`; }
}
const pending = new Set();
async function ensureTerrain(link, force) {
  const a = findRadio(link.a), b = findRadio(link.b); if (!a || !b) return;
  const key = terrainKey(a.site, b.site);
  if ((proj.terrain[key] && !force) || pending.has(key)) return;
  pending.add(key); if (link.id === selLink) $("elevStatus").textContent = "Fetching terrain…";
  try {
    const N = 100, pts = [];
    for (let i = 0; i < N; i++) pts.push(interp(a.site.lat, a.site.lon, b.site.lat, b.site.lon, i / (N - 1)));
    proj.terrain[key] = await elevations(pts);
    persist(); refresh();
    if (link.id === selLink) $("elevStatus").textContent = "Terrain loaded (100 points). DEM ignores buildings and trees – add them as clutter height.";
  } catch (e) { if (link.id === selLink) $("elevStatus").textContent = "Terrain fetch failed (" + e.message + "). Using end-point elevations only."; }
  finally { pending.delete(key); }
}

// ---------------------------------------------------------------- sites & radios
function addSite(lat, lon) {
  const s = { id: uid(), name: `Site ${proj.sites.length + 1}`, lat: +lat.toFixed(6), lon: +lon.toFixed(6), gnd: null, radios: [] };
  s.radios.push({ id: uid(), model: BUILTIN_RADIOS[0].id, label: "", h: 15, tx: BUILTIN_RADIOS[0].tx, cable: 0 });
  proj.sites.push(s); persist(); fetchGround(s); selectSite(s.id);
  if (!map.getBounds().contains([s.lat, s.lon])) fitMap();
}
function moveSite(s, lat, lon, loc = null) { s.lat = +lat.toFixed(6); s.lon = +lon.toFixed(6); s.gnd = null; s.loc = loc; persist(); fetchGround(s); renderAll(); }
function deleteSite(sid) {
  const s = proj.sites.find(x => x.id === sid); if (!s) return;
  const ids = new Set(s.radios.map(r => r.id));
  const n = proj.links.filter(l => ids.has(l.a) || ids.has(l.b)).length;
  if (!confirm(`Delete ${s.name}${n ? ` and its ${n} link(s)` : ""}?`)) return;
  proj.links = proj.links.filter(l => !ids.has(l.a) && !ids.has(l.b));
  proj.sites = proj.sites.filter(x => x !== s); persist();
  if (selSite === sid) selSite = null;
  showPanel("overview"); renderAll();
}
function deleteRadio(rid) {
  const n = proj.links.filter(l => l.a === rid || l.b === rid).length;
  if (n && !confirm(`This radio is used by ${n} link(s). Delete it and those links?`)) return;
  proj.links = proj.links.filter(l => l.a !== rid && l.b !== rid);
  for (const s of proj.sites) s.radios = s.radios.filter(r => r.id !== rid);
  persist(); renderAll();
}
const KIND_ICON = { ptp: "📡", sector: "📶", cpe: "🏠" };
function renderSites() {
  const one = proj.sites.find(s => s.id === selSite);
  renderSiteLinks(one);
  if (!one) { $("siteList").innerHTML = ""; return; }
  $("siteList").innerHTML = [one].map(s => `
  <div class="site" data-sitecard="${s.id}">
    <h2 style="margin:0 0 8px">${esc(s.name)}</h2>
    <div class="grid">
      <div><label>Site name</label><input data-s="${s.id}" data-f="name" value="${esc(s.name)}"></div>
      <div><label>Latitude</label><input data-s="${s.id}" data-f="lat" type="number" step="any" value="${s.lat}"></div>
      <div><label>Longitude</label><input data-s="${s.id}" data-f="lon" type="number" step="any" value="${s.lon}"></div>
      <div><label>Ground elev. (m AMSL)</label><input data-s="${s.id}" data-f="gnd" type="number" step="any" value="${s.gnd ?? ""}" placeholder="auto…"></div>
    </div>
    ${s.loc ? `<div class="note">📍 Position from ${esc(s.loc.src)}${s.loc.acc ? ` (±${s.loc.acc} m)` : ""}, ${esc((s.loc.at || "").slice(0, 10))}</div>` : ""}
    <div class="row"><button class="b" data-act="gps" data-s="${s.id}">📍 GPS fix</button><button class="b" data-act="avg" data-s="${s.id}">⏱ Avg GPS 30 s</button><button class="b del" data-act="delSite" data-s="${s.id}">🗑 Delete site</button></div>
    <div class="row" style="justify-content:space-between;margin-top:12px"><b>Radios (${s.radios.length})</b><button class="b p" data-act="addRadio" data-s="${s.id}">➕ Add radio</button></div>
    ${s.radios.length ? "" : `<div class="note">No radios on this site. Add one to link it.</div>`}
    ${s.radios.map(r => { const m = radioById(r.model); return `
    <div class="radio">
      <div class="grid">
        <div style="grid-column:1/-1"><label>Radio model (tap to change)</label><button class="model" data-act="model" data-r="${r.id}">${KIND_ICON[m.kind] || "📻"} <b>${esc(m.name)}</b> <span class="mut">· ${esc(m.vendor)} · ${m.gain} dBi</span> ▾</button></div>
        <div><label>Label (optional)</label><input data-r="${r.id}" data-f="label" value="${esc(r.label)}" placeholder="e.g. Backhaul north"></div>
        <div><label>Height (m AGL)</label><input data-r="${r.id}" data-f="h" type="number" step="any" value="${r.h}"></div>
        <div><label>Tx power (dBm, max ${m.tx})</label><input data-r="${r.id}" data-f="tx" type="number" step="any" value="${r.tx}"></div>
        <div><label>Cable loss (dB)</label><input data-r="${r.id}" data-f="cable" type="number" step="any" value="${r.cable}"></div>
      </div>
      <div class="row" style="justify-content:space-between"><span class="note" style="margin:0">${esc(m.family)} · ${m.fMin}–${m.fMax} GHz · ${m.gain} dBi · ${m.beam}° · ${m.kind}</span><button class="b del" data-act="delRadio" data-r="${r.id}">🗑 Remove radio</button></div>
    </div>`; }).join("")}
  </div>`).join("");
}
$("siteList").addEventListener("change", e => {
  const t = e.target, f = t.dataset.f; if (!f) return;
  if (t.dataset.s) {
    const s = proj.sites.find(x => x.id === t.dataset.s);
    if (f === "name") s.name = t.value;
    else if (f === "gnd") s.gnd = t.value === "" ? null : +t.value;
    else { s[f] = +t.value; s.gnd = null; s.loc = null; fetchGround(s); }
  } else if (t.dataset.r) {
    const { radio } = findRadio(t.dataset.r);
    if (f === "model") { const m = radioById(t.value); radio.model = m.id; radio.tx = m.tx; renderSites(); }
    else if (f === "label") radio.label = t.value;
    else radio[f] = +t.value;
    if (f === "tx") { const m = radioById(radio.model); if (radio.tx > m.tx) { radio.tx = m.tx; t.value = m.tx; } }
  }
  persist(); renderLinkSelects(); refresh();
});
$("siteList").addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const s = proj.sites.find(x => x.id === b.dataset.s);
  switch (b.dataset.act) {
    case "gps": gpsOnce((la, lo) => moveSite(s, la, lo)); break;
    case "avg": gpsAverage((la, lo) => moveSite(s, la, lo)); break;
    case "addRadio": openPicker({ title: `Add a radio to ${s.name}`, onPick: m => { s.radios.push({ id: uid(), model: m.id, label: "", h: 15, tx: m.tx, cable: 0 }); persist(); renderAll(); } }); break;
    case "model": { const { radio } = findRadio(b.dataset.r);
      openPicker({ title: "Change radio model", current: radio.model, onPick: m => { radio.model = m.id; radio.tx = Math.min(radio.tx, m.tx); if (radio.tx <= 0) radio.tx = m.tx; persist(); renderAll(); } }); break; }
    case "delSite": deleteSite(s.id); break;
    case "delRadio": deleteRadio(b.dataset.r); break;
  }
});

// ---------------------------------------------------------------- GPS
// GPS errors in plain words, with what to do instead.
// Desktop: Chromium finds its position only through Google's network location service, which needs a
// Google API key the app doesn't have, and laptops rarely have a GPS – so there is usually no position.
const DESKTOP = !!window.linkalignNet;
function geoErrorText(e) {
  const code = e?.code ?? (/denied|permission/i.test(e?.message || "") ? 1 : /timeout|timed out/i.test(e?.message || "") ? 3 : 2);
  const instead = "Instead: tap the map where the site is (or right-click → Add site here), type the coordinates in the site panel, or read the position from a radio (Network tab → connect → Radio location).";
  if (code === 1) return `Location permission is off for LinkAlign. Allow location in your ${NATIVE ? "phone settings" : "system or browser settings"}, or: ${instead.slice(9)}`;
  if (code === 3) return "No GPS fix yet (timed out). Go outside or near a window with a clear view of the sky and try again.";
  if (DESKTOP) return `This computer can't find its own location: it has no GPS, and the desktop app has no location service. Plug in a USB GPS and press 🛰 USB GPS, or: ${instead.slice(9)} On site, the Android or iPhone app uses the phone's GPS.`;
  return `Location unavailable (${e?.message || "no position"}). Turn on location/GPS and try again. ${instead}`;
}
async function gpsOnce(done) {
  if (!geo.available()) return flashStatus(geoErrorText({ code: 2 }), 20000);
  $("gpsStatus").textContent = "Getting GPS fix…";
  try {
    const p = await geo.once({ enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
    $("gpsStatus").innerHTML = `Fix ±${f1(p.coords.accuracy)} m` + (p.coords.altitude != null ? `, GPS altitude ${f1(p.coords.altitude)} m` + (p.coords.altitudeAccuracy != null ? ` (±${f1(p.coords.altitudeAccuracy)} m)` : "") : "");
    done(p.coords.latitude, p.coords.longitude);
  } catch (e) { flashStatus(geoErrorText(e), 20000); }
}
async function gpsAverage(done, secs = 30, statusId = "gpsStatus") {
  const st = $(statusId);
  if (!geo.available()) return st.textContent = geoErrorText({ code: 2 });
  let sw = 0, sLat = 0, sLon = 0, n = 0, best = 1e9;
  const t0 = Date.now();
  const id = await geo.watch({ enableHighAccuracy: true, maximumAge: 0 }, p => {
    const acc = Math.max(p.coords.accuracy, 1), w = 1 / (acc * acc);
    sw += w; sLat += p.coords.latitude * w; sLon += p.coords.longitude * w; n++; best = Math.min(best, acc);
    st.textContent = `Averaging… ${n} samples, best ±${f1(best)} m, ${Math.max(0, secs - (Date.now() - t0) / 1000).toFixed(0)} s left`;
  }, e => st.textContent = geoErrorText(e));
  setTimeout(() => {
    geo.clear(id);
    if (!n) return st.textContent = "No GPS samples received.";
    st.textContent = `Averaged ${n} samples (accuracy-weighted). Best single fix ±${f1(best)} m; the average is usually better.`;
    done(sLat / sw, sLon / sw, best);
  }, secs * 1000);
}
$("addSiteGps").onclick = () => gpsOnce((la, lo) => addSite(la, lo));

// ---------------------------------------------------------------- USB GPS (desktop)
const ug = { marker: null, circle: null, followed: false };
if (usbGpsSupported) {
  $("usbGpsBtn").hidden = false;
  $("usbGpsBtn").onclick = () => { renderUsbGps(); $("usbgps").showModal(); };
  $("ugClose").onclick = () => $("usbgps").close();
  $("ugSerial").onclick = () => { $("ugPorts").innerHTML = '<div class="note">Looking for serial ports…</div>'; usbGps.connectSerial(); };
  $("ugGpsd").onclick = () => usbGps.connectGpsd();
  $("ugOff").onclick = () => usbGps.disconnect();
  $("ugCenter").onclick = () => { const p = usbGps.position(); if (p) { map.setView([p.coords.latitude, p.coords.longitude], Math.max(map.getZoom(), 17)); $("usbgps").close(); } };
  $("ugAdd").onclick = () => { const p = usbGps.position(); if (p) { addSite(p.coords.latitude, p.coords.longitude); $("usbgps").close(); } };
  // Electron has no port chooser of its own: list the ports here (likely GPS receivers first)
  usbGps.onPorts = (ports, choose) => {
    const box = $("ugPorts");
    if (!ports.length) { box.innerHTML = '<div class="note">No serial ports found. Plug in the USB GPS, wait a few seconds and press Connect again.</div>'; choose(""); return; }
    const rows = ports.map(p => ({ p, d: describePort(p) })).sort((a, b) => (b.d.likelyGps - a.d.likelyGps) || (b.d.usb - a.d.usb) || (b.d.bluetooth - a.d.bluetooth));
    box.innerHTML = '<div class="note">Choose the GPS port:</div>' + rows.map(({ p, d }) =>
      `<button class="b ug-port" data-id="${esc(p.portId)}">${d.usb ? "🔌" : d.bluetooth ? "🔵" : "🖥"} <b>${esc(p.displayName || p.portName)}</b> <span class="mut">${esc(p.portName)}${d.usb ? " · USB" : d.bluetooth ? " · Bluetooth" : " · built-in"}${d.vendor ? " · " + esc(d.vendor) : ""}${d.likelyGps ? " · GPS" : ""}</span></button>`).join("")
      + '<button class="b" data-id="">Cancel</button>';
    box.querySelectorAll("button").forEach(b => b.onclick = () => { box.innerHTML = ""; choose(b.dataset.id); });
  };
  usbGps.subscribe(renderUsbGps);
}
function renderUsbGps() {
  const g = usbGps, f = g.fix, p = g.position();
  const btn = $("usbGpsBtn");
  btn.classList.toggle("on", g.status === "fix");
  btn.textContent = g.status === "fix" ? `🛰 GPS ±${f1(f.acc)} m` : g.status === "nofix" ? "🛰 GPS: no fix" : "🛰 USB GPS";
  const src = g.kind === "gpsd" ? `gpsd ${esc(g.portInfo?.gpsd || "")}` : g.kind === "serial" ? `serial port${g.baud ? ", " + g.baud + " baud" : ""}` : "";
  const state = { off: "Not connected", connecting: "Connecting…", nofix: "Connected – no fix yet", fix: "Position fix", error: "Problem" }[g.status];
  $("ugState").innerHTML = `<b class="${g.status === "fix" ? "ok" : g.status === "error" ? "bad" : ""}">${state}</b>${src ? ` <span class="mut">(${src})</span>` : ""}`
    + (g.message ? `<div class="note">${esc(g.message)}</div>` : "")
    + (f && g.status === "fix" ? `<div class="ug-fix"><div><span>Position</span><b>${f.lat.toFixed(6)}, ${f.lon.toFixed(6)}</b></div>
       <div><span>Accuracy</span><b>±${f1(f.acc)} m</b></div><div><span>Satellites</span><b>${g.info.sats ?? "–"}</b></div>
       <div><span>HDOP</span><b>${g.info.hdop ?? "–"}</b></div><div><span>Altitude</span><b>${f.alt != null ? f1(f.alt) + " m" : "–"}</b></div>
       <div><span>Fix</span><b>${g.info.mode === 3 ? "3D" : g.info.mode === 2 ? "2D" : "yes"}</b></div></div>`
       : g.status === "nofix" ? `<div class="note">Satellites in use: ${g.info.sats ?? 0}. A first fix can take 1–5 minutes with a clear view of the sky.</div>` : "");
  const on = g.connected || g.status === "connecting";
  $("ugSerial").hidden = $("ugGpsd").hidden = on; $("ugOff").hidden = !on;
  $("ugCenter").disabled = $("ugAdd").disabled = !p;
  if (g.status !== "connecting") $("ugPorts").innerHTML = "";
  // live position on the map
  if (p) {
    const ll = [p.coords.latitude, p.coords.longitude];
    if (!ug.marker) {
      ug.circle = L.circle(ll, { radius: p.coords.accuracy, weight: 1, color: "#1a73e8", fillOpacity: .12, interactive: false }).addTo(map);
      ug.marker = L.circleMarker(ll, { radius: 7, weight: 3, color: "#fff", fillColor: "#1a73e8", fillOpacity: 1 }).bindTooltip("You (USB GPS)").addTo(map);
    } else { ug.marker.setLatLng(ll); ug.circle.setLatLng(ll).setRadius(p.coords.accuracy); }
    if (!ug.followed) { ug.followed = true; map.setView(ll, Math.max(map.getZoom(), 16)); }
  } else if (!g.connected && ug.marker) { ug.marker.remove(); ug.circle.remove(); ug.marker = ug.circle = null; ug.followed = false; }
}

// ---------------------------------------------------------------- links
function renderLinkSelects() {
  const opts = proj.sites.flatMap(s => s.radios.map(r => `<option value="${r.id}">${esc(radioLabel(r.id))}</option>`)).join("");
  const a = $("lnkA").value, b = $("lnkB").value;
  $("lnkA").innerHTML = opts; $("lnkB").innerHTML = opts;
  const has = v => [...$("lnkA").options].some(o => o.value === v);
  if (a && has(a)) $("lnkA").value = a;
  if (b && has(b)) $("lnkB").value = b;
  // default "to" radio: first radio on a different site than "from"
  const sa = findRadio($("lnkA").value)?.site, sb = findRadio($("lnkB").value)?.site;
  if (sa && (!sb || sa === sb)) {
    const other = proj.sites.find(s => s !== sa && s.radios.length);
    if (other) $("lnkB").value = other.radios[0].id;
  }
}
$("lnkA").onchange = renderLinkSelects;
const commonWidths = (ma, mb) => ma.widths.filter(w => mb.widths.includes(w));
// returns the new link, or an error message
function createLink(a, b) {
  if (!a || !b) return "Add at least two sites with radios first.";
  const A = findRadio(a), B = findRadio(b);
  if (A.site === B.site) return "Both radios are on the same site – pick radios on two different sites.";
  if (proj.links.some(l => (l.a === a && l.b === b) || (l.a === b && l.b === a))) return "These radios are already linked.";
  const ws = commonWidths(A.model, B.model), all = ws.length ? ws : A.model.widths;
  const link = { id: uid(), a, b, freq: A.model.fDef, bw: all.includes(20) ? 20 : all[0] };
  proj.links.push(link); persist(); selLink = link.id; renderAll(); ensureTerrain(link);
  return link;
}
function removeLink(id, ask = true) {
  const l = proj.links.find(x => x.id === id); if (!l) return;
  if (ask && !confirm(`Remove the link ${radioLabel(l.a)} ↔ ${radioLabel(l.b)}?`)) return;
  proj.links = proj.links.filter(x => x.id !== id);
  if (selLink === id) selLink = null;
  map.closePopup(); persist(); renderAll();
}
function linkPopup(l, at) {
  const r = results[l.id], box = document.createElement("div");
  box.innerHTML = `<b>${esc(radioLabel(l.a))}</b><br>↔ <b>${esc(radioLabel(l.b))}</b><br>` +
    (r && !r.error ? `<span class="mut">${(r.D / 1000).toFixed(2)} km · RSSI ${f1(Math.min(r.rssiAB, r.rssiBA))} dBm · ~${f1(r.cap.tput, 0)} Mbps</span>` : "") +
    `<div class="row"><button class="b" data-p="det">Details</button><button class="b del" data-p="del">🗑 Remove link</button></div>`;
  box.querySelector('[data-p="det"]').onclick = () => { map.closePopup(); selectLink(l.id); };
  box.querySelector('[data-p="del"]').onclick = () => removeLink(l.id);
  L.popup({ minWidth: 220 }).setLatLng(at).setContent(box).openOn(map);
}
$("lnkAdd").onclick = () => { const r = createLink($("lnkA").value, $("lnkB").value); if (typeof r === "string") alert(r); };
$("delSelLink").onclick = () => selLink && removeLink(selLink);
function renderLinks() {
  if (!proj.links.length) { $("linkList").innerHTML = `<div class="mut">No links yet. Press <b>🔗 Link sites</b> on the map and tap two sites.</div>`; return; }
  $("linkList").innerHTML = proj.links.map(l => {
    const r = results[l.id], ok = r && !r.error;
    return `<div class="si${l.id === selLink ? " on" : ""}" data-link="${l.id}" data-act="sel"><span class="dot" style="background:${linkColor(r)}"></span>
      <b style="font-weight:600">${esc(radioLabel(l.a))}<br><span class="mut">↔</span> ${esc(radioLabel(l.b))}</b>
      <span class="mut" style="text-align:right">${ok ? `${(r.D / 1000).toFixed(2)} km<br>${f1(r.cap.tput, 0)} Mbps` : "–"}</span>
      <button class="b del" data-act="delLink" title="Remove link" style="padding:4px 8px">🗑</button></div>`;
  }).join("");
}
$("linkList").addEventListener("click", e => {
  const row = e.target.closest("[data-link]"), act = e.target.closest("[data-act]")?.dataset.act; if (!row || !act) return;
  e.preventDefault();
  if (act === "sel") selectLink(row.dataset.link);
  if (act === "delLink") removeLink(row.dataset.link);
});
$("linkCfg").addEventListener("change", e => {
  const f = e.target.dataset.lf, l = proj.links.find(x => x.id === selLink); if (!f || !l) return;
  l[f] = +e.target.value; e.target.blur(); persist(); refresh();
});
$("linkList").addEventListener("change", e => {
  const row = e.target.closest("[data-link]"), f = e.target.dataset.lf; if (!row || !f) return;
  const l = proj.links.find(x => x.id === row.dataset.link); l[f] = +e.target.value; persist(); refresh();
});
function selectLink(id) { selLink = id; selSite = null; showPanel("link"); refresh(); ensureTerrain(proj.links.find(l => l.id === id)); }

// ---------------------------------------------------------------- per-link calculation
function calcLink(l) {
  const A = findRadio(l.a), B = findRadio(l.b);
  if (!A || !B) return { error: "Radio missing" };
  const k = +$("kf").value, decl = setting("decl"), clutter = setting("clutter"), misc = setting("misc"), eirpMax = setting("eirpMax");
  const f = l.freq, bw = l.bw, warnings = [];
  if (A.model.family !== B.model.family) warnings.push(`Different radio families (${A.model.family} vs ${B.model.family}) – these normally cannot link to each other.`);
  for (const X of [A, B]) if (f < X.model.fMin || f > X.model.fMax) warnings.push(`${f} GHz is outside the band of ${X.model.name} (${X.model.fMin}–${X.model.fMax} GHz).`);
  if (!A.model.widths.includes(bw) || !B.model.widths.includes(bw)) warnings.push(`${bw} MHz channel width is not supported by both radios.`);
  const D = haversine(A.site.lat, A.site.lon, B.site.lat, B.site.lon), Dkm = D / 1000;
  if (D < 1) return { error: "Sites are at the same position" };
  const terr = proj.terrain[terrainKey(A.site, B.site)];
  const gA = A.site.gnd ?? terr?.[0] ?? 0, gB = B.site.gnd ?? terr?.[terr.length - 1] ?? 0;
  if (A.site.gnd == null && !terr) warnings.push(`Ground elevation of ${A.site.name} unknown – assumed 0 m.`);
  if (B.site.gnd == null && !terr) warnings.push(`Ground elevation of ${B.site.name} unknown – assumed 0 m.`);
  const zA = gA + A.radio.h, zB = gB + B.radio.h;
  const azAB = bearing(A.site.lat, A.site.lon, B.site.lat, B.site.lon), azBA = bearing(B.site.lat, B.site.lon, A.site.lat, A.site.lon);
  const elA = elevAngle(zA, zB, D, k), elB = elevAngle(zB, zA, D, k);
  // link budget both directions
  const eirp = X => { let e = X.radio.tx + X.model.gain - X.radio.cable; return eirpMax > 0 ? Math.min(e, eirpMax) : e; };
  const fspl = 20 * Math.log10(Dkm) + 20 * Math.log10(f * 1000) + 32.44, gas = gasLoss(f) * Dkm;
  const rssiAB = eirp(A) - fspl - gas - misc + B.model.gain - B.radio.cable; // received at B
  const rssiBA = eirp(B) - fspl - gas - misc + A.model.gain - A.radio.cable; // received at A
  const noise = -174 + 10 * Math.log10(bw * 1e6) + 6;
  const snr = Math.min(rssiAB, rssiBA) - noise;
  const cap = capacity(snr, bw, Math.min(A.model.ss, B.model.ss), Math.min(A.model.maxMod, B.model.maxMod));
  const fade = snr - 5;
  // Fresnel clearance along the path
  const lam = 0.299792458 / f, F1mid = Math.sqrt(lam * D / 4), bulgeMid = (D / 2) ** 2 / (2 * k * RE);
  const prof = terr ? terr.map((e, i) => ({ d: D * i / (terr.length - 1), elev: e })) : [{ d: 0, elev: gA }, { d: D, elev: gB }];
  let worst = null, needBoth = 0, needA = 0, needB = 0;
  const pts = prof.map(p => {
    const d1 = p.d, d2 = D - d1, bulge = d1 * d2 / (2 * k * RE);
    const ground = p.elev + bulge + (d1 > 0 && d2 > 0 ? clutter : 0), los = zA + (zB - zA) * d1 / D, r = Math.sqrt(lam * d1 * d2 / D);
    if (d1 > 0 && d2 > 0) {
      const clr = (los - ground) / r, deficit = ground + 0.6 * r - los;
      if (deficit > 0) { needBoth = Math.max(needBoth, deficit); needA = Math.max(needA, deficit / (d2 / D)); needB = Math.max(needB, deficit / (d1 / D)); }
      if (!worst || clr < worst.clr) worst = { clr, d: d1 };
    }
    return { d: d1, g: ground, r, los };
  });
  return { A, B, D, azAB, azBA, elA, elB, zA, zB, eirpA: eirp(A), eirpB: eirp(B), fspl, gas, rssiAB, rssiBA, noise, snr, cap, fade,
           F1mid, bulgeMid, worst, needBoth, needA, needB, decl, pts, hasTerrain: !!terr, warnings, f, bw };
}

function renderDetails() {
  const r = selLink && results[selLink];
  if (!r) { $("results").style.display = "none"; return; }
  $("results").style.display = "block";
  if (r.error) { $("kv").innerHTML = ""; $("resWarn").innerHTML = `<div class="bad">${esc(r.error)}</div>`; return; }
  const nA = esc(r.A.site.name), nB = esc(r.B.site.name), good = (v, g, w) => v >= g ? "ok" : v >= w ? "warn" : "bad";
  $("resTitle").textContent = `${radioLabel(r.A.radio.id)} ↔ ${radioLabel(r.B.radio.id)}`;
  $("resWarn").innerHTML = r.warnings.map(w => `<div class="warn">⚠ ${esc(w)}</div>`).join("");
  $("alignAName").textContent = r.A.site.name; $("alignBName").textContent = r.B.site.name;
  const items = [
    ["Distance", `${(r.D / 1000).toFixed(3)} km`],
    [`Azimuth ${nA} → ${nB}`, `${f1(r.azAB)}° T / ${f1(norm360(r.azAB - r.decl))}° M`],
    [`Azimuth ${nB} → ${nA}`, `${f1(r.azBA)}° T / ${f1(norm360(r.azBA - r.decl))}° M`],
    [`Tilt at ${nA}`, `${r.elA >= 0 ? "+" : ""}${f1(r.elA, 2)}° (${r.elA >= 0 ? "up" : "down"})`],
    [`Tilt at ${nB}`, `${r.elB >= 0 ? "+" : ""}${f1(r.elB, 2)}° (${r.elB >= 0 ? "up" : "down"})`],
    ["Antenna height AMSL", `${f1(r.zA)} / ${f1(r.zB)} m`],
    ["Frequency / width", `${r.f} GHz / ${r.bw} MHz`],
    ["EIRP A / B", `${f1(r.eirpA)} / ${f1(r.eirpB)} dBm`],
    ["Free-space loss", `${f1(r.fspl)} dB` + (r.gas > 0.5 ? ` + ${f1(r.gas)} dB gas` : "")],
    [`Expected RSSI at ${nB}`, `<span class="${good(r.rssiAB, -65, -75)}">${f1(r.rssiAB)} dBm</span>`],
    [`Expected RSSI at ${nA}`, `<span class="${good(r.rssiBA, -65, -75)}">${f1(r.rssiBA)} dBm</span>`],
    ["Noise floor (est.)", `${f1(r.noise)} dBm`],
    ["SNR (worst direction)", `<span class="${good(r.snr, 25, 15)}">${f1(r.snr)} dB</span>`],
    ["Fade margin", `<span class="${good(r.fade, 20, 12)}">${f1(r.fade)} dB</span>`],
    ["Best modulation", r.cap.mcs],
    ["PHY rate", `${f1(r.cap.phy, 0)} Mbps`],
    ["Est. real throughput (aggregate)", `<b class="${r.cap.tput > 0 ? "ok" : "bad"}">${f1(r.cap.tput, 0)} Mbps</b>`],
    ["1st Fresnel radius (mid)", `${f1(r.F1mid)} m`],
    ["Earth bulge (mid)", `${f1(r.bulgeMid)} m`],
    ["Worst clearance", r.worst ? `<span class="${good(r.worst.clr, 0.6, 0)}">${f1(r.worst.clr * 100, 0)} % F1 @ ${(r.worst.d / 1000).toFixed(2)} km</span>` : "–"],
  ];
  $("kv").innerHTML = items.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join("");
  const lk = proj.links.find(x => x.id === selLink), cw = commonWidths(r.A.model, r.B.model), ws = cw.length ? cw : r.A.model.widths;
  if (document.activeElement?.closest("#linkCfg") == null)
    $("linkCfg").innerHTML = `<div><label>Frequency (GHz)</label><input data-lf="freq" type="number" step="any" value="${lk.freq}"></div>
      <div><label>Channel width (MHz)</label><select data-lf="bw">${ws.map(w => `<option ${w == lk.bw ? "selected" : ""}>${w}</option>`).join("")}</select></div>`;
  $("heightAdvice").innerHTML = r.needBoth > 0
    ? `<div class="bad">⚠ Path does not have 60 % Fresnel clearance${r.hasTerrain ? "" : " (end points only – terrain not loaded yet)"}.</div>
       <div>Raise <b>both</b> radios by <b>${f1(r.needBoth)} m</b>, or only ${nA} by <b>${f1(r.needA)} m</b>, or only ${nB} by <b>${f1(r.needB)} m</b>.</div>`
    : `<div class="ok">✔ 60 % first-Fresnel clearance met${r.hasTerrain ? "" : " at end points (terrain not loaded yet)"}.</div>`;
  drawProfile(r);
}
$("refetch").onclick = () => { const l = proj.links.find(x => x.id === selLink); if (l) ensureTerrain(l, true); };
$("alignA").onclick = () => goAlign(selLink, "a");
$("alignB").onclick = () => goAlign(selLink, "b");

function drawProfile(L0) {
  const c = $("prof"), x = c.getContext("2d"); if (!L0 || L0.error || !c.clientWidth) return;
  c.width = c.clientWidth * devicePixelRatio; c.height = 260 * devicePixelRatio; x.scale(devicePixelRatio, devicePixelRatio);
  const W = c.clientWidth, H = 260, pad = 34, pts = L0.pts;
  const ys = pts.flatMap(p => [p.g, p.los + p.r, p.los - p.r]);
  const ymin = Math.min(...ys) - 5, ymax = Math.max(...ys) + 5;
  const X = d => pad + d / L0.D * (W - pad - 8), Y = v => H - 20 - (v - ymin) / (ymax - ymin) * (H - 30);
  const mut = css("mut"), grid = css("line");
  x.fillStyle = mut; x.font = "10px sans-serif";
  for (let i = 0; i <= 4; i++) { const v = ymin + (ymax - ymin) * i / 4; x.fillText(v.toFixed(0), 2, Y(v) + 3); x.fillStyle = grid; x.fillRect(pad, Y(v), W, 1); x.fillStyle = mut; }
  x.fillText(L0.A.site.name, pad, H - 5); const tb = L0.B.site.name; x.fillText(tb, W - x.measureText(tb).width - 4, H - 5);
  x.fillText((L0.D / 1000).toFixed(2) + " km", W / 2 - 20, H - 5);
  x.beginPath(); x.moveTo(X(0), H - 20); pts.forEach(p => x.lineTo(X(p.d), Y(p.g))); x.lineTo(X(L0.D), H - 20); x.fillStyle = css("terrain"); x.fill();
  const line = (fn, col, dash) => { x.beginPath(); x.setLineDash(dash || []); pts.forEach((p, i) => i ? x.lineTo(X(p.d), Y(fn(p))) : x.moveTo(X(p.d), Y(fn(p)))); x.strokeStyle = col; x.lineWidth = 1.5; x.stroke(); x.setLineDash([]); };
  const fr = css("fresnel");
  line(p => p.los, css("acc")); line(p => p.los + p.r, fr, [4, 4]); line(p => p.los - p.r, fr, [4, 4]); line(p => p.los - 0.6 * p.r, css("warn"), [2, 3]);
  x.fillStyle = css("bad"); pts.forEach(p => { if (p.g > p.los - 0.6 * p.r && p.d > 0 && p.d < L0.D) x.fillRect(X(p.d) - 2, Y(p.g) - 2, 4, 4); });
}
addEventListener("resize", () => renderDetails());

// recompute everything that depends on the project (but keep the site editor as is, so typing isn't interrupted)
function refresh() {
  results = Object.fromEntries(proj.links.map(l => [l.id, calcLink(l)]));
  if (selLink && !results[selLink]) selLink = null;
  drawMap(); renderLinks(); renderDetails(); renderAlignOptions(); renderSiteIndex(); renderSiteLinks(proj.sites.find(s => s.id === selSite));
}
function renderAll() { renderSites(); renderLinkSelects(); refresh(); }

// ---------------------------------------------------------------- side panel (overview / site / link) – Design Center style
let selSite = null;
function showPanel(view) {
  for (const v of ["overview", "site", "link"]) $("pv-" + v).hidden = v !== view;
  $("panel").scrollTop = 0;
  if (view !== "overview" && innerWidth <= 860) $("panel").scrollIntoView({ behavior: "smooth" }); // phones: panel is under the map
}
function selectSite(id) { selSite = id; selLink = null; showPanel("site"); renderAll(); }
function backToOverview() { selSite = null; selLink = null; showPanel("overview"); renderAll(); }
document.querySelectorAll("[data-back]").forEach(b => b.onclick = backToOverview);
addEventListener("keydown", e => { if (e.key === "Escape" && !linkMode && !addMode && !$("picker").open && (selSite || selLink)) backToOverview(); });

function renderSiteIndex() {
  $("siteCount").textContent = proj.sites.length ? `(${proj.sites.length})` : "";
  $("linkCount").textContent = proj.links.length ? `(${proj.links.length})` : "";
  $("siteIndex").innerHTML = proj.sites.length ? proj.sites.map(s => {
    const ids = new Set(s.radios.map(r => r.id)), n = proj.links.filter(l => ids.has(l.a) || ids.has(l.b)).length;
    return `<div class="si" data-site="${s.id}"><span>📍</span><b>${esc(s.name)}</b><span class="mut">${s.radios.length} radio${s.radios.length === 1 ? "" : "s"} · ${n} link${n === 1 ? "" : "s"}</span><span>›</span></div>`;
  }).join("") : `<div class="mut">No sites yet. Press <b>➕ Add site</b> on the map and tap where the site goes, or right-click the map.</div>`;
}
$("siteIndex").addEventListener("click", e => { const d = e.target.closest("[data-site]"); if (d) { selectSite(d.dataset.site); const s = proj.sites.find(x => x.id === d.dataset.site); map.panTo([s.lat, s.lon]); } });

// links of the selected site, with remove and "link to another site"
function renderSiteLinks(s) {
  if (!s) { $("siteLinks").innerHTML = ""; return; }
  const ids = new Set(s.radios.map(r => r.id)), ls = proj.links.filter(l => ids.has(l.a) || ids.has(l.b));
  $("siteLinks").innerHTML = `<div class="card" style="margin-top:10px"><h2>Links from ${esc(s.name)} (${ls.length})</h2>` +
    ls.map(l => { const r = results[l.id], other = ids.has(l.a) ? l.b : l.a;
      return `<div class="si" data-link="${l.id}"><span class="dot" style="background:${linkColor(r)}"></span><b>↔ ${esc(radioLabel(other))}</b>
        <span class="mut">${r && !r.error ? (r.D / 1000).toFixed(2) + " km" : ""}</span><button class="b del" data-act="rm" title="Remove link">🗑</button></div>`; }).join("") +
    `<div class="row"><button class="b p" data-act="linkFrom">🔗 Link to another site</button></div></div>`;
}
$("siteLinks").addEventListener("click", e => {
  const act = e.target.closest("[data-act]")?.dataset.act, row = e.target.closest("[data-link]");
  if (act === "linkFrom") { setLinkMode({ from: selSite }); return; }
  if (act === "rm" && row) { removeLink(row.dataset.link); return; }
  if (row) selectLink(row.dataset.link);
});

// workspace fills the window between header and bottom bar
function sizeWorkspace() {
  const h = innerHeight - document.querySelector("header").offsetHeight - document.querySelector("nav").offsetHeight;
  document.documentElement.style.setProperty("--ws-h", Math.max(360, h) + "px");
  map.invalidateSize();
}
addEventListener("resize", sizeWorkspace);

// ---- full-screen map: ⛶ button under the zoom buttons. The map fills the app window (and, where the
// system allows, the whole screen); ⤡ or Esc goes back. Site/link details show again when you exit.
const fsBtn = L.Control.extend({
  options: { position: "topleft" },
  onAdd() {
    const box = L.DomUtil.create("div", "leaflet-bar"), a = L.DomUtil.create("a", "map-fs", box);
    a.href = "#"; a.setAttribute("role", "button");
    L.DomEvent.disableClickPropagation(box);
    L.DomEvent.on(a, "click", e => { L.DomEvent.preventDefault(e); setMapFull(!mapFull); });
    this.a = a; return box;
  },
});
const fsCtl = new fsBtn().addTo(map);
let mapFull = false;
function setMapFull(on) {
  if (on === mapFull) return;
  mapFull = on;
  document.querySelector(".ws-map").classList.toggle("full", on); document.body.classList.toggle("map-full", on);
  fsCtl.a.textContent = on ? "⤡" : "⛶";
  fsCtl.a.title = on ? "Exit full screen (Esc)" : "Full screen map";
  fsCtl.a.setAttribute("aria-label", fsCtl.a.title);
  const de = document.documentElement;
  if (on && de.requestFullscreen && !document.fullscreenElement) de.requestFullscreen({ navigationUI: "hide" }).catch(() => { }); // app window is enough if refused
  if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => { });
  setTimeout(() => map.invalidateSize(), 60); setTimeout(() => map.invalidateSize(), 400);
}
Object.assign(fsCtl.a, { textContent: "⛶", title: "Full screen map" }); fsCtl.a.setAttribute("aria-label", "Full screen map");
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && mapFull) setMapFull(false); });
addEventListener("keydown", e => { if (e.key === "Escape" && mapFull && !document.querySelector("dialog[open]")) setMapFull(false); });
// switching tab ends full screen
document.querySelectorAll("nav [data-tab]").forEach(b => b.addEventListener("click", () => setMapFull(false)));

// ---------------------------------------------------------------- radio picker (product catalog)
const PK_KINDS = { "": "All", ptp: "📡 Backhaul / PtP", sector: "📶 Sector / AP", cpe: "🏠 Client / CPE", mmw: "⚡ 24–60 GHz" };
let pk = { kind: "", vendor: "", onPick: null, current: null };
function openPicker({ title, current = null, onPick }) {
  pk = { kind: pk.kind, vendor: pk.vendor, onPick, current };
  $("pkTitle").textContent = title; $("pkSearch").value = "";
  $("picker").showModal(); renderPicker(); $("pkSearch").focus();
}
function renderPicker() {
  const all = allRadios(), vendors = [...new Set(all.map(r => r.vendor))];
  $("pkKinds").innerHTML = Object.entries(PK_KINDS).map(([k, t]) => `<button data-kind="${k}" class="${pk.kind === k ? "on" : ""}">${t}</button>`).join("");
  $("pkVendors").innerHTML = [["", "All vendors"], ...vendors.map(v => [v, v])].map(([v, t]) => `<button data-vendor="${esc(v)}" class="${pk.vendor === v ? "on" : ""}">${esc(t)}</button>`).join("");
  const words = $("pkSearch").value.toLowerCase().split(/\s+/).filter(Boolean);
  const list = all.filter(r => (!pk.vendor || r.vendor === pk.vendor) &&
      (!pk.kind || (pk.kind === "mmw" ? r.fDef >= 20 : r.kind === pk.kind)) &&
      words.every(w => `${r.vendor} ${r.name} ${r.family} ${r.fMin}-${r.fMax} ghz ${r.kind} ${r.gain}dbi`.toLowerCase().includes(w)))
    .sort((a, b) => (a.id === pk.current ? -1 : b.id === pk.current ? 1 : 0) || a.vendor.localeCompare(b.vendor) || a.family.localeCompare(b.family) || b.gain - a.gain);
  $("pkList").innerHTML = list.length ? list.map(r => `<button class="pk-item${r.id === pk.current ? " cur" : ""}" data-id="${esc(r.id)}">
      <span class="k">${KIND_ICON[r.kind] || "📻"}</span><b>${esc(r.name)}</b>${r.custom ? ' <span class="tag">custom</span>' : ""}
      <small>${esc(r.vendor)} · ${esc(r.family)}</small><small>${r.fMin}–${r.fMax} GHz · ${r.gain} dBi · ${r.beam}° · ${r.tx} dBm</small></button>`).join("")
    : `<div class="mut">No model matches. Clear the search or filters, or add your own in the Radios tab.</div>`;
}
$("pkSearch").oninput = renderPicker;
$("pkKinds").onclick = e => { const b = e.target.closest("[data-kind]"); if (b) { pk.kind = b.dataset.kind; renderPicker(); } };
$("pkVendors").onclick = e => { const b = e.target.closest("[data-vendor]"); if (b) { pk.vendor = b.dataset.vendor; renderPicker(); } };
$("pkList").onclick = e => { const b = e.target.closest("[data-id]"); if (!b) return; const m = radioById(b.dataset.id), cb = pk.onPick; $("picker").close(); cb?.(m); };
$("pkSearch").addEventListener("keydown", e => { if (e.key === "Enter") $("pkList").querySelector("[data-id]")?.click(); });
$("pkClose").onclick = () => $("picker").close();
$("picker").addEventListener("click", e => { if (e.target === $("picker")) $("picker").close(); }); // click outside

// ---------------------------------------------------------------- projects: save / load / export / import
const projects = () => JSON.parse(localStorage.getItem("projects") || "{}");
function renderProjList() { $("projList").innerHTML = `<option value="">Open saved…</option>` + Object.keys(projects()).map(k => `<option value="${esc(k)}">${esc(k)}</option>`).join(""); }
function openProject(p) {
  proj = { ...emptyProject(), ...p }; selLink = proj.links[0]?.id || null;
  $("projName").value = proj.name || ""; loadSettings(); persist(); renderAll(); fitMap();
  proj.links.forEach(l => ensureTerrain(l));
}
$("projSave").onclick = () => {
  const n = $("projName").value.trim() || prompt("Project name?"); if (!n) return;
  proj.name = n; $("projName").value = n; const all = projects(); all[n] = proj;
  localStorage.setItem("projects", JSON.stringify(all)); persist(); renderProjList();
};
$("projList").onchange = () => { const p = projects()[$("projList").value]; if (p) openProject(p); $("projList").value = ""; };
$("projNew").onclick = () => { if (confirm("Start a new empty project? (Save the current one first if you need it.)")) openProject(emptyProject()); };
$("projExport").onclick = () => {
  const blob = new Blob([JSON.stringify(proj, null, 1)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = (proj.name || "linkalign-project") + ".json"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
$("projImport").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { const p = JSON.parse(await f.text()); if (!Array.isArray(p.sites) || !Array.isArray(p.links)) throw new Error("not a LinkAlign project"); openProject(p); }
  catch (err) { alert("Import failed: " + err.message); }
  e.target.value = "";
};

// ---------------------------------------------------------------- UISP Design Center (KMZ/KML exchange)
function download(blob, filename) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
$("uispImport").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  e.target.value = "";
  $("uispStatus").textContent = `Reading ${f.name}…`;
  try {
    const { project, stats } = await importDesignFile(f, allRadios(), uid);
    // save it as a project under a free name, then open it
    const all = projects();
    let n = project.name, i = 2; while (all[n]) n = `${project.name} (${i++})`;
    project.name = n; all[n] = project; localStorage.setItem("projects", JSON.stringify(all));
    openProject(project); renderProjList();
    proj.sites.filter(s => s.gnd == null).forEach(s => fetchGround(s));
    const nr = project.sites.reduce((t, s) => t + s.radios.length, 0);
    $("uispStatus").innerHTML = `Imported and saved as <b>${esc(n)}</b>: ${project.sites.length} sites, ${nr} radios, ${project.links.length} links.` +
      (stats.designCenter
        ? ` Positions, heights, ground elevations and terrain come from Design Center. Its export has no radio models or frequencies, so ${stats.guessed} radio(s) got a stand-in (sector for APs, LiteBeam 5AC Gen2 for their clients, PowerBeam 5AC Gen2 for backhauls) and links use ${esc(String(project.links[0]?.freq ?? 5.8))} GHz / 20 MHz – set the real models and channels.`
        : nr > stats.matched ? ` ${nr - stats.matched} radio(s) had no recognised model and use ${esc(BUILTIN_RADIOS[0].name)}. Check them below.` : "") +
      (stats.skipped ? ` ${stats.skipped} item(s) skipped.` : "");
  } catch (err) { $("uispStatus").textContent = "Import failed: " + err.message; }
};
$("uispExport").onclick = () => {
  if (!proj.sites.length) return alert("Nothing to export: the project has no sites.");
  const info = id => { const r = results[id]; return { color: EXPORT_COLORS[linkStatus(r)], summary: r && !r.error ? `${(r.D / 1000).toFixed(2)} km, RSSI ${f1(Math.min(r.rssiAB, r.rssiBA))} dBm, ~${f1(r.cap.tput, 0)} Mbps` : "" }; };
  download(projectToKmz(proj, radioById, info), (proj.name || "linkalign-project") + ".kmz");
};

// ---------------------------------------------------------------- radio library tab
let editingId = null;
let showHidden = false;
function renderLibrary() {
  const hidden = hiddenRadios(), all = allRadios(showHidden), q = $("libSearch").value.toLowerCase(), fam = $("libFamily").value;
  $("libHiddenBtn").textContent = showHidden ? "Hide the hidden models" : `Show hidden models (${hidden.size})`;
  $("libHiddenBtn").style.display = hidden.size || showHidden ? "" : "none";
  const fams = [...new Set(all.map(r => r.family))];
  const cur = $("libFamily").value;
  $("libFamily").innerHTML = `<option value="">All families</option>` + fams.map(f => `<option ${f === cur ? "selected" : ""}>${esc(f)}</option>`).join("");
  $("famList").innerHTML = fams.map(f => `<option value="${esc(f)}">`).join("");
  const used = new Set(proj.sites.flatMap(s => s.radios.map(r => r.model)));
  const rows = all.filter(r => (!fam || r.family === fam) && (!q || `${r.vendor} ${r.name} ${r.family} ${r.fDef}`.toLowerCase().includes(q)));
  $("libTable").innerHTML = `<tr><th>Model</th><th>Family</th><th>Band GHz</th><th>Gain</th><th>Tx</th><th>Beam</th><th>Widths</th><th></th></tr>` + rows.map(r => `
    <tr${hidden.has(r.id) ? ' class="mut" style="opacity:.6"' : ""}><td>${esc(r.name)} ${r.custom ? '<span class="tag">custom</span>' : ""}${used.has(r.id) ? '<span class="tag in">in use</span>' : ""}${hidden.has(r.id) ? '<span class="tag">hidden</span>' : ""}<br><span class="mut">${esc(r.vendor)} · ${r.kind}</span></td>
    <td>${esc(r.family)}</td><td>${r.fMin}–${r.fMax}</td><td>${r.gain} dBi</td><td>${r.tx} dBm</td><td>${r.beam}°</td><td>${r.widths.join("/")}</td>
    <td style="white-space:nowrap"><button class="b" data-lib="dup" data-id="${esc(r.id)}" title="Duplicate">⧉</button>${r.custom ? ` <button class="b" data-lib="edit" data-id="${esc(r.id)}" title="Edit">✎</button> <button class="b del" data-lib="del" data-id="${esc(r.id)}" title="Delete">🗑</button>` : hidden.has(r.id) ? ` <button class="b" data-lib="unhide" data-id="${esc(r.id)}" title="Show this model again">↺ Restore</button>` : ` <button class="b del" data-lib="hide" data-id="${esc(r.id)}" title="Remove from the lists (can be restored)">🗑</button>`}</td></tr>`).join("");
}
$("libSearch").oninput = renderLibrary; $("libFamily").onchange = renderLibrary;
$("libHiddenBtn").onclick = () => { showHidden = !showHidden; renderLibrary(); };
const RF = { rfName: "name", rfVendor: "vendor", rfFamily: "family", rfKind: "kind", rfFmin: "fMin", rfFmax: "fMax", rfFdef: "fDef", rfGain: "gain", rfTx: "tx", rfBeam: "beam", rfMod: "maxMod", rfSs: "ss" };
function fillForm(r, title) {
  for (const [el, k] of Object.entries(RF)) $(el).value = r[k];
  $("rfWidths").value = r.widths.join(","); $("libFormTitle").textContent = title;
  $("libFormCard").scrollIntoView({ behavior: "smooth" });
}
$("libTable").addEventListener("click", e => {
  const b = e.target.closest("[data-lib]"); if (!b) return;
  const r = allRadios(true).find(x => x.id === b.dataset.id);
  if (b.dataset.lib === "hide") {
    const users = proj.sites.flatMap(s => s.radios).filter(x => x.model === r.id);
    if (users.length) return alert(`"${r.name}" is used by ${users.length} radio(s) in this project. Change them to another model first.`);
    setRadioHidden(r.id, true); renderLibrary(); return;
  }
  if (b.dataset.lib === "unhide") { setRadioHidden(r.id, false); renderLibrary(); return; }
  if (b.dataset.lib === "dup") { editingId = null; fillForm({ ...r, name: r.name + " (copy)", vendor: r.vendor }, "Add custom radio (copy)"); }
  if (b.dataset.lib === "edit") { editingId = r.id; fillForm(r, "Edit custom radio"); }
  if (b.dataset.lib === "del") {
    const users = proj.sites.flatMap(s => s.radios).filter(x => x.model === r.id);
    if (users.length) return alert(`"${r.name}" is used by ${users.length} radio(s) in this project. Change them to another model first.`);
    if (!confirm(`Delete "${r.name}" from your library?`)) return;
    saveCustomRadios(customRadios().filter(x => x.id !== r.id)); renderLibrary(); renderSites();
  }
});
$("rfCancel").onclick = () => { editingId = null; $("libFormTitle").textContent = "Add custom radio"; $("rfName").value = ""; };
$("rfSave").onclick = () => {
  const r = { id: editingId || "c-" + uid() };
  for (const [el, k] of Object.entries(RF)) r[k] = ["name", "vendor", "family", "kind"].includes(k) ? $(el).value.trim() : +$(el).value;
  r.widths = $("rfWidths").value.split(/[,\s]+/).map(Number).filter(w => w > 0);
  const bad = !r.name ? "Enter a model name." : !r.family ? "Enter a family." : !(r.fMin > 0 && r.fMax > r.fMin) ? "Band min/max are invalid."
    : !(r.fDef >= r.fMin && r.fDef <= r.fMax) ? "Default frequency must be inside the band." : !r.widths.length ? "Enter at least one channel width." : !(r.gain > 0) ? "Enter the antenna gain." : "";
  if (bad) return alert(bad);
  const list = customRadios(), i = list.findIndex(x => x.id === r.id);
  if (i >= 0) list[i] = r; else list.push(r);
  saveCustomRadios(list); editingId = null; $("rfCancel").onclick();
  renderLibrary(); renderSites(); refresh();
  alert(`Saved "${r.name}". It is now available in every site's radio list.`);
};
document.querySelector('[data-tab="radios"]').addEventListener("click", renderLibrary);

// ---------------------------------------------------------------- live alignment target
let alignCtx = null; // {res, end}
function renderAlignOptions() {
  const cur = $("side").value;
  $("side").innerHTML = proj.links.length ? proj.links.flatMap(l => {
    const r = results[l.id]; if (!r || r.error) return [];
    return [`<option value="${l.id}|a">At ${esc(r.A.site.name)} → aim at ${esc(r.B.site.name)}</option>`, `<option value="${l.id}|b">At ${esc(r.B.site.name)} → aim at ${esc(r.A.site.name)}</option>`];
  }).join("") : `<option value="">No links – create one in the Plan tab</option>`;
  if (cur && [...$("side").options].some(o => o.value === cur)) $("side").value = cur;
  syncAlignTarget();
}
function syncAlignTarget() {
  const [id, end] = ($("side").value || "").split("|"); const r = results[id];
  if (!r || r.error) { alignCtx = null; return; }
  alignCtx = { res: r, end, link: id };
  $("tAz").value = norm360((end === "a" ? r.azAB : r.azBA) - r.decl).toFixed(1);
  $("tEl").value = (end === "a" ? r.elA : r.elB).toFixed(2);
}
$("side").onchange = () => { syncAlignTarget(); sigPeakV = null; renderSigMeter(); };

// ---------------------------------------------------------------- colour signal meter (Align tab)
// Colour = how close the signal is to what this link should get: the radio's own "ideal signal" when it
// reports one, else the plan's expected signal for the end being aligned, else fixed dBm thresholds.
let sigPeakV = null, sigHist = [], sigFrom = null;
const SIG_COLORS = { 4: "#1e9e4a", 3: "#7cb342", 2: "#e5c22c", 1: "#e8721c", 0: "#c62828" };
function sigReading() {
  if (netSess && netLast?.signal != null) {
    const s = netLast;
    return { v: s.signal, chains: s.chains || [], src: `live from ${s.hostname || netSess.host}`, ideal: s.idealSignal ?? null, far: s.remote };
  }
  const r0 = parseFloat($("r0").value), r1 = parseFloat($("r1").value);
  if (isNaN(r0)) return null;
  const chains = isNaN(r1) ? [r0] : [r0, r1];
  return { v: chains.length > 1 ? Math.max(...chains) : r0, chains, src: "typed in the peaking log" };
}
function renderSigMeter() {
  const r = sigReading(), show = (id, on) => $(id).style.display = on ? "block" : "none";
  if (!r) {
    $("sigVal").textContent = "–"; $("sigLabel").textContent = "No signal yet"; $("sigSrc").textContent = "";
    $("sigSub").textContent = "Connect to the radio in the Network tab, or type the RSSI in the peaking log below.";
    $("sigMeter").style.setProperty("--sigc", "#888"); ["sigMark", "sigPeak", "sigTarget"].forEach(id => show(id, false)); $("sigFar").textContent = "";
    $("sigLo").textContent = $("sigHi").textContent = ""; return;
  }
  const v = r.v, now = Date.now(), from = r.src;
  if (from !== sigFrom) { sigFrom = from; sigPeakV = null; sigHist = []; } // new source: start peak and trend afresh
  const planExp = alignCtx ? (alignCtx.end === "a" ? alignCtx.res.rssiBA : alignCtx.res.rssiAB) : null;
  const target = r.ideal ?? planExp, tName = r.ideal != null ? "the radio's ideal signal" : "the plan";
  // level 0–4 (red → green)
  let lvl, label, gap = null;
  if (target != null) {
    gap = target - v;
    lvl = gap <= 3 ? 4 : gap <= 6 ? 3 : gap <= 10 ? 2 : gap <= 15 ? 1 : 0;
    label = ["Poor – probably a side lobe or blocked", "Weak – off the main beam", "Keep peaking", "Nearly there", "Aligned"][lvl];
  } else {
    lvl = v >= -55 ? 4 : v >= -62 ? 3 : v >= -70 ? 2 : v >= -78 ? 1 : 0;
    label = ["Poor", "Weak", "Fair – keep peaking", "Good", "Excellent"][lvl];
  }
  if (sigPeakV == null || v > sigPeakV) sigPeakV = v;
  sigHist.push({ t: now, v }); sigHist = sigHist.filter(h => now - h.t < 6000);
  const old = sigHist[0], trend = old && now - old.t > 2000 ? v - old.v : 0;
  // bar scale: 30 dB below the target to 5 dB above it (or −90 … −40 dBm)
  const hi = target != null ? Math.round(target) + 5 : -40, lo = hi - 35, pos = x => Math.max(0, Math.min(100, (x - lo) / (hi - lo) * 100)) + "%";
  $("sigMeter").style.setProperty("--sigc", SIG_COLORS[lvl]);
  $("sigVal").textContent = `${f1(v, 0)} dBm`;
  $("sigLabel").textContent = label + (trend >= 3 ? "  ↑ rising" : trend <= -3 ? "  ↓ falling" : "");
  $("sigSrc").textContent = r.src;
  $("sigSub").textContent = (gap != null ? `${f1(Math.abs(gap), 0)} dB ${gap > 0 ? "below" : "above"} ${tName} (${f1(target, 0)} dBm)` : "No plan target – choose the link end above for a better scale") +
    ` · peak ${f1(sigPeakV, 0)} dBm` + (sigPeakV - v >= 3 ? ` – now ${f1(sigPeakV - v, 0)} dB below the peak, go back` : "");
  $("sigMark").style.left = pos(v); $("sigPeak").style.left = pos(sigPeakV); show("sigMark", true); show("sigPeak", sigPeakV - v >= 2);
  if (target != null) { $("sigTarget").style.left = pos(target); show("sigTarget", true); } else show("sigTarget", false);
  $("sigLo").textContent = `${lo}`; $("sigHi").textContent = `${hi} dBm`;
  const notes = [];
  if (r.chains.length > 1 && Math.abs(r.chains[0] - r.chains[1]) > 5) notes.push(`⚠ Chains ${r.chains.map(c => f1(c, 0)).join(" / ")} dBm are ${f1(Math.abs(r.chains[0] - r.chains[1]), 0)} dB apart: check polarization, feed and connectors.`);
  else if (r.chains.length > 1) notes.push(`Chains ${r.chains.map(c => f1(c, 0)).join(" / ")} dBm`);
  if (r.far?.signal != null) notes.push(`Far end receives ${f1(r.far.signal, 0)} dBm.`);
  $("sigFar").textContent = notes.join(" · ");
  if (lvl === 4 && $("sigMeter").dataset.lvl !== "4") { $("sigMeter").classList.remove("flash"); void $("sigMeter").offsetWidth; $("sigMeter").classList.add("flash"); }
  $("sigMeter").dataset.lvl = lvl;
}
$("sigReset").onclick = () => { sigPeakV = null; sigHist = []; renderSigMeter(); };
["r0", "r1"].forEach(id => $(id).addEventListener("input", () => { if (!netSess) renderSigMeter(); }));
setTimeout(renderSigMeter); // after the network state below is declared
function goAlign(id, end) {
  if (!id) return; $("side").value = `${id}|${end}`; syncAlignTarget();
  document.querySelector('[data-tab="align"]').click(); scrollTo(0, 0);
}

// first render
loadSettings(); $("projName").value = proj.name || ""; renderProjList(); renderAll();
if (!selLink && proj.links.length) selLink = proj.links[0].id;
document.body.dataset.tab = "plan"; sizeWorkspace(); showPanel("overview");
if (proj.sites.length) { fitMap(); refresh(); proj.links.forEach(l => ensureTerrain(l)); }

// ---------------------------------------------------------------- live alignment (sensors)
let sens = { head: null, el: null, roll: null, src: "" }, sinH = 0, cosH = 1, elS = 0, rollS = 0, first = true;
let cal = JSON.parse(localStorage.getItem("cal") || '{"az":0,"el":0}');
function onOrient(e, absolute) {
  let alpha = e.alpha;
  if (e.webkitCompassHeading != null) { alpha = 360 - e.webkitCompassHeading; sens.src = "iOS compass"; }
  else if (absolute || e.absolute) sens.src = "Absolute orientation";
  else { sens.src = "Relative only – compass unavailable"; }
  if (alpha == null || e.beta == null) return;
  const a = alpha * D2R, b = e.beta * D2R, g = (e.gamma || 0) * D2R;
  const cA = Math.cos(a), sA = Math.sin(a), cB = Math.cos(b), sB = Math.sin(b), cG = Math.cos(g), sG = Math.sin(g);
  // pointing vector of the back camera (-Z of device) in East-North-Up frame
  const vx = -(cA * sG + sA * sB * cG), vy = -(sA * sG - cA * sB * cG), vz = -(cB * cG);
  const head = norm360(Math.atan2(vx, vy) * R2D), el = Math.asin(Math.max(-1, Math.min(1, vz))) * R2D;
  const roll = Math.asin(Math.max(-1, Math.min(1, -cB * sG))) * R2D;
  const k = first ? 1 : 0.15; first = false;
  sinH += (Math.sin(head * D2R) - sinH) * k; cosH += (Math.cos(head * D2R) - cosH) * k;
  elS += (el - elS) * k; rollS += (roll - rollS) * k;
  sens.head = norm360(Math.atan2(sinH, cosH) * R2D + cal.az);
  sens.el = elS + cal.el + (num("offAng") || 0);
  sens.roll = rollS;
}
let hasAbs = false;
async function startSensors() {
  try { if (typeof DeviceOrientationEvent?.requestPermission === "function") { const r = await DeviceOrientationEvent.requestPermission(); if (r !== "granted") throw new Error("permission denied"); } }
  catch (e) { $("lock").textContent = "Sensor permission: " + e.message; return; }
  if ("ondeviceorientationabsolute" in window) addEventListener("deviceorientationabsolute", e => { hasAbs = true; onOrient(e, true); });
  addEventListener("deviceorientation", e => { if (!hasAbs) onOrient(e, false); });
  try { await navigator.wakeLock?.request("screen"); } catch { }
  $("startSens").textContent = "Sensors running"; $("startSens").disabled = true;
  requestAnimationFrame(ui);
}
$("startSens").onclick = startSensors;
$("calNow").onclick = () => {
  if (sens.head == null) return;
  cal.az += wrap180(num("tAz") - sens.head); cal.el += num("tEl") - sens.el;
  localStorage.setItem("cal", JSON.stringify(cal));
};
$("calReset").onclick = () => { cal = { az: 0, el: 0 }; localStorage.setItem("cal", JSON.stringify(cal)); };

// audio guide: pitch rises as you get closer, steady tone when locked
let ac = null, osc = null, gain = null, beep = false;
$("beepBtn").onclick = () => {
  beep = !beep; $("beepBtn").textContent = "🔈 Tone: " + (beep ? "on" : "off");
  if (beep && !ac) { ac = new AudioContext(); osc = ac.createOscillator(); gain = ac.createGain(); gain.gain.value = 0; osc.connect(gain).connect(ac.destination); osc.start(); }
  if (!beep && gain) gain.gain.value = 0;
};

// voice guide: speaks one instruction at a time – pan first, then tilt, then the signal once on target
let voice = false, vLastKey = "", vLastAt = 0, vStage = "";
const VOICE_GAP = 2500, VOICE_REPEAT = 8000; // ms between instructions / before repeating the same one
function sayDeg(x) {
  const v = x >= 10 ? Math.round(x) : x >= 2 ? Math.round(x * 2) / 2 : Math.round(x * 10) / 10;
  return `${v} ${v === 1 ? "degree" : "degrees"}`;
}
const qDeg = x => x >= 10 ? Math.round(x / 2) * 2 : x >= 2 ? Math.round(x) : Math.round(x * 4) / 4; // change needed before re-speaking
function voiceInstruction(dAz, dEl, tol) {
  const aAz = Math.abs(dAz), aEl = Math.abs(dEl);
  if (aAz > tol) {
    const dir = dAz > 0 ? "right" : "left";
    if (aAz > 90) return { key: "pan-" + dir + "-far", stage: "pan", text: `Turn ${dir}. More than 90 degrees to go.` };
    return { key: `pan-${dir}-${qDeg(aAz)}`, stage: "pan", text: `${dir === "right" ? "Right" : "Left"} ${sayDeg(aAz)}` };
  }
  if (aEl > tol) {
    const dir = dEl > 0 ? "up" : "down";
    return { key: `tilt-${dir}-${qDeg(aEl)}`, stage: "tilt", text: `Tilt ${dir} ${sayDeg(aEl)}` };
  }
  const sig = netLast?.signal;
  return { key: "lock" + (sig != null ? Math.round(sig) : ""), stage: "lock", text: sig != null ? `Signal minus ${Math.abs(Math.round(sig))}` : "On target. Hold it." };
}
function voiceTick(dAz, dEl, tol) {
  if (speech.busy) return;
  const now = Date.now(), ins = voiceInstruction(dAz, dEl, tol);
  if (now - vLastAt < VOICE_GAP) return;
  if (ins.key === vLastKey && now - vLastAt < (ins.stage === "lock" ? VOICE_REPEAT * 1.5 : VOICE_REPEAT)) return;
  let text = ins.text;
  if (ins.stage !== vStage) { // announce stage changes
    if (ins.stage === "tilt" && vStage === "pan") text = "Pan is good. " + text;
    if (ins.stage === "lock") text = "On target. Lock the bolts. " + (netLast?.signal != null ? text : "Now peak on signal.");
    if (ins.stage === "pan" && vStage === "lock") text = "Moved off target. " + text;
    vStage = ins.stage;
  }
  vLastKey = ins.key; vLastAt = now;
  speech.say(text).then(() => { vLastAt = Date.now(); });
}
$("voiceBtn").onclick = async () => {
  voice = !voice; $("voiceBtn").textContent = "🗣 Voice guide: " + (voice ? "on" : "off");
  vLastKey = ""; vStage = ""; vLastAt = 0;
  if (!voice) { speech.stop(); $("voiceStatus").textContent = ""; return; }
  const problem = speech.available ? await speech.check() : "this device has no speech synthesis";
  if (problem) { $("voiceStatus").textContent = "Voice guide unavailable: " + problem + "."; voice = false; $("voiceBtn").textContent = "🗣 Voice guide: off"; return; }
  $("voiceStatus").textContent = "Voice guide on: it says which way to turn, then tilt. Turn the volume up.";
  speech.say(sens.head == null ? "Voice guide on. Press start sensors." : "Voice guide on.");
};

// ---- ⚙ voice settings: language → voice, speed, pitch (saved on this device)
let vsList = null;
const langName = (() => { let dn = null; try { dn = new Intl.DisplayNames([navigator.language || "en", "en"], { type: "language" }); } catch { }
  return tag => { if (!tag) return "Other"; try { return dn?.of(tag) || tag; } catch { return tag; } }; })();
const vsLangOf = v => (v.lang || "").replace("_", "-");
function vsLabel(v) { return (v.natural ? "★ " : "") + v.name + (v.natural ? " – natural voice" : "") + (v.note ? ` (${v.note})` : ""); }
function vsCurrent() { return vsList?.find(v => v.id === voiceSettings.voice) || null; }
function vsSummary() {
  const v = vsCurrent();
  speech.isNatural().then(n => { $("vsPitch").disabled = n; $("vsPitchNote").textContent = n ? "(not for natural voices)" : ""; });
  $("vsSummary").textContent = `– ${v ? `${v.name}, ${langName(vsLangOf(v))}` : "automatic"} · speed ${voiceSettings.rate.toFixed(2)}`;
}
function vsFillVoices(lang, keep = true) {
  const vs = vsList.filter(v => vsLangOf(v) === lang)
    .sort((a, b) => (b.natural ? 1 : 0) - (a.natural ? 1 : 0) || (a.note ? 1 : 0) - (b.note ? 1 : 0) || (b.quality || 0) - (a.quality || 0) || (a.name.includes("+") ? 1 : 0) - (b.name.includes("+") ? 1 : 0) || a.name.localeCompare(b.name));
  $("vsVoice").innerHTML = `<option value="">Automatic${vsList.some(v => v.natural) ? " (natural voice if there is one)" : ""}</option>` + vs.map(v => `<option value="${esc(v.id)}">${esc(vsLabel(v))}</option>`).join("");
  $("vsVoice").value = keep && vs.some(v => v.id === voiceSettings.voice) ? voiceSettings.voice : "";
}
async function vsLoad() {
  $("vsRate").value = voiceSettings.rate; $("vsPitch").value = voiceSettings.pitch;
  $("vsRateV").textContent = "×" + voiceSettings.rate.toFixed(2); $("vsPitchV").textContent = "×" + voiceSettings.pitch.toFixed(2);
  if (!speech.available) { $("vsMsg").textContent = "This device has no speech synthesis."; return; }
  if (!vsList) {
    $("vsMsg").textContent = "Loading voices…";
    try { vsList = await speech.voices(); } catch (e) { vsList = []; $("vsMsg").textContent = "Couldn't list voices: " + e.message; return; }
    $("vsMsg").textContent = vsList.length ? "" : "No voices found on this device.";
  }
  const langs = [...new Set(vsList.map(vsLangOf))].sort((a, b) => (b.startsWith("en") - a.startsWith("en")) || langName(a).localeCompare(langName(b)));
  const cur = vsCurrent(), want = cur ? vsLangOf(cur) : langs.find(l => l.toLowerCase() === (navigator.language || "").toLowerCase()) || langs.find(l => /^en-us$/i.test(l)) || langs.find(l => l.startsWith("en")) || langs[0];
  $("vsLang").innerHTML = langs.map(l => `<option value="${esc(l)}">${esc(langName(l))}${l.includes("-") ? ` · ${esc(l)}` : ""} (${vsList.filter(v => vsLangOf(v) === l).length})</option>`).join("");
  if (want) $("vsLang").value = want;
  vsFillVoices($("vsLang").value);
  vsSummary();
}
const vsSample = () => speech.say("Left 5 degrees. Tilt up 2 degrees. On target. Lock the bolts.");
$("voiceSet").addEventListener("toggle", () => { if ($("voiceSet").open) vsLoad(); });
$("vsLang").onchange = () => { vsFillVoices($("vsLang").value, false); const first = $("vsVoice").options[1]?.value || ""; $("vsVoice").value = first; voiceSettings.voice = first; vsSummary(); vsSample(); };
$("vsVoice").onchange = () => { voiceSettings.voice = $("vsVoice").value; vsSummary(); vsSample(); };
$("vsRate").oninput = () => { voiceSettings.rate = +$("vsRate").value; $("vsRateV").textContent = "×" + (+$("vsRate").value).toFixed(2); vsSummary(); };
$("vsPitch").oninput = () => { voiceSettings.pitch = +$("vsPitch").value; $("vsPitchV").textContent = "×" + (+$("vsPitch").value).toFixed(2); };
["vsRate", "vsPitch"].forEach(id => $(id).addEventListener("change", vsSample));
$("vsTest").onclick = vsSample;
$("vsReset").onclick = () => { voiceSettings.voice = ""; voiceSettings.rate = 1.05; voiceSettings.pitch = 1; vsLoad().then(vsSample); };
$("vsSummary").textContent = `– ${voiceSettings.voice ? "custom voice" : "automatic"} · speed ${voiceSettings.rate.toFixed(2)}`;

function ui() {
  requestAnimationFrame(ui);
  if (sens.head == null) return;
  const tAz = num("tAz"), tEl = num("tEl"), tol = num("tol") || 1;
  $("hNow").textContent = f1(sens.head) + "°"; $("eNow").textContent = f1(sens.el, 2) + "°";
  $("rNow").innerHTML = `<span class="${Math.abs(sens.roll) < 1 ? "ok" : "warn"}">${f1(sens.roll)}°</span>`; $("src").textContent = sens.src;
  if (isNaN(tAz) || isNaN(tEl)) { $("lock").textContent = "Enter / calculate a target"; return; }
  const dAz = wrap180(tAz - sens.head), dEl = tEl - sens.el;
  const okAz = Math.abs(dAz) <= tol, okEl = Math.abs(dEl) <= tol;
  $("panArrow").textContent = okAz ? "✔" : dAz > 0 ? "➡" : "⬅";
  $("panCmd").innerHTML = okAz ? `<span class="ok">ON TARGET</span>` : `${dAz > 0 ? "RIGHT" : "LEFT"} ${f1(Math.abs(dAz))}°`;
  $("panSub").textContent = `target ${f1(tAz)}° M`;
  $("tiltArrow").textContent = okEl ? "✔" : dEl > 0 ? "⬆" : "⬇";
  $("tiltCmd").innerHTML = okEl ? `<span class="ok">ON TARGET</span>` : `${dEl > 0 ? "UP" : "DOWN"} ${f1(Math.abs(dEl), 2)}°`;
  $("tiltSub").textContent = `target ${f1(tEl, 2)}°`;
  const L = $("lock");
  if (okAz && okEl) { L.textContent = "🔒 ALIGNED – now fine-peak on RSSI"; L.className = "lock ok"; }
  else { L.textContent = `Off by ${f1(Math.hypot(dAz, dEl))}°`; L.className = "lock " + (Math.hypot(dAz, dEl) < 5 ? "near" : "far"); }
  if (beep && gain) { const err = Math.hypot(dAz, dEl); osc.frequency.value = okAz && okEl ? 1200 : 300 + 800 / (1 + err); gain.gain.value = voice && speech.busy ? 0.015 : 0.08; }
  if (voice) voiceTick(dAz, dEl, tol);
}

// ---------------------------------------------------------------- RSSI log
let rlog = [];
$("logR").onclick = () => {
  const r0 = num("r0"), r1 = num("r1"); if (isNaN(r0)) return alert("Enter at least chain 0 RSSI.");
  rlog.push({ t: Date.now(), az: sens.head, el: sens.el, r0, r1: isNaN(r1) ? null : r1 });
  drawSweep();
};
$("clrR").onclick = () => { rlog = []; drawSweep(); };
function drawSweep() {
  const c = $("sweep"), x = c.getContext("2d");
  c.width = c.clientWidth * devicePixelRatio; c.height = 200 * devicePixelRatio; x.scale(devicePixelRatio, devicePixelRatio);
  const W = c.clientWidth, H = 200;
  if (!rlog.length) { $("peakInfo").textContent = ""; return; }
  const comb = r => r.r1 == null ? r.r0 : 10 * Math.log10(10 ** (r.r0 / 10) + 10 ** (r.r1 / 10));
  const vals = rlog.map(comb), lo = Math.min(...vals) - 3, hi = Math.max(...vals) + 3;
  const X = i => 30 + i / Math.max(1, rlog.length - 1) * (W - 40), Y = v => H - 15 - (v - lo) / (hi - lo) * (H - 25);
  x.fillStyle = css("mut"); x.font = "10px sans-serif"; x.fillText(hi.toFixed(0), 2, 12); x.fillText(lo.toFixed(0), 2, H - 15);
  x.beginPath(); vals.forEach((v, i) => i ? x.lineTo(X(i), Y(v)) : x.moveTo(X(i), Y(v))); x.strokeStyle = css("acc"); x.lineWidth = 2; x.stroke();
  const bi = vals.indexOf(Math.max(...vals)); x.fillStyle = css("ok"); x.beginPath(); x.arc(X(bi), Y(vals[bi]), 5, 0, 7); x.fill();
  const b = rlog[bi]; let msg = `Best: ${f1(vals[bi])} dBm` + (b.az != null ? ` at heading ${f1(b.az)}°, tilt ${f1(b.el, 2)}°` : "") + ". ";
  if (alignCtx) { const exp = alignCtx.end === "a" ? alignCtx.res.rssiBA : alignCtx.res.rssiAB, gap = exp - vals[bi]; msg += gap > 12 ? `⚠ ${f1(gap)} dB below expected – likely a side lobe or obstruction; sweep wider. ` : gap > 5 ? `${f1(gap)} dB below expected – keep peaking. ` : `✔ Within ${f1(Math.max(gap, 0))} dB of expected. `; }
  if (b.r1 != null && Math.abs(b.r0 - b.r1) > 5) msg += `⚠ Chain imbalance ${f1(Math.abs(b.r0 - b.r1))} dB – check polarization/feed/connectors.`;
  $("peakInfo").textContent = msg;
}

// ---------------------------------------------------------------- dish calc
$("dCalc").onclick = () => {
  const Dm = num("dD") / 100, c = num("dC") / 100, f = num("dF"), eff = num("dEff") / 100;
  const foc = Dm * Dm / (16 * c), lam = 0.299792458 / f;
  const gain = 10 * Math.log10(eff * (Math.PI * Dm / lam) ** 2), bw = 70 * lam / Dm;
  $("dOut").innerHTML = [
    ["Focal length f", `${f1(foc * 100)} cm from vertex`], ["f/D ratio", f1(foc / Dm, 2)],
    ["Est. gain", `${f1(gain)} dBi`], ["Half-power beamwidth", `${f1(bw, 2)}°`],
    ["Pointing tolerance (−1 dB)", `±${f1(bw * 0.29, 2)}°`], ["First null", `~±${f1(bw * 1.2, 1)}°`],
  ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join("");
  $("tol").value = Math.max(0.1, bw * 0.29).toFixed(2);
};

// ---------------------------------------------------------------- AI assistant (Claude)
// API key: a highlighted box while none is saved, a one-line "saved" bar once it is
const savedKey = () => localStorage.getItem("ak") || "";
function renderKey(editing = false) {
  const k = savedKey(), show = editing || !k;
  $("keyBox").style.display = show ? "block" : "none";
  $("keyOk").style.display = show ? "none" : "flex";
  $("keyCancel").style.display = editing && k ? "" : "none";
  $("keyMask").textContent = k ? `${k.slice(0, 10)}…${k.slice(-4)}` : "";
  if (show) { $("apiKey").value = editing ? "" : $("apiKey").value; $("apiKey").type = "password"; $("keyShow").textContent = "👁 Show"; }
}
function needKey(msg) {
  renderKey(true); $("keyMsg").innerHTML = `<span class="warn">${esc(msg)}</span>`;
  $("keyBox").scrollIntoView({ behavior: "smooth", block: "center" }); $("apiKey").focus();
  $("keyBox").classList.remove("flash"); void $("keyBox").offsetWidth; $("keyBox").classList.add("flash");
}
function saveKey() {
  const k = $("apiKey").value.trim();
  if (!k) return needKey("Paste your key into the box first."), false;
  if (!/^sk-ant-/.test(k)) return needKey("That doesn't look like an Anthropic key: they start with sk-ant-."), false;
  localStorage.setItem("ak", k); $("apiKey").value = ""; $("keyMsg").textContent = ""; renderKey(); return true;
}
$("keySave").onclick = saveKey;
$("apiKey").addEventListener("keydown", e => { if (e.key === "Enter") saveKey(); });
$("keyShow").onclick = () => { const hid = $("apiKey").type === "password"; $("apiKey").type = hid ? "text" : "password"; $("keyShow").textContent = hid ? "🙈 Hide" : "👁 Show"; };
$("keyChange").onclick = () => { $("keyMsg").textContent = ""; renderKey(true); $("apiKey").focus(); };
$("keyCancel").onclick = () => { $("keyMsg").textContent = ""; renderKey(); };
$("keyRemove").onclick = () => { if (confirm("Remove the saved API key from this device?")) { localStorage.removeItem("ak"); $("keyMsg").textContent = ""; renderKey(); } };
renderKey();
let convo = [];
const SYSTEM = `You are an expert RF field engineer helping a technician plan and align point-to-point microwave radio links (e.g. Ubiquiti airMAX, airFiber, LTU and similar 5/24/60 GHz gear) on a phone in the field.
Give short, concrete, step-by-step instructions: which way to pan (left/right) or tilt (up/down) and by roughly how many degrees, which end to adjust, what height change is needed, and what to check (polarization, feed horn position, chain balance, side lobes, Fresnel clearance, interference, channel width).
When live_radio is present, the user is connected to a real radio: compare its measured signals with plan_for_this_link (expected_signal_*) and with radio_ideal_signal_dbm when given. Within ~5 dB is aligned; 5–10 dB weaker means keep peaking; more than ~10 dB weaker usually means a side lobe, an obstruction (trees, buildings, terrain), wrong polarization/feed, or a plan that doesn't match the hardware (wrong model, antenna, height or Tx power – say so if the models or channel differ). Chains more than ~5 dB apart point to polarization, feed or connector problems. A far end much weaker than this end points to the far end's aim or Tx power. Use signal_history_last_60s to tell whether recent moves made it better or worse, and measured_distance_m vs planned_distance_km to catch a wrong site. Say which end to adjust first (usually one end at a time, the end with the worse signal-to-ideal gap), which way and by about how much.
Each user message includes a JSON block of the app's current data (the network design: sites, radios and links with their calculations, the selected link, live sensor readings, RSSI log). Radio specs in the app are approximate unless the user added them. Use it, and say when a figure looks wrong or missing. Phone compass readings near steel towers can be off by 5-20 degrees: prefer RSSI peaking for fine alignment. Mention safety (working at height, RF exposure near the antenna) when relevant. Be concise; use short lists.`;

function appContext() {
  const R = (v, d = 1) => v == null || isNaN(v) ? null : +v.toFixed(d);
  const linkSummary = l => { const r = results[l.id]; if (!r || r.error) return { link: `${radioLabel(l.a)} <-> ${radioLabel(l.b)}`, error: r?.error };
    return { id: l.id, link: `${radioLabel(l.a)} <-> ${radioLabel(l.b)}`, radio_A: r.A.model.name, radio_B: r.B.model.name, freq_ghz: l.freq, channel_mhz: l.bw,
      distance_km: R(r.D / 1000, 3), az_A_to_B_true: R(r.azAB), az_B_to_A_true: R(r.azBA), tilt_A_deg: R(r.elA, 2), tilt_B_deg: R(r.elB, 2),
      antenna_AMSL_A: R(r.zA), antenna_AMSL_B: R(r.zB), rssi_at_B_dbm: R(r.rssiAB), rssi_at_A_dbm: R(r.rssiBA), snr_db: R(r.snr), fade_margin_db: R(r.fade),
      modulation: r.cap.mcs, phy_mbps: R(r.cap.phy, 0), est_throughput_mbps: R(r.cap.tput, 0), worst_clearance_pct_F1: r.worst ? R(r.worst.clr * 100, 0) : null,
      raise_both_m: R(r.needBoth), raise_only_A_m: R(r.needA), raise_only_B_m: R(r.needB), terrain_loaded: r.hasTerrain, warnings: r.warnings }; };
  return {
    project: proj.name || "(unsaved)",
    settings: { declination: setting("decl"), k_factor: +$("kf").value, clutter_m: setting("clutter"), misc_loss_db: setting("misc"), eirp_limit_dbm: setting("eirpMax") || null },
    sites: proj.sites.map(s => ({ name: s.name, lat: s.lat, lon: s.lon, ground_m: s.gnd,
      radios: s.radios.map(r => { const m = radioById(r.model); return { label: r.label || null, model: m.name, family: m.family, gain_dbi: m.gain, tx_dbm: r.tx, height_agl_m: r.h, cable_loss_db: r.cable, beamwidth_deg: m.beam }; }) })),
    links: proj.links.map(linkSummary),
    selected_link: selLink ? linkSummary(proj.links.find(l => l.id === selLink)) : null,
    live_alignment: { link_end: $("side").selectedOptions[0]?.text || null, target_az_mag: $("tAz").value, target_tilt: $("tEl").value,
      heading_now: R(sens.head), tilt_now: R(sens.el, 2), roll: R(sens.roll), dish_offset_deg: $("offAng").value },
    rssi_log: rlog.slice(-30).map(r => ({ az: R(r.az), tilt: R(r.el, 2), chain0: r.r0, chain1: r.r1 })),
    live_radio: liveRadioContext(R),
  };
}
// the radio the app is connected to (Network tab): its own readings, the plan's prediction for that link,
// and the last minute of signal readings – what's needed to diagnose a bad alignment
function liveRadioContext(R) {
  if (!netSess || !netLast) return null;
  const s = netLast, now = Date.now();
  const rid = $("pmRadio").value, here = rid ? findRadio(rid) : null, l = proj.links.find(x => x.id === $("pmLink").value);
  let plan = null;
  if (here && l) {
    const res = results[l.id], far = findRadio(l.a === rid ? l.b : l.a);
    if (res && !res.error) plan = { link: `${radioLabel(l.a)} <-> ${radioLabel(l.b)}`, this_radio_is_at: here.site.name, far_end_at: far?.site.name,
      plan_models: { this_end: here.model.name, far_end: far?.model.name }, plan_freq_ghz: l.freq, plan_channel_mhz: l.bw,
      expected_signal_this_end_dbm: R(l.a === rid ? res.rssiBA : res.rssiAB), expected_signal_far_end_dbm: R(l.a === rid ? res.rssiAB : res.rssiBA),
      planned_distance_km: R(res.D / 1000, 3), aim_from_this_end_true: R(l.a === rid ? res.azAB : res.azBA), tilt_at_this_end: R(l.a === rid ? res.elA : res.elB, 2) };
  }
  return {
    radio: s.hostname || netSess.host, model: s.model, firmware: s.firmware, link_up: s.connected, mode: s.mode,
    freq_ghz: s.freq, rx_freq_ghz: s.freqRx || null, channel_mhz: s.width, tx_power_dbm: s.txPower, eirp_dbm: s.eirp ?? null, antenna_gain_dbi: s.antennaGain ?? null,
    signal_this_end_dbm: s.signal, chains_this_end_dbm: s.chains, radio_ideal_signal_dbm: s.idealSignal ?? null, noise_floor_dbm: s.noise,
    snr_db: s.signal != null && s.noise != null ? s.signal - s.noise : null, measured_distance_m: s.distance,
    far_end: s.remote ? { name: s.remote.hostname, model: s.remote.model, signal_dbm: s.remote.signal, chains_dbm: s.remote.chains, ideal_signal_dbm: s.remote.idealSignal ?? null, tx_power_dbm: s.remote.txPower } : null,
    quality_pct: s.quality, capacity_pct: s.capacity, capacity_mbps: s.capacityMbps ?? null, tx_rx_rate_mbps: [s.txRate, s.rxRate], clients: s.stations,
    radio_tilt_roll_sensor: s.orientation || null,
    plan_for_this_link: plan,
    signal_history_last_60s: netHist.filter(h => now - h.t <= 60000).filter((h, i, a) => i % 3 === 0 || i === a.length - 1)
      .map(h => ({ s_ago: Math.round((now - h.t) / 1000), this_end: h.s, far_end: h.r })),
  };
}
function addMsg(role, text) { const d = document.createElement("div"); d.className = "msg " + role; d.textContent = text; $("chat").appendChild(d); $("chat").scrollTop = 1e9; return d; }
const fileToB64 = f => new Promise((ok, err) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1]); r.onerror = err; r.readAsDataURL(f); });

let Anthropic = null;
async function ask(text) {
  if ($("apiKey").value.trim() && $("keyBox").style.display !== "none" && !saveKey()) return; // typed but not saved yet
  const key = savedKey(); if (!key) return needKey("Enter your Anthropic API key to use the assistant.");
  if (!text.trim()) return;
  if (!Anthropic) Anthropic = (await import("@anthropic-ai/sdk")).default;
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
  const content = [];
  const file = $("img").files[0];
  if (file) content.push({ type: "image", source: { type: "base64", media_type: file.type || "image/jpeg", data: await fileToB64(file) } });
  content.push({ type: "text", text: `<app_data>\n${JSON.stringify(appContext())}\n</app_data>\n\n${text}` });
  convo.push({ role: "user", content });
  addMsg("u", text + (file ? "  📷" : "")); $("q").value = ""; $("img").value = "";
  const out = addMsg("a", "…"); $("ask").disabled = true;
  const model = $("model").value;
  const params = { model, max_tokens: 16000, system: SYSTEM, messages: convo, output_config: { effort: "medium" } };
  if (model !== "claude-haiku-5-5") { params.betas = ["server-side-fallback-2026-07-01"]; params.fallbacks = "default"; }
  try {
    let acc = "";
    const stream = client.beta.messages.stream(params);
    stream.on("text", t => { acc += t; out.textContent = acc; $("chat").scrollTop = 1e9; });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "refusal") { out.textContent = acc || "The model declined this request. Try rephrasing."; convo.pop(); }
    else convo.push({ role: "assistant", content: msg.content });
    if (msg.stop_reason === "max_tokens") out.textContent += "\n[reply truncated]";
  } catch (e) {
    convo.pop();
    if (e instanceof Anthropic.AuthenticationError) needKey("Anthropic rejected this key. Check it was copied completely, or create a new one.");
    out.textContent = e instanceof Anthropic.AuthenticationError ? "Invalid API key – enter a new one above." :
      e instanceof Anthropic.RateLimitError ? "Rate limited – wait a moment and retry." :
      e instanceof Anthropic.APIError ? `API error ${e.status ?? ""}: ${e.message}` : "Network error: " + e.message;
  } finally { $("ask").disabled = false; }
}
$("ask").onclick = () => ask($("q").value);
// 🆘 from the Align tab or the radio's live panel: open the AI tab and ask for a diagnosis straight away
const HELP_Q = "I'm aligning this link and it isn't right. Using the live radio readings, the signal history, my RSSI log, my phone's heading/tilt and the plan, tell me: is it aligned properly? If not, what is most likely wrong, which end should I adjust, which way (pan left/right, tilt up/down) and roughly how far – step by step. If the data isn't enough to tell, say exactly what to check or measure next.";
const helpAlign = () => { document.querySelector('[data-tab="ai"]').click(); scrollTo(0, 0); ask(HELP_Q); };
["helpAlign", "netHelp"].forEach(id => $(id).onclick = helpAlign);
document.querySelectorAll("[data-q]").forEach(b => b.onclick = () => ask(b.dataset.q));
$("clearChat").onclick = () => { convo = []; $("chat").innerHTML = ""; };

// ---------------------------------------------------------------- network: scan for radios & connect
let netFound = [], netSess = null, netTimer = null, netHist = [], netFeed = false, netLast = null;
$("netBackend").textContent = netBackend
  ? `Scanning and connecting work in this ${netBackend} app.`
  : "Scanning and connecting need the desktop (Linux/Windows) or Android app. Browsers and iPhone can't send discovery packets or open the radios' self-signed HTTPS pages.";
if (!netBackend) $("netScan").disabled = true;

function renderNetSites() {
  const cur = $("netSite").value;
  $("netSite").innerHTML = `<option value="">New site at map centre</option>` + proj.sites.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join("");
  if ([...$("netSite").options].some(o => o.value === cur)) $("netSite").value = cur;
}
document.querySelector('[data-tab="net"]').addEventListener("click", renderNetSites);

const fmtUptime = s => s == null ? "" : s > 86400 ? `${Math.floor(s / 86400)} d` : s > 3600 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 60)} min`;
function renderNetTable() {
  if (!netFound.length) { $("netTable").innerHTML = ""; return; }
  $("netTable").innerHTML = `<tr><th>Device</th><th>IP</th><th>SSID / mode</th><th>Firmware</th><th></th></tr>` + netFound.map((d, i) => `
    <tr><td><b>${esc(d.hostname || "(no name)")}</b><br><span class="mut">${esc(d.model)} · ${esc(d.mac || "")}</span></td>
    <td>${esc(d.ip)}${d.ips.length > 1 ? `<br><span class="mut">${d.ips.filter(x => x !== d.ip).map(esc).join(", ")}</span>` : ""}</td>
    <td>${esc(d.essid || "–")}<br><span class="mut">${esc(d.wmode || "")}${d.uptime != null ? " · up " + fmtUptime(d.uptime) : ""}</span></td>
    <td>${esc(d.firmware || d.version || "–")}${d.defaultConfig ? '<br><span class="tag">factory default</span>' : ""}</td>
    <td style="white-space:nowrap"><button class="b p" data-net="connect" data-i="${i}">🔌 Connect</button> <button class="b" data-net="web" data-i="${i}">↗ Web UI</button> <button class="b" data-net="add" data-i="${i}">➕ Plan</button> <button class="b" data-net="save" data-i="${i}" title="Save to My radios">⭐ Save</button></td></tr>`).join("");
}
$("netScan").onclick = async () => {
  const secs = Math.min(15, Math.max(1, num("netSecs") || 3));
  const targets = $("netTargets").value.split(/[,\s]+/).map(t => t.trim()).filter(Boolean);
  $("netScan").disabled = true; $("netStatus").textContent = `Scanning for ${secs} s…`;
  try {
    netFound = await netScan({ ms: secs * 1000, targets });
    $("netStatus").textContent = netFound.length ? `Found ${netFound.length} device(s).` : "No devices answered. Check you're on the radios' network (Wi-Fi or cable), or enter their IPs above.";
    renderNetTable(); renderNetSites();
  } catch (e) { $("netStatus").textContent = "Scan failed: " + e.message; }
  finally { $("netScan").disabled = false; }
};
const openWeb = ip => window.open(`https://${ip}/`, "_blank", "noopener");
$("netTable").addEventListener("click", e => {
  const b = e.target.closest("[data-net]"); if (!b) return;
  const d = netFound[+b.dataset.i];
  if (b.dataset.net === "web") openWeb(d.ip);
  if (b.dataset.net === "connect") showLogin(d.ip, d.hostname || d.model);
  if (b.dataset.net === "add") addDeviceToPlan(d);
  if (b.dataset.net === "save") { const have = mrList.find(r => r.ip === d.ip); have ? mrOpen(have) : mrOpen(null, { ip: d.ip, name: d.hostname || "" }); }
});
function addDeviceToPlan(d) {
  const model = matchRadio(`${d.model} ${d.platform || ""} ${d.modelShort || ""}`, allRadios());
  let s = proj.sites.find(x => x.id === $("netSite").value);
  if (!s) { const c = map.getCenter(); addSite(c.lat, c.lng); s = proj.sites[proj.sites.length - 1]; s.name = d.hostname || s.name; s.radios = []; }
  const m = model || BUILTIN_RADIOS[0];
  s.radios.push({ id: uid(), model: m.id, label: d.hostname || d.ip, h: 15, tx: m.tx, cable: 0, ip: d.ip, mac: d.mac });
  persist(); renderAll(); renderNetSites();
  $("netStatus").textContent = `Added ${d.hostname || d.ip} to ${s.name} as ${m.name}${model ? "" : " (model not recognised – pick the right one in the Plan tab)"}.`;
}

// ---- connect / live status
function showLogin(ip, name) {
  $("netLogin").style.display = "block"; $("netLoginHost").textContent = name || ip; $("netIp").value = ip;
  $("netUser").value = localStorage.getItem("net.user") || "ubnt"; $("netPass").value = ""; $("netLoginStatus").textContent = "";
  $("netPass").focus(); $("netLogin").scrollIntoView({ behavior: "smooth" });
}
$("netLoginCancel").onclick = () => { $("netLogin").style.display = "none"; };

// ---- ⭐ My radios: saved radios to connect to by IP (add / edit / remove), kept on this device
const MR_KEY = "net.saved";
let mrList = (() => { try { return JSON.parse(localStorage.getItem(MR_KEY)) || []; } catch { return []; } })(), mrEditing = null;
const mrStore = () => { localStorage.setItem(MR_KEY, JSON.stringify(mrList)); renderMyRadios(); };
const mrHost = ip => ip.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
// same rule as the connection code: only private / CGNAT / link-local IPv4 addresses, optional :port
function mrCheckIp(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{1,5}))?$/.exec(ip);
  if (!m) return "Enter an IP address like 192.168.1.20 (optionally with :port).";
  const [a, b, c, d] = m.slice(1, 5).map(Number);
  if ([a, b, c, d].some(x => x > 255)) return "Each part of the IP address must be 0–255.";
  if (m[5] && (+m[5] < 1 || +m[5] > 65535)) return "The port must be 1–65535.";
  const local = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127) || a === 127;
  return local ? null : "Only local network addresses can be used (10.x, 172.16–31.x, 192.168.x, 100.64–127.x, 169.254.x).";
}
function renderMyRadios() {
  const cur = netSess?.host;
  $("mrEmpty").style.display = mrList.length ? "none" : "";
  $("mrTable").innerHTML = mrList.length ? `<tr><th>Radio</th><th>IP address</th><th>Login</th><th></th></tr>` + mrList.map(r => `
    <tr${cur === r.ip ? ' class="on"' : ""}><td><b>${esc(r.name || r.ip)}</b>${r.model ? `<br><span class="mut">${esc(r.model)}</span>` : ""}${cur === r.ip ? ' <span class="tag">connected</span>' : ""}</td>
    <td>${esc(r.ip)}${r.last ? `<br><span class="mut">last ${new Date(r.last).toLocaleDateString()}</span>` : ""}</td>
    <td>${esc(r.user || "ubnt")}<br><span class="mut">${r.pass ? "🔒 password saved" : "asks for password"}</span></td>
    <td class="acts"><button class="b p" data-mr="connect" data-id="${r.id}">🔌 Connect</button> <button class="b" data-mr="edit" data-id="${r.id}" title="Edit">✏ Edit</button> <button class="b del" data-mr="rm" data-id="${r.id}" title="Remove">🗑</button></td></tr>`).join("") : "";
  if (netSess) $("netSaveCur").style.display = mrList.some(r => r.ip === netSess.host) ? "none" : "";
}
function mrOpen(r = null, prefill = {}) {
  mrEditing = r?.id || null;
  const v = r || prefill;
  $("mrFormTitle").textContent = r ? `Edit ${r.name || r.ip}` : "Add radio";
  $("mrName").value = v.name || ""; $("mrIp").value = v.ip || ""; $("mrUser").value = v.user || localStorage.getItem("net.user") || "ubnt";
  $("mrPass").value = r?.pass || ""; $("mrRemember").checked = !!r?.pass; $("mrMsg").textContent = "";
  $("mrForm").style.display = "block"; $("myRadios").scrollIntoView({ behavior: "smooth", block: "start" }); (v.ip ? $("mrName") : $("mrIp")).focus();
}
function mrSave() {
  const ip = mrHost($("mrIp").value), err = mrCheckIp(ip);
  if (err) { $("mrMsg").innerHTML = `<span class="warn">${esc(err)}</span>`; $("mrIp").focus(); return null; }
  if (mrList.some(r => r.ip === ip && r.id !== mrEditing)) { $("mrMsg").innerHTML = `<span class="warn">${esc(ip)} is already in My radios.</span>`; return null; }
  const pass = $("mrPass").value, keep = $("mrRemember").checked && pass;
  const old = mrList.find(r => r.id === mrEditing);
  const entry = { ...(old || { id: uid() }), name: $("mrName").value.trim(), ip, user: $("mrUser").value.trim() || "ubnt", pass: keep ? pass : "" };
  if (old && old.ip !== ip) { delete entry.model; delete entry.last; }
  mrList = old ? mrList.map(r => r.id === old.id ? entry : r) : [...mrList, entry];
  mrStore(); $("mrForm").style.display = "none"; mrEditing = null;
  if (netSess?.host === ip) mrConnected(ip); // saving the radio we're connected to: record its model now
  return { entry, pass };
}
async function mrConnect(r, pass = r.pass) {
  if (!pass) { showLogin(r.ip, r.name || r.ip); $("netUser").value = r.user || "ubnt"; return; }
  $("netLogin").style.display = "block"; $("netLoginHost").textContent = r.name || r.ip;
  $("netIp").value = r.ip; $("netUser").value = r.user || "ubnt"; $("netPass").value = pass;
  $("netConnect").click();
}
function mrConnected(ip) {
  const r = mrList.find(x => x.ip === ip); if (!r) { renderMyRadios(); return; }
  r.last = Date.now(); if (netLast?.model) r.model = netLast.model; if (!r.name && netLast?.hostname) r.name = netLast.hostname; mrStore();
}
$("mrAdd").onclick = () => mrOpen();
$("mrCancel").onclick = () => { $("mrForm").style.display = "none"; mrEditing = null; };
$("mrSave").onclick = mrSave;
$("mrSaveConnect").onclick = () => { const s = mrSave(); if (s) mrConnect(s.entry, s.pass); };
["mrName", "mrIp", "mrUser", "mrPass"].forEach(id => $(id).addEventListener("keydown", e => { if (e.key === "Enter") mrSave(); }));
$("mrTable").addEventListener("click", e => {
  const b = e.target.closest("[data-mr]"); if (!b) return;
  const r = mrList.find(x => x.id === b.dataset.id); if (!r) return;
  if (b.dataset.mr === "connect") { if (!netBackend) return alert("Connecting needs the desktop or Android app."); mrConnect(r); }
  if (b.dataset.mr === "edit") mrOpen(r);
  if (b.dataset.mr === "rm" && confirm(`Remove ${r.name || r.ip} from My radios?`)) {
    mrList = mrList.filter(x => x.id !== r.id); if (mrEditing === r.id) { $("mrForm").style.display = "none"; mrEditing = null; } mrStore();
  }
});
$("netSaveCur").onclick = () => { if (!netSess) return; const s = netLast; mrOpen(null, { ip: netSess.host, name: s?.hostname || "", user: $("netUser").value || localStorage.getItem("net.user") }); };
setTimeout(renderMyRadios);
$("netConnect").onclick = async () => {
  const ip = $("netIp").value.trim(), user = $("netUser").value.trim(), pass = $("netPass").value;
  if (!ip) return;
  await netDisconnect();
  $("netConnect").disabled = true; $("netLoginStatus").textContent = `Connecting to ${ip}…`;
  try {
    const s = await connectRadio(ip, user, pass);
    localStorage.setItem("net.user", user); $("netPass").value = "";
    netSess = s; netHist = []; $("netLogin").style.display = "none"; $("netLive").style.display = "block";
    locReset(); await netPoll(); netTimer = setInterval(netPoll, 1000);
    mrConnected(s.host);
    s.configuredLocation().then(c => { if (netSess === s) { loc.cfg = c; loc.cfgDone = true; renderLoc(); } });
    $("netLive").scrollIntoView({ behavior: "smooth" });
  } catch (e) { $("netLoginStatus").textContent = "Could not connect: " + e.message; }
  finally { $("netConnect").disabled = false; }
};
let netBusy = false, netFails = 0;
async function netPoll() {
  if (!netSess || netBusy) return; netBusy = true;
  try { netLast = await netSess.status(); netFails = 0; netHist.push({ t: Date.now(), s: netLast.signal, r: netLast.remote?.signal }); if (netHist.length > 180) netHist.shift(); renderNetLive(); }
  catch (e) {
    if (++netFails >= 3) { const host = netSess.host; await netDisconnect(); $("netLogin").style.display = "block"; $("netLoginStatus").textContent = `Lost connection to ${host}: ${e.message}`; }
  } finally { netBusy = false; }
}
function renderNetLive() {
  const s = netLast; if (!s) return;
  const sig = v => v == null ? "–" : `<span class="${v >= -65 ? "ok" : v >= -75 ? "warn" : "bad"}">${f1(v, 0)} dBm</span>`;
  const chains = c => c?.length ? c.map(v => f1(v, 0)).join(" / ") + " dBm" : "–";
  $("netLiveTitle").textContent = `${s.hostname || netSess.host} (${s.model || "radio"}) – ${s.connected ? "link up" : "no link"}`;
  const snr = s.signal != null && s.noise != null ? s.signal - s.noise : null;
  $("netKv").innerHTML = [
    ["Signal (this end)", sig(s.signal)], ["Chains (this end) ≈", chains(s.chains)],
    ["Remote signal", sig(s.remote?.signal)], ["Remote chains ≈", chains(s.remote?.chains)],
    ["Noise floor", s.noise != null ? `${f1(s.noise, 0)} dBm` : "–"], ["SNR", snr != null ? `<span class="${snr >= 25 ? "ok" : snr >= 15 ? "warn" : "bad"}">${f1(snr, 0)} dB</span>` : "–"],
    ["Frequency / width", `${s.freq ? f1(s.freq, 3) + " GHz" : "–"} / ${s.width ? s.width + " MHz" : "–"}`], ["Distance", s.distance ? `${f1(s.distance / 1000, 2)} km` : "–"],
    ["Tx / Rx rate", s.txRate != null ? `${f1(s.txRate, 0)} / ${f1(s.rxRate, 0)} Mbps` : "–"], ["Link quality / capacity", s.quality != null ? `${f1(s.quality, 0)} % / ${f1(s.capacity, 0)} %` : "–"],
    ["Tx power", s.txPower != null ? `${f1(s.txPower, 0)} dBm` : "–"], ["Peer", esc(s.remote?.hostname || s.peer?.name || s.peer?.mac || "–") + (s.peer?.ip ? `<br><span class="mut">${esc(s.peer.ip)}</span>` : "")],
    ["Mode / SSID", esc(`${s.mode || "–"} / ${s.essid || "–"}`)], ["Firmware", esc(s.firmware || "–")],
    // LTU / airFiber / Wave extras (only shown when the radio reports them)
    ...(s.idealSignal != null ? [["Radio's ideal signal (this end)", `${f1(s.idealSignal, 0)} dBm` + (s.signal != null ? ` <span class="${s.idealSignal - s.signal > 5 ? "warn" : "mut"}">(${f1(s.idealSignal - s.signal, 0)} dB short)</span>` : "")]] : []),
    ...(s.freqRx && s.freq && Math.abs(s.freqRx - s.freq) > 0.0005 ? [["Tx / Rx frequency", `${f1(s.freq, 3)} / ${f1(s.freqRx, 3)} GHz`]] : []),
    ...(s.eirp != null ? [["EIRP", `${f1(s.eirp, 0)} dBm` + (s.antennaGain != null ? ` <span class="mut">(antenna ${f1(s.antennaGain, 0)} dBi)</span>` : "")]] : []),
    ...(s.remote?.antennaGain != null ? [["Far-end antenna", `${f1(s.remote.antennaGain, 0)} dBi`]] : []),
    ...(s.capacityMbps != null ? [["Link capacity", `${f1(s.capacityMbps, 0)} Mbps`]] : []),
    ...(s.orientation?.tilt != null ? [["Radio tilt / roll (built-in sensor)", `${f1(s.orientation.tilt)}° / ${f1(s.orientation.roll)}°`]] : []),
  ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join("");
  // compare with the plan's expected RSSI for the link being aligned
  let cmp = "";
  // only when the Align tab is set to this radio's link (otherwise the plan-link table below covers it)
  if (alignCtx && s.signal != null && (!$("pmLink").value || $("pmLink").value === alignCtx.link)) {
    const exp = alignCtx.end === "a" ? alignCtx.res.rssiBA : alignCtx.res.rssiAB, gap = exp - s.signal;
    cmp = `Plan expects ${f1(exp)} dBm here (${$("side").selectedOptions[0]?.text || ""}). Measured is ${f1(Math.abs(gap))} dB ${gap > 0 ? "lower" : "higher"}. ` +
      (gap > 12 ? "⚠ Probably on a side lobe or obstructed: sweep wider." : gap > 5 ? "Keep peaking." : "✔ Close to the plan.");
  }
  if (s.chains.length > 1 && Math.abs(s.chains[0] - s.chains[1]) > 5) cmp += ` ⚠ Chain imbalance ${f1(Math.abs(s.chains[0] - s.chains[1]))} dB: check polarization, feed and connectors.`;
  $("netCompare").textContent = cmp;
  renderSigMeter();
  renderPlanMatch();
  drawNetChart();
  if (s.gps) loc.gps = s.gps;
  if (s.remoteGps) loc.peerGps = s.remoteGps;
  renderLoc();
  // feed the Align tab
  if (netFeed) {
    const [c0, c1] = s.chains.length ? s.chains : [s.signal];
    if (c0 != null) $("r0").value = Math.round(c0); $("r1").value = c1 != null ? Math.round(c1) : "";
    $("liveRssi").innerHTML = `📶 Live from <b>${esc(s.hostname || netSess.host)}</b>: ${sig(s.signal)}${s.chains.length ? ` (chains ${chains(s.chains)})` : ""}. Press <b>Log reading</b> at each position.`;
  }
}
function drawNetChart() {
  const c = $("netChart"), x = c.getContext("2d"); if (!c.clientWidth) return;
  c.width = c.clientWidth * devicePixelRatio; c.height = 160 * devicePixelRatio; x.scale(devicePixelRatio, devicePixelRatio);
  const W = c.clientWidth, H = 160, vals = netHist.flatMap(h => [h.s, h.r]).filter(v => v != null);
  if (!vals.length) return;
  const lo = Math.min(...vals) - 3, hi = Math.max(...vals) + 3, X = i => 30 + i / 179 * (W - 40), Y = v => H - 12 - (v - lo) / (hi - lo) * (H - 22);
  x.fillStyle = css("mut"); x.font = "10px sans-serif"; x.fillText(hi.toFixed(0), 2, 12); x.fillText(lo.toFixed(0), 2, H - 12);
  x.fillStyle = css("acc"); x.fillText("this end", W - 110, 12); x.fillStyle = css("warn"); x.fillText("remote", W - 50, 12);
  const line = (k, col) => { x.beginPath(); let on = false; netHist.forEach((h, i) => { if (h[k] == null) { on = false; return; } on ? x.lineTo(X(i), Y(h[k])) : x.moveTo(X(i), Y(h[k])); on = true; }); x.strokeStyle = col; x.lineWidth = 2; x.stroke(); };
  line("s", css("acc")); line("r", css("warn"));
}
$("netFeed").onclick = () => {
  netFeed = !netFeed; $("netFeed").textContent = "🧭 Feed RSSI to Align tab: " + (netFeed ? "on" : "off");
  if (!netFeed) $("liveRssi").textContent = ""; else renderNetLive();
};
$("netWeb").onclick = () => netSess && openWeb(netSess.host);
async function netDisconnect() {
  $("pmRadio").value = ""; pmHtml = ""; pmOpts = "";
  clearInterval(netTimer); netTimer = null;
  if (netSess) { const s = netSess; netSess = null; s.logout(); }
  netLast = null; $("netLive").style.display = "none"; $("liveRssi").textContent = "";
  sigPeakV = null; renderSigMeter(); renderMyRadios();
}
$("netDisconnect").onclick = netDisconnect;

// ---------------------------------------------------------------- radio location (accurate site coordinates from the radios)
// loc: positions found for the connected radio ("this") and the far end ("peer")
let loc = {}, locRowsData = [], locHtml = "";
function locReset() { loc = { cfgDone: false }; locHtml = ""; locAutoSites(true); renderLoc(); }
const peerIp = () => netLast?.peer?.ip;
function radioSiteFor(match) { for (const s of proj.sites) for (const r of s.radios) if (match(r, s)) return s; return null; }
function locAutoSites(force) {
  // site options
  const opts = `<option value="">– pick a site –</option>` + proj.sites.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join("");
  for (const id of ["locSite", "locPeerSite"]) { const cur = $(id).value; $(id).innerHTML = opts; if (!force && cur) $(id).value = cur; }
  if (!netSess) return;
  const st = netLast || {}, host = netSess.host, hostIp = host.split(":")[0], names = [st.hostname].filter(Boolean).map(x => x.toLowerCase());
  const mine = $("locSite").value ? null : radioSiteFor((r, s) => r.ip === host || r.ip === hostIp || (r.mac && (st.macs || []).includes(r.mac.toLowerCase())) ||
    names.includes((r.label || "").toLowerCase()) || names.includes(s.name.toLowerCase()));
  if (mine) $("locSite").value = mine.id;
  if (!$("locPeerSite").value) {
    const here = proj.sites.find(s => s.id === $("locSite").value);
    const pn = [st.remote?.hostname, st.peer?.name].filter(Boolean).map(x => x.toLowerCase());
    let peer = radioSiteFor((r, s) => s !== here && ((peerIp() && r.ip === peerIp()) || pn.includes((r.label || "").toLowerCase()) || pn.includes(s.name.toLowerCase())));
    if (!peer && here) { // the only site this site is linked to
      const ids = new Set(here.radios.map(r => r.id));
      const others = [...new Set(proj.links.filter(l => ids.has(l.a) || ids.has(l.b)).map(l => findRadio(ids.has(l.a) ? l.b : l.a)?.site).filter(Boolean))];
      if (others.length === 1) peer = others[0];
    }
    if (peer) $("locPeerSite").value = peer.id;
  }
}
const fmtLL = p => `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`;

// ---------------------------------------------------------------- plan link: radio settings → plan
// Finds the connected radio and its link in the plan, compares plan with reality, and copies the real
// models, channel and Tx power into the plan.
let pmHtml = "", pmOpts = "";
const lc = v => String(v || "").trim().toLowerCase();
const linksOf = rid => proj.links.filter(l => l.a === rid || l.b === rid);
function pmGuessRadio() {
  const st = netLast || {}, host = netSess.host, hostIp = host.split(":")[0], name = lc(st.hostname), macs = st.macs || [];
  const all = proj.sites.flatMap(s => s.radios.map(r => ({ r, s })));
  const by = f => all.filter(f);
  let c = by(({ r }) => r.ip && (r.ip === host || r.ip === hostIp));
  if (!c.length) c = by(({ r }) => r.mac && macs.includes(lc(r.mac)));
  if (!c.length && name) c = by(({ r }) => lc(r.label) === name || lc(r.label).replace(/ \(ap\)( #\d+)?$/, "") === name);
  if (!c.length && name) c = by(({ r, s }) => lc(s.name) === name && (!r.label || s.radios.length === 1));
  if (!c.length && $("locSite").value) c = by(({ s }) => s.id === $("locSite").value);
  // several candidates: prefer the one whose link goes to the far-end site
  const peerSite = $("locPeerSite").value;
  const pick = c.find(({ r }) => linksOf(r.id).some(l => findRadio(l.a === r.id ? l.b : l.a)?.site.id === peerSite)) || c[0];
  return pick?.r.id || "";
}
function pmGuessLink(rid) {
  const ls = linksOf(rid); if (ls.length <= 1) return ls[0]?.id || "";
  const st = netLast || {}, pn = [st.remote?.hostname, st.peer?.name].filter(Boolean).map(lc), pip = st.peer?.ip;
  const other = l => findRadio(l.a === rid ? l.b : l.a);
  return (ls.find(l => { const o = other(l); return o && ((pip && o.radio.ip === pip) || pn.includes(lc(o.radio.label)) || pn.includes(lc(o.site.name))); })
    || ls.find(l => other(l)?.site.id === $("locPeerSite").value) || ls[0]).id;
}
function pmFillSelects() {
  const radios = proj.sites.flatMap(s => s.radios.map(r => `<option value="${r.id}">${esc(s.name + " – " + (r.label || radioById(r.model).name))}</option>`));
  const opts = `<option value="">– not in the plan –</option>` + radios.join("");
  if (opts !== pmOpts) { const cur = $("pmRadio").value; $("pmRadio").innerHTML = pmOpts = opts; $("pmRadio").value = cur; }
  if (!$("pmRadio").value && netSess) $("pmRadio").value = pmGuessRadio();
  const rid = $("pmRadio").value, lopts = linksOf(rid).map(l => `<option value="${l.id}">↔ ${esc(radioLabel(l.a === rid ? l.b : l.a))}</option>`).join("");
  const want = `<option value="">${rid ? "– no link –" : "–"}</option>` + lopts;
  if ($("pmLink").dataset.for !== rid || $("pmLink").innerHTML !== want) {
    const cur = $("pmLink").dataset.for === rid ? $("pmLink").value : "";
    $("pmLink").innerHTML = want; $("pmLink").dataset.for = rid;
    $("pmLink").value = cur || pmGuessLink(rid);
  }
}
// what the radio says, mapped to catalog models / plan values
function pmReal(here) {
  const s = netLast || {};
  // airFiber with an EIRP: txPower was derived as EIRP − antenna gain
  const model = text => { if (!text) return null; const m = matchRadio(text, allRadios()); return m ? { m, text } : { m: null, text }; };
  const freq = s.center || s.freq || null;
  return { model: keepAntenna(model(s.model), here.model, s.antennaGain), tx: s.txPower, freq, width: s.width, signal: s.signal, remote: s.remote,
    rmodel: s.remote?.model ? model(s.remote.model) : null };
}
function renderPlanMatch() {
  if (!netSess || !netLast) return;
  pmFillSelects();
  const rid = $("pmRadio").value, l = proj.links.find(x => x.id === $("pmLink").value);
  const here = rid ? findRadio(rid) : null;
  if (!here) { pmSet(`<tr><td class="mut">Pick which radio in the plan this is (or add it from the scan list with <b>Add to plan</b>).</td></tr>`); $("pmApply").disabled = true; return; }
  const real = pmReal(here);
  const far = l ? findRadio(l.a === rid ? l.b : l.a) : null;
  if (far) real.rmodel = keepAntenna(real.rmodel ?? pmSameModel(real), far.model, real.remote?.antennaGain);
  const res = l ? calcLink(l) : null, ok = res && !res.error;
  const expHere = ok ? (l.a === rid ? res.rssiBA : res.rssiAB) : null, expFar = ok ? (l.a === rid ? res.rssiAB : res.rssiBA) : null;
  const same = (a, b) => a === b ? "" : " class=\"warn\"";
  const mName = x => x ? (x.m ? esc(x.m.name) + (x.byGain != null ? ` <span class="mut">(antenna ${f1(x.byGain, 0)} dBi reported by the radio)</span>` : "") + (x.assumed ? ` <span class="mut">(same as this end – airFiber links pair identical radios)</span>` : "") + (x.kept ? ` <span class="mut">(antenna kept from plan)</span>` : x.antennaGuess ? ` <span class="warn">(antenna guessed – ${x.reportedGain != null ? `the radio reports a ${f1(x.reportedGain, 0)} dBi antenna, which isn't in the library` : "this radio can't report its antenna"}; pick or add the right one after copying)</span>` : "") : `${esc(x.text)} <span class="bad">not in the radio library</span>`) : "–";
  const gap = (meas, exp) => meas == null || exp == null ? "" : (() => { const g = exp - meas; return ` <span class="${Math.abs(g) <= 5 ? "ok" : Math.abs(g) <= 10 ? "warn" : "bad"}">(${g > 0 ? f1(g) + " dB weaker" : f1(-g) + " dB stronger"} than plan)</span>`; })();
  const rows = [
    ["", "Plan", "Radio"],
    [`Model – ${esc(here.site.name)}`, esc(here.model.name), mName(real.model), real.model?.m && real.model.m.id !== here.model.id],
    ...(far ? [[`Model – ${esc(far.site.name)}`, esc(far.model.name), mName(real.rmodel), real.rmodel?.m && real.rmodel.m.id !== far.model.id]] : []),
    ...(l ? [["Frequency", `${f1(l.freq, 3)} GHz`, real.freq ? `${f1(real.freq, 3)} GHz` : "–", real.freq && Math.abs(real.freq - l.freq) > 0.0005],
             ["Channel width", `${l.bw} MHz`, real.width ? `${real.width} MHz` : "–", real.width && real.width !== l.bw]] : []),
    [`Tx power – ${esc(here.site.name)}`, `${f1(here.radio.tx, 0)} dBm`, real.tx != null ? `${f1(real.tx, 0)} dBm` : "–", real.tx != null && Math.round(real.tx) !== Math.round(here.radio.tx)],
    ...(far ? [[`Tx power – ${esc(far.site.name)}`, `${f1(far.radio.tx, 0)} dBm`, real.remote?.txPower != null ? `${f1(real.remote.txPower, 0)} dBm` : "–", real.remote?.txPower != null && Math.round(real.remote.txPower) !== Math.round(far.radio.tx)]] : []),
    ...(l ? [[`Signal at ${esc(here.site.name)}`, expHere != null ? `${f1(expHere)} dBm` : "–", real.signal != null ? `${f1(real.signal, 0)} dBm${gap(real.signal, expHere)}` : "–"],
             [`Signal at ${esc(far.site.name)}`, expFar != null ? `${f1(expFar)} dBm` : "–", real.remote?.signal != null ? `${f1(real.remote.signal, 0)} dBm${gap(real.remote.signal, expFar)}` : "–"]] : []),
  ];
  pmSet(rows.map((r, i) => i === 0 ? `<tr><th></th><th>${r[1]}</th><th>${r[2]}</th></tr>` : `<tr><td>${r[0]}</td><td>${r[1]}</td><td${r[3] ? " class=\"warn\"" : ""}>${r[2]}</td></tr>`).join(""));
  const changes = rows.slice(1).filter(r => r[3]).length;
  $("pmApply").disabled = !changes;
  $("pmApply").textContent = changes ? `⬇ Use radio settings in plan (${changes} change${changes > 1 ? "s" : ""})` : "✔ Plan matches the radio";
  if (!l) pmNote(`${esc(here.site.name)} has no link in the plan yet – only this radio's model and Tx power can be copied.`);
}
// a Rocket reports itself, not its antenna: keep the plan's Rocket variant (dish, sector…) when there is one
// Radios with an external antenna (Rocket, LTU Rocket, airFiber 5X/5XHD/11FX) report the radio, not the antenna.
// When the radio reports its antenna gain (airFiber), pick the library entry with that gain; otherwise keep
// the plan's antenna for that radio, or flag the antenna as a guess.
const EXT_ANT = /^(Rocket|LTU Rocket|airFiber 5X|airFiber 11)/i;
function keepAntenna(real, planModel, gain = null) {
  if (!real?.m || real.assumed || !EXT_ANT.test(real.text)) return real;
  const core = real.m.name.split(" + ")[0];
  if (gain != null) {
    const best = allRadios().filter(r => r.name.split(" + ")[0] === core).sort((a, b) => Math.abs(a.gain - gain) - Math.abs(b.gain - gain))[0];
    if (best && Math.abs(best.gain - gain) <= 1.5) return { ...real, m: best, byGain: gain };
  }
  return planModel.name.startsWith(core) ? { ...real, m: planModel, kept: true } : { ...real, antennaGuess: true, reportedGain: gain };
}
// classic airFiber doesn't report the far end's model; a PtP airFiber link is always the same model at both ends
function pmSameModel(real) { return real.model && /^airFiber/i.test(real.model.text) ? { m: real.model.m, text: real.model.text, assumed: true } : null; }
const pmSet = html => { if (html !== pmHtml) $("pmTable").innerHTML = pmHtml = html; };
const pmNote = html => { $("pmNote").innerHTML = html; };
["pmRadio", "pmLink"].forEach(id => $(id).onchange = () => { if (id === "pmRadio") $("pmLink").dataset.for = ""; pmHtml = ""; renderPlanMatch(); });
$("pmApply").onclick = () => {
  const rid = $("pmRadio").value, here = findRadio(rid); if (!here || !netLast) return;
  const l = proj.links.find(x => x.id === $("pmLink").value), far = l ? findRadio(l.a === rid ? l.b : l.a) : null;
  const real = pmReal(here); if (far) real.rmodel = keepAntenna(real.rmodel ?? pmSameModel(real), far.model, real.remote?.antennaGain);
  const done = [], notes = [];
  const setModel = (f, x) => { if (x?.m && x.m.id !== f.model.id) { f.radio.model = x.m.id; done.push(`${f.site.name}: ${x.m.name}`); if (x.antennaGuess) notes.push(`${f.site.name}: the antenna (${x.m.name.split(" + ")[1] || "?"}) is a guess${x.reportedGain != null ? ` – the radio reports ${f1(x.reportedGain, 0)} dBi; add that antenna in the Radios tab (⧉ copy the model and change the gain)` : ""}. Tap its model in the Plan tab to pick the right one.`); } else if (x && !x.m) notes.push(`${f.site.name}'s model "${x.text}" isn't in the radio library – add it in the Radios tab, then pick it.`); };
  setModel(here, real.model); if (far) setModel(far, real.rmodel);
  const setTx = (f, tx) => { if (tx == null) return; const max = radioById(f.radio.model).tx, v = Math.min(Math.round(tx), max);
    if (v !== Math.round(f.radio.tx)) { f.radio.tx = v; done.push(`${f.site.name} Tx ${v} dBm`); } if (tx > max) notes.push(`${f.site.name} reports ${f1(tx, 0)} dBm, above the model's ${max} dBm – capped.`); };
  setTx(here, real.tx); if (far) setTx(far, real.remote?.txPower);
  if (l) {
    if (real.freq && Math.abs(real.freq - l.freq) > 0.0005) { l.freq = +real.freq.toFixed(4); done.push(`${f1(l.freq, 3)} GHz`); }
    if (real.width && real.width !== l.bw) {
      const A = radioById(findRadio(l.a).radio.model), B = radioById(findRadio(l.b).radio.model);
      if (A.widths.includes(real.width) && B.widths.includes(real.width)) { l.bw = real.width; done.push(`${real.width} MHz`); }
      else notes.push(`The radios run ${real.width} MHz, which the plan's models don't list – check the models.`);
    }
  }
  // remember the radio's address so it's recognised straight away next time
  here.radio.ip = netSess.host.split(":")[0];
  if (netLast.macs?.length && !here.radio.mac) here.radio.mac = netLast.macs[0];
  if (far && netLast.peer?.ip && !far.radio.ip) far.radio.ip = netLast.peer.ip;
  persist(); renderAll(); pmHtml = ""; pmOpts = ""; renderPlanMatch();
  pmNote((done.length ? `✔ Updated: ${esc(done.join(", "))}.` : "Nothing to change.") + (notes.length ? " ⚠ " + esc(notes.join(" ")) : "")
    + (l && netLast.stations > 1 ? ` <span class="mut">This radio is an AP with ${netLast.stations} clients; the signal figures are for the first one. Connect to each client radio to check its own link.</span>` : ""));
};
function renderLoc() {
  if (!netSess) return;
  if (!$("locSite").value || !$("locPeerSite").value) locAutoSites(false);
  const rows = [];
  const add = (end, key, src, p, acc, note) => p && rows.push({ end, key, src, p, acc, note });
  add("this", "gps", "radio GPS", loc.gps, loc.gps?.acc, loc.gps ? `${loc.gps.sats ?? "?"} satellites${loc.gps.dop ? `, HDOP ${loc.gps.dop}` : ""}` : "");
  add("this", "cfg", "location saved in the radio", loc.cfg, null, "typed in by whoever set the radio up");
  add("this", "phone", "phone GPS average at the radio", loc.phone, loc.phone?.acc, "");
  add("peer", "peerGps", "far-end radio GPS", loc.peerGps, loc.peerGps?.acc, loc.peerName || "");
  add("peer", "peerCfg", "location saved in the far-end radio", loc.peerCfg, null, loc.peerName || "");
  const none = `<tr><td colspan="4" class="mut">${loc.cfgDone ? "This radio reports no GPS fix and has no saved location." : "Reading the radio's location…"} Use <b>Read far-end location</b> or <b>Use my GPS here</b>.</td></tr>`;
  const html = `<tr><th>End</th><th>Source</th><th>Position</th><th></th></tr>` + (rows.length ? rows.map((r, i) => {
    const siteId = $(r.end === "this" ? "locSite" : "locPeerSite").value, site = proj.sites.find(s => s.id === siteId);
    const off = site ? haversine(site.lat, site.lon, r.p.lat, r.p.lon) : null;
    return `<tr><td>${r.end === "this" ? "This radio" : "Far end"}</td><td>${esc(r.src)}${r.note ? `<br><span class="mut">${esc(r.note)}</span>` : ""}</td>
      <td>${fmtLL(r.p)}${r.acc ? `<br><span class="mut">±${r.acc} m</span>` : ""}${off != null ? `<br><span class="${off > 50 ? "warn" : "mut"}">${off < 1 ? "same as" : f1(off, 0) + " m from"} ${esc(site.name)}</span>` : ""}</td>
      <td><button class="b${off != null && off > 1 ? " p" : ""}" data-loc="${i}" ${site ? "" : "disabled title='Pick the site above first'"}>Set ${site ? esc(site.name) : "site"}</button></td></tr>`;
  }).join("") : none);
  locRowsData = rows;
  if (html !== locHtml) { $("locRows").innerHTML = locHtml = html; } // redrawn only on change, so clicks aren't lost
  locCheck();
}
$("locRows").addEventListener("click", e => {
  const b = e.target.closest("[data-loc]"); if (!b) return;
  const r = locRowsData[+b.dataset.loc], site = proj.sites.find(s => s.id === $(r.end === "this" ? "locSite" : "locPeerSite").value);
  if (!site) return;
  moveSite(site, r.p.lat, r.p.lon, { src: r.src, acc: r.acc || null, at: new Date().toISOString() });
  renderLoc();
});
["locSite", "locPeerSite"].forEach(id => $(id).onchange = renderLoc);
document.querySelector('[data-tab="net"]').addEventListener("click", () => locAutoSites(false));

// compare the link distance the radio measures with the distance between the two sites in the plan
function locCheck() {
  const a = proj.sites.find(s => s.id === $("locSite").value), b = proj.sites.find(s => s.id === $("locPeerSite").value), d = netLast?.distance;
  if (!a || !b || a === b || !d) { $("locCheck").textContent = d ? `The radio measures the link as ${f1(d / 1000, 2)} km. Pick both sites to compare with the plan.` : ""; return; }
  const plan = haversine(a.lat, a.lon, b.lat, b.lon), diff = Math.abs(plan - d), tol = Math.max(150, plan * 0.03);
  $("locCheck").innerHTML = `Radio measures the link as <b>${f1(d / 1000, 2)} km</b>; ${esc(a.name)} ↔ ${esc(b.name)} in the plan is <b>${f1(plan / 1000, 2)} km</b>. ` +
    (diff <= tol ? `<span class="ok">✔ Positions agree (radio distance is only accurate to about ±100 m).</span>`
      : `<span class="warn">⚠ ${f1(diff / 1000, 2)} km apart: one of the site positions is probably wrong. Set them from a GPS source above.</span>`);
}

$("locPeer").onclick = async () => {
  const ip = peerIp();
  if (!netSess) return;
  if (!ip) { $("locCheck").textContent = "The radio doesn't report the far end's IP address (no link up, or the far end has no management IP)."; return; }
  $("locPeer").disabled = true; $("locCheck").textContent = `Logging in to the far end at ${ip} with the same username and password…`;
  try {
    const p = await netSess.peerLocation(ip);
    loc.peerGps = p.gps || loc.peerGps; loc.peerCfg = p.configured; loc.peerName = `${p.hostname || ip} (${p.model || "radio"})`;
    if (!p.gps && !p.configured) $("locCheck").textContent = `${p.hostname || ip} has no GPS fix and no saved location.`;
    renderLoc();
  } catch (e) { $("locCheck").textContent = `Could not read the far end (${ip}): ${e.message}.`; }
  finally { $("locPeer").disabled = false; }
};
$("locPhone").onclick = () => {
  $("locPhone").disabled = true;
  gpsAverage((lat, lon, best) => { loc.phone = { lat, lon, acc: +best.toFixed(1) /* best single fix; the average is usually better */ }; $("locPhone").disabled = false; renderLoc(); }, 30, "locCheck");
  setTimeout(() => { $("locPhone").disabled = false; }, 32000);
};

// ---------------------------------------------------------------- start theme (must run last: it redraws)
applyTheme(); themeReady = true; refresh();
