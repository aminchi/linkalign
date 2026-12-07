// Text-to-speech for the voice alignment guide.
// Android's WebView has no working speechSynthesis, so Android uses the native Speech plugin
// (android/.../SpeechPlugin.java → android.speech.tts.TextToSpeech). Desktop and iPhone use the Web Speech API.
import { Capacitor, registerPlugin } from "@capacitor/core";

const NativeSpeech = registerPlugin("Speech");
const ANDROID = Capacitor.getPlatform() === "android";
const web = typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;

let speaking = false;

function pickVoice() {
  const vs = web?.getVoices() || [];
  const lang = (navigator.language || "en").toLowerCase();
  return vs.find(v => v.lang.toLowerCase() === lang) || vs.find(v => v.lang.toLowerCase().startsWith("en")) || vs[0] || null;
}

export const speech = {
  get available() { return ANDROID || !!web; },
  get busy() { return speaking; },
  /** Problem description if no voice is installed, else "". (Web only; Android reports on first use.) */
  async check() {
    if (ANDROID) { try { await NativeSpeech.init(); return ""; } catch (e) { return e.message || "text-to-speech unavailable"; } }
    if (!web) return "this device has no speech synthesis";
    if (!web.getVoices().length) await new Promise(r => { web.onvoiceschanged = r; setTimeout(r, 1500); });
    return web.getVoices().length ? "" : "no speech voices are installed (on Linux install speech-dispatcher and espeak-ng)";
  },
  /** Speak, replacing anything still being said. Resolves when finished. */
  async say(text, rate = 1.05) {
    speaking = true;
    try {
      if (ANDROID) { await NativeSpeech.speak({ text, rate }); return; }
      if (!web) return;
      web.cancel();
      const u = new SpeechSynthesisUtterance(text); u.rate = rate;
      try { const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; } } catch { u.lang = "en-US"; }
      await new Promise(r => { u.onend = u.onerror = r; web.speak(u); setTimeout(r, 1500 + text.length * 120); }); // timeout: some engines never fire onend
    } catch { } finally { speaking = false; }
  },
  stop() { speaking = false; if (ANDROID) NativeSpeech.stop().catch(() => { }); else web?.cancel(); },
};
