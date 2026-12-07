// UISP Design Center interchange.
// Design Center has no public API; it exchanges designs as KMZ/KML files
// (Design Center → "Export" → KMZ). This module reads those files into a LinkAlign
// project and writes LinkAlign projects back out as KMZ (Design Center, Google Earth, QGIS).
// No dependencies: a minimal ZIP reader/writer using the browser's DecompressionStream.

// ---------------------------------------------------------------- ZIP
const u16 = (v, o) => v.getUint16(o, true), u32 = (v, o) => v.getUint32(o, true);

async function inflateRaw(bytes) {
  const ds = new DecompressionStream("deflate-raw");
  const out = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

// returns { name: Uint8Array }
export async function unzip(buf) {
  const v = new DataView(buf), bytes = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (u32(v, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("not a ZIP/KMZ file");
  const count = u16(v, eocd + 10);
  let p = u32(v, eocd + 16);
  const files = {}, dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (u32(v, p) !== 0x02014b50) throw new Error("corrupt ZIP directory");
    const method = u16(v, p + 10), csize = u32(v, p + 20), nlen = u16(v, p + 28), xlen = u16(v, p + 30), clen = u16(v, p + 32), loc = u32(v, p + 42);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (name.endsWith("/")) continue;
    const start = loc + 30 + u16(v, loc + 26) + u16(v, loc + 28), data = bytes.subarray(start, start + csize);
    if (method === 0) files[name] = data;
    else if (method === 8) files[name] = await inflateRaw(data);
    // other methods (rare in KMZ) are skipped
  }
  return files;
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

// files: { name: string|Uint8Array } → Blob (stored, no compression)
export function zip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let off = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = typeof content === "string" ? enc.encode(content) : content, nm = enc.encode(name), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true);
    parts.push(h, nm, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    central.push(c, nm);
    off += 30 + nm.length + data.length;
  }
  const csize = central.reduce((s, x) => s + x.byteLength, 0), n = Object.keys(files).length;
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, n, true); e.setUint16(10, n, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, e], { type: "application/vnd.google-earth.kmz" });
}

// ---------------------------------------------------------------- KML → project
const RE = 6371008.8, D2R = Math.PI / 180;
const dist = (a, b) => { const dLa = (b.lat - a.lat) * D2R, dLo = (b.lon - a.lon) * D2R, x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.sin(dLo / 2) ** 2; return 2 * RE * Math.asin(Math.sqrt(x)); };
const SAME_SITE_M = 25; // points closer than this are treated as one site (e.g. AP + backhaul on one tower)

const kids = (el, tag) => [...el.getElementsByTagNameNS("*", tag)];
const first = (el, tag) => el.getElementsByTagNameNS("*", tag)[0];
const txt = (el, tag) => first(el, tag)?.textContent.trim() || "";
const coords = s => s.trim().split(/\s+/).map(t => t.split(",").map(Number)).filter(c => c.length >= 2 && !isNaN(c[0]) && !isNaN(c[1])).map(([lon, lat, alt]) => ({ lat, lon, alt: alt || 0 }));
const stripHtml = s => s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

function placemarkText(pm) {
  const data = kids(pm, "Data").map(d => `${d.getAttribute("name")}: ${txt(d, "value")}`);
  const simple = kids(pm, "SimpleData").map(d => `${d.getAttribute("name")}: ${d.textContent.trim()}`);
  const folders = [];
  for (let p = pm.parentElement; p; p = p.parentElement)
    if (p.localName === "Folder") folders.push([...p.children].find(c => c.localName === "name")?.textContent.trim() || "");
  const own = [...pm.children].find(c => c.localName === "name")?.textContent.trim() || "";
  return { name: own, desc: stripHtml(txt(pm, "description")), extra: [...data, ...simple].join(" | "), folders: folders.filter(Boolean).join(" / ") };
}

// pick the catalog radio whose name best matches the text (longest name contained in it)
export function matchRadio(text, radios) {
  const t = text.toLowerCase().replace(/[^a-z0-9]+/g, " ");
  let best = null;
  for (const r of radios) {
    const core = r.name.split(" + ")[0].toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (core.length > 3 && t.includes(core) && (!best || core.length > best.len)) best = { r, len: core.length };
  }
  return best?.r || null;
}
function matchFreq(text) {
  const g = text.match(/(\d+(?:\.\d+)?)\s*GHz/i); if (g) return +g[1];
  const m = text.match(/(\d{4,5})\s*MHz/i); if (m) return +m[1] / 1000;
  return null;
}
function matchWidth(text) {
  const m = text.match(/(?:width|channel|bw)[^0-9]{0,15}(\d{2,4})\s*MHz/i); return m ? +m[1] : null;
}
function matchHeight(text) {
  const m = text.match(/(?:height|agl|mount)[^0-9-]{0,15}(\d+(?:\.\d+)?)\s*(m|ft)\b/i);
  return m ? +(m[2].toLowerCase() === "ft" ? m[1] * 0.3048 : +m[1]).toFixed(1) : null;
}

