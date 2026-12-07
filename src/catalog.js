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
const LTU = { family: "LTU", fMin: 5.15, fMax: 5.95, fDef: 5.8, widths: [10, 20, 40, 80], maxMod: 11, ss: 2 };
const AF5 = { family: "airFiber 5", fMin: 4.8, fMax: 6.2, fDef: 5.8, widths: [10, 20, 40, 50, 80, 100], maxMod: 11, ss: 2 };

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
  { id: "af24", vendor: "Ubiquiti", name: "airFiber 24", family: "airFiber 24", fMin: 24.05, fMax: 24.25, fDef: 24.1, widths: [50, 100], maxMod: 7, ss: 2, gain: 33, tx: 20, beam: 3, kind: "ptp" },
  { id: "af60lr", vendor: "Ubiquiti", name: "airFiber 60 LR", family: "airFiber 60", fMin: 57.2, fMax: 66, fDef: 60.48, widths: [2160], maxMod: 9, ss: 1, gain: 38, tx: 10, beam: 1, kind: "ptp" },
  { id: "af60", vendor: "Ubiquiti", name: "airFiber 60", family: "airFiber 60", fMin: 57.2, fMax: 66, fDef: 60.48, widths: [2160], maxMod: 9, ss: 1, gain: 30, tx: 10, beam: 2, kind: "ptp" },
  // Generic
  { id: "gen-5-30", vendor: "Generic", name: "5 GHz 802.11ac radio + 30 dBi dish", family: "802.11ac", fMin: 4.9, fMax: 6.1, fDef: 5.8, widths: [10, 20, 40, 80], maxMod: 9, ss: 2, gain: 30, tx: 24, beam: 5, kind: "ptp" },
  { id: "gen-24-24", vendor: "Generic", name: "2.4 GHz 802.11n radio + 24 dBi grid", family: "802.11n", fMin: 2.4, fMax: 2.4835, fDef: 2.44, widths: [20, 40], maxMod: 7, ss: 2, gain: 24, tx: 24, beam: 10, kind: "ptp" },
];

const KEY = "radioLib.custom";
export const customRadios = () => JSON.parse(localStorage.getItem(KEY) || "[]");
export const saveCustomRadios = list => localStorage.setItem(KEY, JSON.stringify(list));
export const allRadios = () => [...BUILTIN_RADIOS, ...customRadios().map(r => ({ ...r, custom: true }))];
export const radioById = id => allRadios().find(r => r.id === id) || BUILTIN_RADIOS[0];
