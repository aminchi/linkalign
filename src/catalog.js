// Radio catalog. Built-in specs are APPROXIMATE typical values for planning –
// always confirm gain, max Tx power and supported channel widths on the datasheet.
// Users can duplicate any built-in, edit it, or add their own radios (stored on the device).
//
// Fields:
//   family   – radios only link to radios of the same family (protocol)
//   fMin/fMax – supported band (GHz); fDef – default planning frequency
//   gain dBi, tx = max conducted Tx power dBm, widths = channel widths MHz
//   maxMod   – index into the modulation table (7 = 64QAM 5/6, 9 = 256QAM 5/6, 11 = 1024QAM 5/6)
//   ss = spatial streams, beam = half-power beamwidth (°), kind = ptp | sector | cpe

const AC5 = { family: "airMAX AC", fMin: 5.15, fMax: 5.875, fDef: 5.8, widths: [10, 20, 40, 80], maxMod: 9, ss: 2 };
const LTU = { family: "LTU", fMin: 5.15, fMax: 5.95, fDef: 5.8, widths: [10, 20, 30, 40, 50, 60, 80], maxMod: 11, ss: 2 };
const AF5 = { family: "airFiber 5", fMin: 4.8, fMax: 6.2, fDef: 5.8, widths: [10, 20, 30, 40, 50, 60, 80, 100], maxMod: 11, ss: 2 };
// classic airFiber 5X (airOS-based, links only with another AF-5X)
const AF5X = { family: "airFiber 5X", fMin: 4.9, fMax: 5.95, fDef: 5.8, widths: [10, 20, 30, 40, 50, 100], maxMod: 8, ss: 2 };
const M5 = { family: "airMAX M", fMin: 5.17, fMax: 5.875, fDef: 5.8, widths: [5, 10, 20, 40], maxMod: 7, ss: 2 };
const WAVE = { family: "Wave (60 GHz)", fMin: 57.24, fMax: 70.2, fDef: 60.48, widths: [2160], maxMod: 7, ss: 1 };
const GB = { family: "GigaBeam (60 GHz)", fMin: 57.24, fMax: 66, fDef: 60.48, widths: [2160], maxMod: 7, ss: 1 };
const MIM = { family: "Mimosa", fMin: 4.9, fMax: 6.4, fDef: 5.8, widths: [20, 40, 80], maxMod: 9, ss: 2 };
const EPMP = { family: "Cambium ePMP", fMin: 4.9, fMax: 5.97, fDef: 5.8, widths: [5, 10, 20, 40, 80], maxMod: 9, ss: 2 };
const MT = { family: "MikroTik 5 GHz", fMin: 4.92, fMax: 6.1, fDef: 5.8, widths: [20, 40, 80], maxMod: 9, ss: 2 };

