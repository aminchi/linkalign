// Text-to-speech for the voice alignment guide.
// Android's WebView has no working speechSynthesis, so Android uses the native Speech plugin
// (android/.../SpeechPlugin.java → android.speech.tts.TextToSpeech). Desktop and iPhone use the Web Speech API.
// Desktop also offers natural Piper voices when Piper is installed (electron/piper.cjs); the automatic
// voice prefers them. Ids of Piper voices start with "piper:".
// The chosen voice, speed and pitch are kept on the device (localStorage "voice.*").
import { Capacitor, registerPlugin } from "@capacitor/core";

const NativeSpeech = registerPlugin("Speech");
const ANDROID = Capacitor.getPlatform() === "android";
const web = typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
const store = typeof localStorage !== "undefined" ? localStorage : { getItem: () => null, setItem() { }, removeItem() { } };

const piper = typeof window !== "undefined" ? window.linkalignPiper : null;
let speaking = false, piperList = null, audioCtx = null, playing = null, sayToken = 0;
async function piperVoices() {
  if (!piper) return [];
  if (!piperList) { try { piperList = await piper.voices(); } catch { piperList = []; } }
  return piperList;
}
function autoPiper(vs) {
  const lang = (navigator.language || "en").toLowerCase();
  return vs.find(v => v.lang.toLowerCase() === lang) || vs.find(v => /^en-us$/i.test(v.lang)) || vs.find(v => v.lang.toLowerCase().startsWith("en")) || null;
}
// which Piper voice to use now, or null for the system voices
async function piperChoice() {
  const id = voiceSettings.voice, vs = await piperVoices();
  if (id.startsWith("piper:")) return vs.find(v => "piper:" + v.id === id) || autoPiper(vs);
  return id ? null : autoPiper(vs);
}
async function piperSay(v, text, rate, token) {
  const r = await piper.speak({ id: v.id, text, rate });
  if (r.error || token !== sayToken) return !r.error;
  audioCtx ||= new AudioContext();
  if (audioCtx.state === "suspended") await audioCtx.resume().catch(() => { });
  const u8 = r.wav instanceof Uint8Array ? r.wav : new Uint8Array(r.wav);
  const buf = await audioCtx.decodeAudioData(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength));
  if (token !== sayToken) return true;
  const src = audioCtx.createBufferSource(); src.buffer = buf; src.connect(audioCtx.destination);
  playing = src;
  await new Promise(res => { src.onended = res; src.start(); setTimeout(res, buf.duration * 1000 + 1500); });
  if (playing === src) playing = null;
  return true;
}
const num = (k, d) => { const v = parseFloat(store.getItem(k)); return isFinite(v) ? v : d; };
export const voiceSettings = {
  get voice() { return store.getItem("voice.id") || ""; },        // "" = automatic (device language, else English)
  set voice(v) { v ? store.setItem("voice.id", v) : store.removeItem("voice.id"); },
  get rate() { return num("voice.rate", 1.05); },
  set rate(v) { store.setItem("voice.rate", v); },
  get pitch() { return num("voice.pitch", 1); },
  set pitch(v) { store.setItem("voice.pitch", v); },
};

function autoVoice(vs) {
  const lang = (navigator.language || "en").toLowerCase();
  return vs.find(v => v.lang.toLowerCase() === lang) || vs.find(v => v.lang.toLowerCase().startsWith("en")) || vs[0] || null;
}
function pickWebVoice() {
  const vs = web?.getVoices() || [], id = voiceSettings.voice;
  return (id && vs.find(v => v.voiceURI === id)) || autoVoice(vs);
}
async function webVoicesReady() {
  // voices can arrive a moment later (Linux speech-dispatcher): wait up to 3 s for them
  for (let i = 0; i < 15 && !web.getVoices().length; i++) await new Promise(r => { web.onvoiceschanged = r; setTimeout(r, 200); });
  return web.getVoices();
}

export const speech = {
  get available() { return ANDROID || !!web; },
  get busy() { return speaking; },
  /** Problem description if no voice is installed, else "". */
  async check() {
    if (ANDROID) { try { await NativeSpeech.init(); return ""; } catch (e) { return e.message || "text-to-speech unavailable"; } }
    if ((await piperVoices()).length) return "";
    if (!web) return "this device has no speech synthesis";
    return (await webVoicesReady()).length ? "" : "no speech voices are installed (on Linux install speech-dispatcher and espeak-ng)";
  },
  /** Installed voices: [{ id, name, lang, note }] – note marks online-only / not-downloaded voices. */
  async voices() {
    if (ANDROID) {
      const r = await NativeSpeech.getVoices();
      return (r.voices || []).map(v => ({ id: v.id, lang: v.lang, name: androidName(v), note: !v.installed ? "not downloaded" : v.network ? "needs internet" : "", quality: v.quality || 0 }));
    }
    const natural = (await piperVoices()).map(v => ({ id: "piper:" + v.id, name: v.name, lang: v.lang, note: "", natural: true }));
    if (!web) return natural;
    return [...natural, ...(await webVoicesReady()).map(v => ({ id: v.voiceURI, name: v.name.replace(/\s+espeak-ng$/i, ""), lang: v.lang || "", note: v.localService === false ? "needs internet" : "" }))];
  },
  /** Speak, replacing anything still being said. Resolves when finished. */
  async say(text, rate = voiceSettings.rate, pitch = voiceSettings.pitch) {
    speaking = true; const token = ++sayToken;
    try {
      if (ANDROID) { await NativeSpeech.speak({ text, rate, pitch, voice: voiceSettings.voice }); return; }
      this.stopAudio();
      const pv = piper && await piperChoice();
      if (pv && await piperSay(pv, text, rate, token).catch(() => false)) return; // else fall back to the system voice
      if (!web || token !== sayToken) return;
      web.cancel();
      const u = new SpeechSynthesisUtterance(text); u.rate = rate; u.pitch = pitch;
      try { const v = pickWebVoice(); if (v) { u.voice = v; u.lang = v.lang; } } catch { u.lang = "en-US"; }
      await new Promise(r => { u.onend = u.onerror = r; web.speak(u); setTimeout(r, 1500 + text.length * 120 / rate); }); // timeout: some engines never fire onend
    } catch { } finally { if (token === sayToken) speaking = false; }
  },
  /** Is this voice (or the automatic choice) a natural Piper voice? */
  async isNatural(id = voiceSettings.voice) { return id.startsWith("piper:") || (!id && !ANDROID && !!(await piperChoice())); },
  stopAudio() { if (playing) { try { playing.stop(); } catch { } playing = null; } },
  stop() { speaking = false; sayToken++; this.stopAudio(); if (ANDROID) NativeSpeech.stop().catch(() => { }); else web?.cancel(); },
};

// Android voice names look like "en-us-x-sfg-local": show "voice sfg" (+ "HQ" for high quality)
function androidName(v) {
  const m = /-x-([a-z0-9]+)/i.exec(v.id), tag = m ? m[1] : v.id;
  return `voice ${tag}${v.quality >= 400 ? " · HQ" : ""}`;
}