/**
 * Parse KML text into a LinkAlign project.
 * @param kmlText  KML document
 * @param radios   allRadios() catalog
 * @param uid      id generator
 * @returns { project, stats }
 */
export function kmlToProject(kmlText, radios, uid, defaultName = "UISP import") {
  const doc = new DOMParser().parseFromString(kmlText, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("the KML could not be parsed");
  if (isDesignCenter(doc)) return designCenterToProject(doc, radios, uid, defaultName);
  const def = radios[0];
  const sites = [], links = [], stats = { points: 0, lines: 0, skipped: 0, matched: 0 };
  const siteAt = (pt, name) => {
    let s = sites.find(x => dist(x, pt) < SAME_SITE_M);
    if (!s) { s = { id: uid(), name: name || `Site ${sites.length + 1}`, lat: +pt.lat.toFixed(6), lon: +pt.lon.toFixed(6), gnd: null, radios: [] }; sites.push(s); }
    return s;
  };
  const addRadio = (s, info, alt, altMode) => {
    const all = `${info.name} ${info.desc} ${info.extra} ${info.folders}`;
    const m = matchRadio(all, radios);
    const model = m || def;
    const h = matchHeight(all) ?? (altMode === "relativeToGround" && alt > 0 ? +alt.toFixed(1) : 15);
    const r = { id: uid(), model: model.id, label: info.name && info.name !== s.name ? info.name : "", h, tx: model.tx, cable: 0, _freq: matchFreq(all), _bw: matchWidth(all), _matched: !!m };
    s.radios.push(r); return r;
  };

  const pms = kids(doc, "Placemark");
  // pass 1: points become sites/radios
  for (const pm of pms) {
    const pt = first(pm, "Point"); if (!pt) continue;
    const c = coords(txt(pt, "coordinates"))[0]; if (!c) { stats.skipped++; continue; }
    stats.points++;
    const info = placemarkText(pm), altMode = txt(pm, "altitudeMode");
    const s = siteAt(c, info.name);
    addRadio(s, info, c.alt, altMode);
  }
  // a bare site marker next to recognised devices is just the site, not a radio
  for (const s of sites) if (s.radios.some(r => r._matched)) s.radios = s.radios.filter(r => r._matched);
  // pass 2: 2-point lines between sites become links
  for (const pm of pms) {
    const ls = first(pm, "LineString"); if (!ls || first(pm, "Point")) continue;
    const cs = coords(txt(ls, "coordinates"));
    if (cs.length < 2) { stats.skipped++; continue; }
    stats.lines++;
    const info = placemarkText(pm), all = `${info.name} ${info.desc} ${info.extra}`;
    const [p1, p2] = [cs[0], cs[cs.length - 1]];
    const sA = siteAt(p1), sB = siteAt(p2);
    if (sA === sB) { stats.skipped++; continue; }
    const linked = new Set(links.flatMap(l => [l.a, l.b]));
    const pick = s => s.radios.find(r => !linked.has(r.id)) || s.radios[0] || addRadio(s, { name: "", desc: "", extra: "", folders: "" }, 0, "");
    const rA = pick(sA), rB = pick(sB);
    const mA = radios.find(r => r.id === rA.model) || def, mB = radios.find(r => r.id === rB.model) || def;
    const freq = matchFreq(all) ?? rA._freq ?? rB._freq ?? mA.fDef;
    const widths = mA.widths.filter(w => mB.widths.includes(w)), ws = widths.length ? widths : mA.widths;
    const bwText = matchWidth(all) ?? rA._bw ?? rB._bw;
    const bw = ws.includes(bwText) ? bwText : ws.includes(20) ? 20 : ws[0];
    links.push({ id: uid(), a: rA.id, b: rB.id, freq, bw });
  }
  // sites that never got a radio (only reachable via a line endpoint) get the default
  for (const s of sites) { if (!s.radios.length) s.radios.push({ id: uid(), model: def.id, label: "", h: 15, tx: def.tx, cable: 0 }); s.radios.forEach(r => { if (r._matched) stats.matched++; delete r._freq; delete r._bw; delete r._matched; }); }
  if (!sites.length) throw new Error("no sites (Point placemarks) found in the file");
  const docEl = first(doc, "Document");
  const name = (docEl && [...docEl.children].find(c => c.localName === "name")?.textContent.trim()) || defaultName;
  return { project: { name, settings: {}, sites, links, terrain: {}, source: "uisp-design-center" }, stats };
}

// ---------------------------------------------------------------- UISP Design Center export format
// Each top-level Folder is a device (a Point styled #radio… or #apPtmp…); each sub-Folder is a device
// linked to it, holding its Point plus "Terrain profile", "UISP Design Center terrain profile" (256 SRTM
// ground heights along the path) and "Line of Sight" lines. "axisLabels" folders hold the height-scale
// drawing ("5 m", "10 m"…) and are ignored. Descriptions: "latitude: …, longitude: …, altitude: 1284 m, height: 9 m"
// (altitude = antenna height above sea level). The file has no device models or frequencies.
const childEls = (el, name) => [...el.children].filter(c => c.localName === name);
const ownName = el => childEls(el, "name")[0]?.textContent.trim() || "";
function isDesignCenter(doc) {
  return kids(doc, "Placemark").some(pm => ownName(pm) === "UISP Design Center terrain profile" || /^#(radio|apPtmp)/.test(txt(pm, "styleUrl")));
}
const DC_DEFAULT = { ap: ["ac-sec90", "sector"], client: ["ac-lbg2", "cpe"], ptp: ["ac-pbg2", "ptp"] };
function dcModel(radios, role) {
  const [id, kind] = DC_DEFAULT[role];
  return radios.find(r => r.id === id) || radios.find(r => r.kind === kind) || radios[0];
}
function designCenterToProject(doc, radios, uid, defaultName) {
  const sites = [], links = [], terrain = {}, stats = { points: 0, lines: 0, skipped: 0, matched: 0, designCenter: true, guessed: 0 };
  const key = (a, b) => [a.lat, a.lon, b.lat, b.lon].map(v => (+v).toFixed(5)).join(",");
  const siteAt = (pt, name) => {
    let st = sites.find(x => dist(x, pt) < SAME_SITE_M);
    if (!st) { st = { id: uid(), name: name || `Site ${sites.length + 1}`, lat: +pt.lat.toFixed(6), lon: +pt.lon.toFixed(6), gnd: null, radios: [] }; sites.push(st); }
    return st;
  };
  // the device Point placed directly in a folder → radio
  const deviceOf = (folder, role) => {
    const pm = childEls(folder, "Placemark").find(p => first(p, "Point")); if (!pm) return null;
    const c = coords(txt(first(pm, "Point"), "coordinates"))[0]; if (!c) return null;
    stats.points++;
    const name = ownName(pm) || ownName(folder), desc = stripHtml(txt(pm, "description"));
    const isAp = /^#apPtmp/.test(txt(pm, "styleUrl"));
    const h = +(desc.match(/height:\s*(-?\d+(?:\.\d+)?)\s*m/i)?.[1] ?? 15);
    const alt = desc.match(/altitude:\s*(-?\d+(?:\.\d+)?)\s*m/i)?.[1];
    const named = matchRadio(`${name} ${desc}`, radios);
    const model = named || dcModel(radios, isAp ? "ap" : role);
    if (named) stats.matched++; else stats.guessed++;
    const st = siteAt(c, name);
    if (st.gnd == null && alt != null) st.gnd = +(+alt - h).toFixed(1);
    let label = name === st.name && !isAp ? "" : name + (isAp ? " (AP)" : "");
    if (label && st.radios.some(r => r.label === label)) { let i = 2; while (st.radios.some(r => r.label === `${label} #${i}`)) i++; label += ` #${i}`; }
    const r = { id: uid(), model: model.id, label, h: +h.toFixed(1), tx: model.tx, cable: 0 };
    st.radios.push(r);
    return { r, st, isAp, model };
  };
  const top = first(doc, "Document") || doc.documentElement;
  for (const f of childEls(top, "Folder")) {
    if (ownName(f) === "axisLabels") continue;
    const parentRole = "ptp";
    let parent = null;
    const subs = childEls(f, "Folder").filter(x => ownName(x) !== "axisLabels");
    // a device's role depends on what it links to: an AP serves clients, otherwise it's a PtP radio
    parent = deviceOf(f, parentRole);
    if (!parent) { stats.skipped++; continue; }
    for (const sf of subs) {
      const child = deviceOf(sf, parent.isAp ? "client" : "ptp");
      if (!child) { stats.skipped++; continue; }
      if (child.st === parent.st) { stats.skipped++; continue; }
      stats.lines++;
      const m = parent.model, n = child.model;
      const widths = m.widths.filter(w => n.widths.includes(w)), ws = widths.length ? widths : m.widths;
      links.push({ id: uid(), a: parent.r.id, b: child.r.id, freq: m.fDef, bw: ws.includes(20) ? 20 : ws[0] });
      // Design Center's own SRTM terrain profile → 100 evenly spaced ground heights (LinkAlign's format)
      const prof = childEls(sf, "Placemark").find(p => ownName(p) === "UISP Design Center terrain profile");
      const zs = prof ? txt(prof, "coordinates").trim().split(/\s+/).map(t => +t.split(",")[2]).filter(Number.isFinite) : [];
      if (zs.length >= 2) {
        const N = 100, out = [];
        for (let i = 0; i < N; i++) { const x = i / (N - 1) * (zs.length - 1), j = Math.min(Math.floor(x), zs.length - 2), t = x - j; out.push(+(zs[j] * (1 - t) + zs[j + 1] * t).toFixed(1)); }
        terrain[key(parent.st, child.st)] = out;
      }
    }
  }
  if (!sites.length) throw new Error("no devices found in the Design Center file");
  const docEl = first(doc, "Document");
  const name = (docEl && ownName(docEl)) || defaultName;
  return { project: { name, settings: {}, sites, links, terrain, source: "uisp-design-center" }, stats };
}

// File → { project, stats }  (accepts .kmz or .kml)
export async function importDesignFile(file, radios, uid) {
  const buf = await file.arrayBuffer(), head = new Uint8Array(buf, 0, 4);
  let kml;
  if (head[0] === 0x50 && head[1] === 0x4b) { // "PK" → KMZ
    const files = await unzip(buf);
    const name = Object.keys(files).find(n => /(^|\/)doc\.kml$/i.test(n)) || Object.keys(files).find(n => /\.kml$/i.test(n));
    if (!name) throw new Error("the KMZ contains no .kml file");
    kml = new TextDecoder().decode(files[name]);
  } else kml = new TextDecoder().decode(buf);
  return kmlToProject(kml, radios, uid, file.name.replace(/\.(kmz|kml)$/i, ""));
}

// ---------------------------------------------------------------- project → KMZ
const x = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));
const kmlColor = hex => { const h = hex.replace("#", ""); return "ff" + h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2); }; // #rrggbb → aabbggrr

