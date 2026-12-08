// Natural (neural) voices for the voice guide on the desktop: Piper TTS (https://github.com/rhasspy/piper).
// Piper isn't bundled. If it's installed, its voices appear in the Align tab's Voice settings and the
// automatic voice prefers them. Looked for in:
//   engine: $LINKALIGN_PIPER, ~/.local/opt/piper/piper, /opt/piper/piper, %LOCALAPPDATA%\piper\piper.exe
//   voices: $LINKALIGN_PIPER_VOICES, ~/.local/share/piper-voices, ~/.local/share/piper/voices, <engine dir>/voices
//           (each voice = name.onnx + name.onnx.json, as downloaded from huggingface.co/rhasspy/piper-voices)
// Each sentence runs Piper once (≈0.3 s) and sends the WAV to the page, which plays it.
const { execFile, spawn } = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path");

const HOME = os.homedir(), WIN = process.platform === "win32";
const exe = WIN ? "piper.exe" : "piper";
const ENGINE_PATHS = () => [process.env.LINKALIGN_PIPER, path.join(HOME, ".local/opt/piper", exe), path.join("/opt/piper", exe),
  WIN && process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "piper", exe)].filter(Boolean);

let engine; // undefined = not looked yet, null = none
function findEngine() {
  if (engine !== undefined) return Promise.resolve(engine);
  const cands = ENGINE_PATHS().filter(p => { try { return fs.statSync(p).isFile(); } catch { return false; } });
  // must really be Piper TTS (Debian's "piper" package is an unrelated mouse-settings app)
  const probe = i => i >= cands.length ? Promise.resolve(null) : new Promise(res =>
    execFile(cands[i], ["--help"], { timeout: 5000 }, (_e, out, err) => res(/--model|--length_scale/.test(String(out) + String(err)) ? cands[i] : null)))
    .then(ok => ok || probe(i + 1));
  return probe(0).then(p => (engine = p));
}

function voiceDirs() {
  return [process.env.LINKALIGN_PIPER_VOICES, path.join(HOME, ".local/share/piper-voices"), path.join(HOME, ".local/share/piper/voices"),
    engine && path.join(path.dirname(engine), "voices")].filter(Boolean);
}
function listVoices() {
  const out = [], seen = new Set();
  for (const dir of voiceDirs()) {
    let files = []; try { files = fs.readdirSync(dir); } catch { continue; }
    for (const f of files.filter(f => f.endsWith(".onnx"))) {
      const model = path.join(dir, f), id = f.replace(/\.onnx$/, "");
      if (seen.has(id)) continue;
      let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(model + ".json", "utf8")); } catch { continue; } // config is required
      seen.add(id);
      const [, , , speaker = id, quality = ""] = /^([a-z]{2,3})_([A-Z]{2})-(.+?)-(x_low|low|medium|high)$/.exec(id) || [];
      out.push({ id, model, lang: (cfg.language?.code || "").replace("_", "-"), sampleRate: cfg.audio?.sample_rate || 22050,
        name: speaker.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase()) + (quality ? ` (${quality.replace("_", " ")})` : "") });
    }
  }
  return out;
}

// Piper's own libraries (onnxruntime, espeak-ng) sit next to it: load those, not the AppImage's
function pathEnv() {
  const dir = path.dirname(engine), env = { ...process.env };
  if (process.platform === "linux") env.LD_LIBRARY_PATH = [dir, process.env.LD_LIBRARY_PATH].filter(Boolean).join(":");
  if (process.platform === "darwin") env.DYLD_LIBRARY_PATH = [dir, process.env.DYLD_LIBRARY_PATH].filter(Boolean).join(":");
  return env;
}
function speak({ id, text, rate = 1 }) {
  return new Promise(resolve => {
    const v = listVoices().find(x => x.id === id);
    if (!engine || !v) return resolve({ error: "voice not found" });
    const scale = Math.min(2, Math.max(0.4, 1 / (+rate || 1)));
    const p = spawn(engine, ["-m", v.model, "--output_file", "-", "--length_scale", scale.toFixed(3), "-q"], { cwd: path.dirname(engine), stdio: ["pipe", "pipe", "pipe"], env: pathEnv() });
    const chunks = []; let err = "";
    const t = setTimeout(() => p.kill(), 20000);
    p.stdout.on("data", c => chunks.push(c)); p.stderr.on("data", c => { err += c; });
    p.on("error", e => { clearTimeout(t); resolve({ error: e.message }); });
    p.on("close", code => { clearTimeout(t); const wav = Buffer.concat(chunks); resolve(wav.length > 44 ? { wav } : { error: err.trim().split("\n").pop() || `piper exited with ${code}` }); });
    p.stdin.end(String(text).slice(0, 2000).replace(/\s+/g, " ") + "\n");
  });
}

function register(ipcMain) {
  ipcMain.handle("piper:voices", async () => (await findEngine()) ? listVoices().map(({ model, ...v }) => v) : []);
  ipcMain.handle("piper:speak", async (_e, req) => { await findEngine(); return speak(req || {}); });
}

module.exports = { register, findEngine, listVoices, speak };