export const BUILTIN_RADIOS = [
  // airMAX AC – 5 GHz
  { id: "ac-rd30", vendor: "Ubiquiti", name: "Rocket 5AC Prism + RocketDish 30 dBi", ...AC5, gain: 30, tx: 25, beam: 5, kind: "ptp" },
  { id: "ac-rd34", vendor: "Ubiquiti", name: "Rocket 5AC Prism + RocketDish 34 dBi", ...AC5, gain: 34, tx: 25, beam: 3, kind: "ptp" },
  { id: "ac-pb620", vendor: "Ubiquiti", name: "PowerBeam 5AC 620", ...AC5, gain: 29, tx: 25, beam: 4, kind: "ptp" },
  { id: "ac-pb500", vendor: "Ubiquiti", name: "PowerBeam 5AC 500", ...AC5, gain: 27, tx: 25, beam: 5, kind: "ptp" },
  { id: "ac-pbg2", vendor: "Ubiquiti", name: "PowerBeam 5AC Gen2", ...AC5, gain: 25, tx: 25, beam: 7, kind: "ptp" },
  { id: "ac-lblr", vendor: "Ubiquiti", name: "LiteBeam 5AC LR", ...AC5, gain: 26, tx: 25, beam: 6, kind: "cpe" },
  { id: "ac-lbg2", vendor: "Ubiquiti", name: "LiteBeam 5AC Gen2", ...AC5, gain: 23, tx: 25, beam: 8, kind: "cpe" },
  { id: "ac-nbg2", vendor: "Ubiquiti", name: "NanoBeam 5AC Gen2", ...AC5, gain: 19, tx: 25, beam: 15, kind: "cpe" },
  { id: "ac-ns", vendor: "Ubiquiti", name: "NanoStation 5AC", ...AC5, gain: 16, tx: 25, beam: 30, kind: "cpe" },
  { id: "ac-nsl", vendor: "Ubiquiti", name: "NanoStation 5AC Loco", ...AC5, gain: 13, tx: 25, beam: 45, kind: "cpe" },
  { id: "ac-sec90", vendor: "Ubiquiti", name: "Rocket 5AC Prism + 90° sector 20 dBi", ...AC5, gain: 20, tx: 25, beam: 90, kind: "sector" },
  // LTU – 5 GHz
  { id: "ltu-rd30", vendor: "Ubiquiti", name: "LTU Rocket + 30 dBi dish", ...LTU, gain: 30, tx: 25, beam: 5, kind: "ptp" },
  { id: "ltu-lr", vendor: "Ubiquiti", name: "LTU Long-Range", ...LTU, gain: 26, tx: 25, beam: 6, kind: "cpe" },
  { id: "ltu-pro", vendor: "Ubiquiti", name: "LTU Pro", ...LTU, gain: 24, tx: 25, beam: 7, kind: "cpe" },
  { id: "ltu-lite", vendor: "Ubiquiti", name: "LTU Lite", ...LTU, gain: 13, tx: 25, beam: 30, kind: "cpe" },
  // airFiber
  { id: "af5xhd-30", vendor: "Ubiquiti", name: "airFiber 5XHD + 30 dBi dish", ...AF5, gain: 30, tx: 27, beam: 5, kind: "ptp" },
  { id: "af5x-23", vendor: "Ubiquiti", name: "airFiber 5X + 23 dBi dish", ...AF5X, gain: 23, tx: 25, beam: 9, kind: "ptp" },
  { id: "af24", vendor: "Ubiquiti", name: "airFiber 24", family: "airFiber 24", fMin: 24.05, fMax: 24.25, fDef: 24.1, widths: [50, 100], maxMod: 7, ss: 2, gain: 33, tx: 20, beam: 3, kind: "ptp" },
  { id: "af60lr", vendor: "Ubiquiti", name: "airFiber 60 LR", family: "airFiber 60", fMin: 57.2, fMax: 66, fDef: 60.48, widths: [2160], maxMod: 9, ss: 1, gain: 38, tx: 10, beam: 1, kind: "ptp" },
  { id: "af60", vendor: "Ubiquiti", name: "airFiber 60", family: "airFiber 60", fMin: 57.2, fMax: 66, fDef: 60.48, widths: [2160], maxMod: 9, ss: 1, gain: 30, tx: 10, beam: 2, kind: "ptp" },
  // airMAX AC – more models
  { id: "ac-pbiso", vendor: "Ubiquiti", name: "PowerBeam 5AC ISO Gen2", ...AC5, gain: 25, tx: 25, beam: 7, kind: "ptp" },
  { id: "ac-rd31", vendor: "Ubiquiti", name: "Rocket 5AC Prism + RocketDish 31 dBi", ...AC5, gain: 31, tx: 25, beam: 4, kind: "ptp" },
  { id: "ac-sec120", vendor: "Ubiquiti", name: "Rocket 5AC Prism + 120° sector 19 dBi", ...AC5, gain: 19, tx: 25, beam: 120, kind: "sector" },
  { id: "ac-horn30", vendor: "Ubiquiti", name: "Rocket 5AC Prism + 30° horn 19 dBi", ...AC5, gain: 19, tx: 25, beam: 30, kind: "sector" },
  { id: "ac-horn45", vendor: "Ubiquiti", name: "Rocket 5AC Prism + 45° horn 17 dBi", ...AC5, gain: 17, tx: 25, beam: 45, kind: "sector" },
  { id: "ac-ps", vendor: "Ubiquiti", name: "PrismStation 5AC + 45° horn", ...AC5, gain: 16, tx: 25, beam: 45, kind: "sector" },
  { id: "ac-liteap", vendor: "Ubiquiti", name: "LiteAP AC (90° sector)", ...AC5, gain: 16, tx: 25, beam: 90, kind: "sector" },
  { id: "ac-nb", vendor: "Ubiquiti", name: "NanoBeam 5AC", ...AC5, gain: 16, tx: 25, beam: 30, kind: "cpe" },
  // airMAX M – 5 GHz 802.11n (older)
  { id: "m-pb400", vendor: "Ubiquiti", name: "PowerBeam M5-400", ...M5, gain: 25, tx: 26, beam: 7, kind: "ptp" },
  { id: "m-pb300", vendor: "Ubiquiti", name: "PowerBeam M5-300", ...M5, gain: 22, tx: 26, beam: 10, kind: "cpe" },
  { id: "m-rd30", vendor: "Ubiquiti", name: "Rocket M5 + RocketDish 30 dBi", ...M5, gain: 30, tx: 27, beam: 5, kind: "ptp" },
  { id: "m-sec120", vendor: "Ubiquiti", name: "Rocket M5 + 120° sector 19 dBi", ...M5, gain: 19, tx: 27, beam: 120, kind: "sector" },
  { id: "m-ns", vendor: "Ubiquiti", name: "NanoStation M5", ...M5, gain: 16, tx: 27, beam: 43, kind: "cpe" },
  { id: "m-nsl", vendor: "Ubiquiti", name: "NanoStation Loco M5", ...M5, gain: 13, tx: 23, beam: 45, kind: "cpe" },
  { id: "m-lb", vendor: "Ubiquiti", name: "LiteBeam M5", ...M5, gain: 23, tx: 23, beam: 8, kind: "cpe" },
  // LTU – more
  { id: "ltu-sec90", vendor: "Ubiquiti", name: "LTU Rocket + 90° sector 19 dBi", ...LTU, gain: 19, tx: 25, beam: 90, kind: "sector" },
  { id: "ltu-rd34", vendor: "Ubiquiti", name: "LTU Rocket + 34 dBi dish", ...LTU, gain: 34, tx: 25, beam: 3, kind: "ptp" },
  { id: "ltu-inst", vendor: "Ubiquiti", name: "LTU Instant", ...LTU, gain: 13, tx: 25, beam: 30, kind: "cpe" },
  // airFiber – more
  { id: "af5xhd-34", vendor: "Ubiquiti", name: "airFiber 5XHD + 34 dBi dish", ...AF5, gain: 34, tx: 27, beam: 3, kind: "ptp" },
  { id: "af11fx", vendor: "Ubiquiti", name: "airFiber 11FX + 2 ft dish (licensed)", family: "airFiber 11", fMin: 10.7, fMax: 11.7, fDef: 11.2, widths: [10, 20, 30, 40, 50, 60, 80], maxMod: 11, ss: 2, gain: 35, tx: 23, beam: 3, kind: "ptp" },
  { id: "af24hd", vendor: "Ubiquiti", name: "airFiber 24 HD", family: "airFiber 24", fMin: 24.05, fMax: 24.25, fDef: 24.1, widths: [50, 100], maxMod: 9, ss: 2, gain: 33, tx: 20, beam: 3, kind: "ptp" },
  { id: "af60xg", vendor: "Ubiquiti", name: "airFiber 60 XG", family: "airFiber 60", fMin: 57.2, fMax: 71, fDef: 62.64, widths: [2160], maxMod: 9, ss: 1, gain: 44, tx: 10, beam: 0.6, kind: "ptp" },
  // 60 GHz Wave / GigaBeam
  { id: "wave-pro", vendor: "Ubiquiti", name: "Wave Pro", ...WAVE, gain: 40, tx: 10, beam: 1, kind: "ptp" },
  { id: "wave-lr", vendor: "Ubiquiti", name: "Wave Long-Range", ...WAVE, gain: 36, tx: 10, beam: 1.5, kind: "cpe" },
  { id: "wave-nano", vendor: "Ubiquiti", name: "Wave Nano", ...WAVE, gain: 28, tx: 10, beam: 3, kind: "cpe" },
  { id: "wave-ap", vendor: "Ubiquiti", name: "Wave AP (30° sector)", ...WAVE, gain: 22, tx: 10, beam: 30, kind: "sector" },
  { id: "gb-plus", vendor: "Ubiquiti", name: "GigaBeam Plus", ...GB, gain: 36, tx: 10, beam: 1.5, kind: "ptp" },
  { id: "gb-lr", vendor: "Ubiquiti", name: "GigaBeam Long-Range", ...GB, gain: 30, tx: 10, beam: 2, kind: "ptp" },
  { id: "gb", vendor: "Ubiquiti", name: "GigaBeam", ...GB, gain: 23, tx: 10, beam: 5, kind: "cpe" },
  // Mimosa
  { id: "mim-b5c-30", vendor: "Mimosa", name: "B5c + 30 dBi dish", ...MIM, gain: 30, tx: 27, beam: 5, kind: "ptp" },
  { id: "mim-b5", vendor: "Mimosa", name: "B5 (integrated 25 dBi)", ...MIM, gain: 25, tx: 27, beam: 7, kind: "ptp" },
  { id: "mim-b5lite", vendor: "Mimosa", name: "B5-Lite", ...MIM, gain: 23, tx: 25, beam: 9, kind: "ptp" },
  { id: "mim-a5c", vendor: "Mimosa", name: "A5c + 90° sector 18 dBi", ...MIM, gain: 18, tx: 27, beam: 90, kind: "sector" },
  { id: "mim-c5x", vendor: "Mimosa", name: "C5x + 25 dBi dish", ...MIM, gain: 25, tx: 25, beam: 7, kind: "cpe" },
  { id: "mim-c5c", vendor: "Mimosa", name: "C5c + 20 dBi panel", ...MIM, gain: 20, tx: 25, beam: 12, kind: "cpe" },
  // Cambium
  { id: "cam-f300-25", vendor: "Cambium", name: "ePMP Force 300-25", ...EPMP, gain: 25, tx: 27, beam: 6, kind: "ptp" },
  { id: "cam-f300-19", vendor: "Cambium", name: "ePMP Force 300-19", ...EPMP, gain: 19, tx: 27, beam: 10, kind: "cpe" },
  { id: "cam-f300-16", vendor: "Cambium", name: "ePMP Force 300-16", ...EPMP, gain: 16, tx: 27, beam: 30, kind: "cpe" },
  { id: "cam-e3k-90", vendor: "Cambium", name: "ePMP 3000 + 90° sector 17 dBi", ...EPMP, gain: 17, tx: 27, beam: 90, kind: "sector" },
  { id: "cam-ptp550", vendor: "Cambium", name: "PTP 550 + 30 dBi dish", family: "Cambium PTP 550", fMin: 4.9, fMax: 5.925, fDef: 5.8, widths: [5, 10, 20, 40, 80], maxMod: 9, ss: 2, gain: 30, tx: 27, beam: 5, kind: "ptp" },
  // MikroTik
  { id: "mt-lhgxl", vendor: "MikroTik", name: "LHG XL 5 ac", ...MT, gain: 27, tx: 25, beam: 7, kind: "ptp" },
  { id: "mt-lhg", vendor: "MikroTik", name: "LHG 5 ac", ...MT, gain: 24.5, tx: 25, beam: 10, kind: "cpe" },
  { id: "mt-nm-30", vendor: "MikroTik", name: "NetMetal ac² + 30 dBi dish", ...MT, gain: 30, tx: 28, beam: 5, kind: "ptp" },
  { id: "mt-mant19", vendor: "MikroTik", name: "mANTBox ax 15s (120° sector)", ...MT, gain: 15, tx: 25, beam: 120, kind: "sector" },
  { id: "mt-wwd", vendor: "MikroTik", name: "Wireless Wire Dish (60 GHz)", family: "MikroTik 60G", fMin: 58.32, fMax: 64.8, fDef: 60.48, widths: [2160], maxMod: 7, ss: 1, gain: 38, tx: 10, beam: 1.5, kind: "ptp" },
  { id: "mt-cube60", vendor: "MikroTik", name: "Cube 60Pro ac", family: "MikroTik 60G", fMin: 58.32, fMax: 64.8, fDef: 60.48, widths: [2160], maxMod: 7, ss: 1, gain: 30, tx: 10, beam: 3, kind: "cpe" },
  // Generic
  { id: "gen-5-sec90", vendor: "Generic", name: "5 GHz 802.11ac + 90° sector 17 dBi", family: "802.11ac", fMin: 4.9, fMax: 6.1, fDef: 5.8, widths: [10, 20, 40, 80], maxMod: 9, ss: 2, gain: 17, tx: 24, beam: 90, kind: "sector" },
  { id: "gen-5-omni", vendor: "Generic", name: "5 GHz 802.11ac + omni 12 dBi", family: "802.11ac", fMin: 4.9, fMax: 6.1, fDef: 5.8, widths: [10, 20, 40, 80], maxMod: 9, ss: 2, gain: 12, tx: 24, beam: 360, kind: "sector" },
  { id: "gen-5-30", vendor: "Generic", name: "5 GHz 802.11ac radio + 30 dBi dish", family: "802.11ac", fMin: 4.9, fMax: 6.1, fDef: 5.8, widths: [10, 20, 40, 80], maxMod: 9, ss: 2, gain: 30, tx: 24, beam: 5, kind: "ptp" },
  { id: "gen-24-24", vendor: "Generic", name: "2.4 GHz 802.11n radio + 24 dBi grid", family: "802.11n", fMin: 2.4, fMax: 2.4835, fDef: 2.44, widths: [20, 40], maxMod: 7, ss: 2, gain: 24, tx: 24, beam: 10, kind: "ptp" },
];

const KEY = "radioLib.custom";
export const customRadios = () => JSON.parse(localStorage.getItem(KEY) || "[]");
export const saveCustomRadios = list => localStorage.setItem(KEY, JSON.stringify(list));
// built-in models can be hidden from the lists (and restored); hidden ones still work in existing projects
const HIDDEN = "radioLib.hidden";
export const hiddenRadios = () => new Set(JSON.parse(localStorage.getItem(HIDDEN) || "[]"));
export const setRadioHidden = (id, hide) => { const h = hiddenRadios(); hide ? h.add(id) : h.delete(id); localStorage.setItem(HIDDEN, JSON.stringify([...h])); };
const everyRadio = () => [...BUILTIN_RADIOS, ...customRadios().map(r => ({ ...r, custom: true }))];
/** Models to offer (hidden built-ins left out unless includeHidden). */
export const allRadios = (includeHidden = false) => { const h = includeHidden ? new Set() : hiddenRadios(); return everyRadio().filter(r => !h.has(r.id)); };
export const radioById = id => everyRadio().find(r => r.id === id) || BUILTIN_RADIOS[0];