/**
 * @param proj      LinkAlign project
 * @param radioById catalog lookup
 * @param linkInfo  linkId → { color, summary } (optional)
 */
export function projectToKmz(proj, radioById, linkInfo = () => ({})) {
  const findRadio = rid => { for (const s of proj.sites) for (const r of s.radios) if (r.id === rid) return { site: s, radio: r, model: radioById(r.model) }; return null; };
  const data = obj => `<ExtendedData>${Object.entries(obj).map(([k, v]) => `<Data name="${x(k)}"><value>${x(v)}</value></Data>`).join("")}</ExtendedData>`;
  const sites = proj.sites.map(s => {
    const h = Math.max(0, ...s.radios.map(r => r.h));
    const desc = s.radios.map(r => { const m = radioById(r.model); return `${r.label ? r.label + ": " : ""}${m.name}, ${r.h} m AGL, ${r.tx} dBm`; }).join("<br>");
    return `<Placemark><name>${x(s.name)}</name><styleUrl>#site</styleUrl><description><![CDATA[${desc}]]></description>${data({ ground_m: s.gnd ?? "", height_m: h, radios: s.radios.map(r => radioById(r.model).name).join("; ") })}<Point><altitudeMode>relativeToGround</altitudeMode><coordinates>${s.lon},${s.lat},${h}</coordinates></Point></Placemark>`;
  }).join("\n");
  const links = proj.links.map(l => {
    const A = findRadio(l.a), B = findRadio(l.b); if (!A || !B) return "";
    const info = linkInfo(l.id) || {}, col = kmlColor(info.color || "#3fb6ff");
    return `<Placemark><name>${x(A.site.name)} ↔ ${x(B.site.name)}</name><description><![CDATA[${A.model.name} ↔ ${B.model.name}<br>${l.freq} GHz, ${l.bw} MHz${info.summary ? "<br>" + info.summary : ""}]]></description><Style><LineStyle><color>${col}</color><width>4</width></LineStyle></Style>${data({ frequency_GHz: l.freq, width_MHz: l.bw, radio_a: A.model.name, radio_b: B.model.name })}<LineString><altitudeMode>relativeToGround</altitudeMode><coordinates>${A.site.lon},${A.site.lat},${A.radio.h} ${B.site.lon},${B.site.lat},${B.radio.h}</coordinates></LineString></Placemark>`;
  }).join("\n");
  const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${x(proj.name || "LinkAlign project")}</name>
<Style id="site"><IconStyle><Icon><href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon></IconStyle></Style>
<Folder><name>Sites</name>
${sites}
</Folder><Folder><name>Links</name>
${links}
</Folder></Document></kml>`;
  return zip({ "doc.kml": kml });
}
