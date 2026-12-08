# LinkAlign – PtP radio link planning & alignment

Free app for planning point-to-point radio links (Ubiquiti airMAX, LTU, airFiber and others) and aiming the antennas on site: terrain and Fresnel checks, a live compass and tilt guide with a voice and a colour signal meter, and a direct connection to the radios.

## ⬇ Download

These links always download the **newest version** ([all releases and what's new](https://github.com/aminchi/linkalign/releases/latest)).

| Your device | Download |
|---|---|
| 📱 **Android** 8.0 or newer | **[LinkAlign-android.apk](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-android.apk)** |
| 🪟 **Windows** 10 / 11 | **[Installer](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-Windows-Setup.exe)** (recommended) · [Portable, no install](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-Windows-Portable.exe) |
| 🍎 **Mac** with Apple chip (M1–M4) | **[LinkAlign-Mac-AppleChip.dmg](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-Mac-AppleChip.dmg)** |
| 🍎 **Mac** with Intel chip | **[LinkAlign-Mac-Intel.dmg](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-Mac-Intel.dmg)** |
| 🐧 **Linux:** Ubuntu, Debian, Mint, Kali | **[LinkAlign-Linux.deb](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-Linux.deb)** |
| 🐧 **Linux:** any other | **[LinkAlign-Linux.AppImage](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-Linux.AppImage)** |
| 📲 **iPhone / iPad** iOS 16+ | [LinkAlign-ios-unsigned.ipa](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-ios-unsigned.ipa) (installed with a computer, see the guide) |

The **phone apps** do everything, including live alignment with the compass, tilt sensor and voice guide. The **computer apps** do planning, terrain checks, radio scanning and connecting, and the AI assistant, but not live alignment.

## 🛠 Install, step by step

The first time, each system shows a security warning, because LinkAlign isn't signed with paid store certificates yet. That's expected: the steps below get past it. **Full guide, with updating, uninstalling and troubleshooting: [INSTALL.md](INSTALL.md).**

<details open><summary><b>📱 Android</b></summary>

1. On the phone, open this page in **Chrome** and tap **[LinkAlign-android.apk](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-android.apk)**.
2. When it has downloaded, tap **Open** (or find it in **Files → Downloads**).
3. If Android says it isn't allowed to install apps from this source, tap **Settings**, turn on **Allow from this source**, and go back.
4. Tap **Install** (or **Update**: your projects are kept). If **Play Protect** warns, tap **More details → Install anyway**.
5. Tap **Open** and allow **Location** (*While using the app*, **Precise** on).
</details>

<details><summary><b>🪟 Windows</b></summary>

1. Download the **[installer](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-Windows-Setup.exe)** and double-click it.
2. If **"Windows protected your PC"** appears, click **More info → Run anyway**.
3. Choose **Only for me** → **Next** → **Install** → **Finish**. LinkAlign is now in the **Start menu**.
4. The first time you scan for radios, tick **Private networks** → **Allow access** in the firewall prompt.
</details>

<details><summary><b>🍎 Mac</b></summary>

1. Download the [Apple chip](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-Mac-AppleChip.dmg) or [Intel](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-Mac-Intel.dmg) version (Apple menu → **About This Mac** tells you which).
2. Open the `.dmg` and drag **LinkAlign** onto **Applications**.
3. Open it. When macOS says it can't verify the app, click **Done**.
4. **System Settings → Privacy & Security** → scroll down → **Open Anyway** → enter your password.
5. Allow **Local Network** and **Location** when asked.
</details>

<details><summary><b>🐧 Linux</b></summary>

1. Download **[LinkAlign-Linux.deb](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-Linux.deb)**.
2. In a terminal in your Downloads folder, run: `sudo apt install ./LinkAlign-Linux.deb`
3. Open **LinkAlign** from the applications menu.

Other distributions: download the [AppImage](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-Linux.AppImage), run `chmod +x LinkAlign-Linux.AppImage`, then double-click it.
</details>

<details><summary><b>📲 iPhone / iPad</b></summary>

Not on the App Store yet. Install it with a free Apple ID, a computer and a USB cable:
1. On the computer, download the **[.ipa](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-ios-unsigned.ipa)** and install **Sideloadly**.
2. Connect the iPhone, tap **Trust This Computer**, choose the `.ipa` in Sideloadly, enter your Apple ID and click **Start**.
3. On the iPhone: **Settings → Privacy & Security → Developer Mode → On** (restart), then **Settings → General → VPN & Device Management** → your Apple ID → **Trust**.

With a free Apple ID the app must be reinstalled every 7 days. Details in [INSTALL.md](INSTALL.md#iphone--ipad).
</details>

**First steps:** in the **Plan** tab press **➕ Add site** and tap the map, add a second site, then **🔗 Link sites**. Tap the link to see distance, signal and the terrain profile. On site, open **Align** on your phone and follow the arrows and the voice.

**Natural-sounding voice on a computer (optional):** [install Piper](INSTALL.md#natural-voice-on-a-computer-optional).

Problems? [Open an issue](https://github.com/aminchi/linkalign/issues) and say which device you use.

---

# For developers

One codebase (`src/`), five apps:

| Platform | Technology | Output |
|---|---|---|
| Linux | Electron | `release/LinkAlign-1.0.3.AppImage`, `release/linkalign_1.0.3_amd64.deb` |
| Windows | Electron | `release/LinkAlign-1.0.3-win.zip` (portable); installer `.exe` from CI |
| macOS | Electron | `LinkAlign-1.0.3-arm64.dmg` / `-x64.dmg` (from CI, needs a Mac) |
| Android | Capacitor | `LinkAlign-android.apk` |
| iPhone | Capacitor | Xcode project in `ios/` (needs a Mac or the CI Mac runner) |

The live alignment features (compass, tilt, voice and tone guide) need phone sensors, so they only work on **Android and iPhone**. The desktop apps cover planning, terrain and Fresnel analysis, the dish calculator and the AI assistant.

## Features
- **Map workspace (like UISP Design Center):** the Plan tab is a full-screen map with a floating toolbar (➕ Add site, 🔗 Link sites, 📍 My GPS, 🔍 Fit) and a side panel (below the map on phones). The panel shows the project, all sites and all links; tap a site or link on the map or in the list to edit just that one, and ← to go back. Right-click (long-press) the map to add a site there.
- **Radio picker:** *➕ Add radio* and the radio-model button open a searchable product catalog with filters for Backhaul/PtP, Sector/AP, Client/CPE, 24–60 GHz and vendor. The built-in catalog has about 70 models: Ubiquiti airMAX AC and M, LTU, airFiber (5XHD, 11FX, 24, 60, 60 XG), Wave and GigaBeam, plus Mimosa, Cambium ePMP/PTP, MikroTik and generic sectors/omnis. In the Radios tab, 🗑 hides a built-in model you don't use (↺ Restore brings it back) or deletes one of your own.
- **Plan (network designer):** add sites by tapping the map or at your GPS position, drag them to move, delete them. Each site holds one or more radios (model, label, height, Tx power, cable loss), which you can add or remove. Link any two radios on different sites: pick them in the Links card, or press **🔗 Link sites** and tap two sites on the map (the best-matching radios are chosen: same family, not yet linked, dishes first). Remove a link with 🗑 in the list, **🗑 Remove link** in its details, or by tapping its line on the map. Each link gets its own terrain profile, both-direction RSSI, fade margin, capacity, Fresnel clearance, height advice and alignment angles. Warnings flag a radio family mismatch, an out-of-band frequency or an unsupported channel width. Map lines are green, amber or red by link quality, dashed until terrain is loaded. Projects can be saved on the device or exported and imported as JSON.
- **Radio settings → plan:** while connected to a radio (Network tab), the **Plan link** section finds that radio and its link in the plan (by IP, MAC or name) and compares plan with reality: the models at both ends, frequency, channel width, Tx power at both ends, and measured vs predicted signal (more than 5–10 dB weaker usually means mis-aim or an obstruction). **⬇ Use radio settings in plan** copies the real values in and remembers the radio's IP. Do this once per link after importing a Design Center design, which has no models or channels. A Rocket can't report its antenna, so pick the dish or sector yourself.
- **UISP Design Center import** reads Design Center's own export layout: devices and their links from the folder structure, mounting heights, ground elevations and Design Center's SRTM terrain profiles (no terrain download needed). Its export has no radio models or frequencies, so APs, their clients and backhauls get stand-in models until you set them or copy them from the radios.
- **USB GPS (desktop):** a laptop has no GPS of its own, so plug in any USB GPS receiver that sends NMEA (u-blox, GlobalSat BU-353, VK-162 and most others) and press **🛰 USB GPS** on the map. Choose its port from the list (the speed is detected automatically: 4800, 9600, 38400 or 115200 baud); the panel shows position, accuracy, satellites, HDOP and altitude, and a blue dot marks you on the map. While connected, 📍 My GPS, the site GPS buttons, 30-second averaging and Radio location all use it. On Linux your user must be in the `dialout` group (`sudo usermod -aG dialout $USER`, then log out and in); if the gpsd service is running it holds the port, so press **Use gpsd** instead. Phones use their built-in GPS.
- **Map styles (like Google Maps):** the layer button at the top right of the map switches between 🗺 Street (Esri street map with street and place names), 🛰 Satellite (aerial photos with street and place names on top), 🛰 Satellite without labels, 🗺 OpenStreetMap (most detailed) and ⛰ Topo (contour lines, handy for spotting ridges on a path). The choice is remembered. Esri maps are free to use with attribution; check Esri's terms before selling the app.
- **Radios (library):** built-in Ubiquiti airMAX AC, LTU and airFiber models plus generic radios, searchable and filterable by family. Duplicate any model to adjust it, or add, edit and delete your own. A model that's in use can't be deleted. **Built-in specs are approximate, so check them against the datasheet.**
- **UISP Design Center:** import a design exported from [design.uisp.com](https://design.uisp.com/) as KMZ/KML (Plan tab → *Import design*). Points become sites, and lines between them become links. Device names such as "PowerBeam 5AC Gen2" are matched to the radio library. Heights, frequencies and channel widths are read from the descriptions when present. The import is saved as a project automatically. *Export KMZ* writes the plan back out (sites, links coloured by quality, link budget summary) for Design Center or Google Earth. Design Center has no public API, so the exchange goes through files. Use the JSON export for a lossless LinkAlign backup.
- **Full-screen map (Plan tab):** the ⛶ button under the zoom buttons makes the map fill the screen, keeping the Add site / Link sites / GPS tools; ⤡, Esc or switching tab goes back.
- **⭐ My radios (Network tab):** save radios by IP address (optionally with `:port`) with a name and username, then connect with one tap. Add, edit and remove them; save one straight from the scan results (**⭐ Save**) or while connected (**⭐ Save to My radios**). The password is asked each time unless you tick *Remember the password on this device* (stored unencrypted in the app's storage). The list shows each radio's model and when you last connected. Only local network addresses are accepted.
- **Network (scan & connect):** finds Ubiquiti radios on the local network with Ubiquiti's discovery protocol (UDP 10001), and lists hostname, model, IP, MAC, SSID, mode and firmware. Radios on another subnet can be probed by IP. **Connect** works with **airMAX** (airOS 8 via `/api/auth`, airOS 6 via `/login.cgi`, polling `status.cgi`), **classic airFiber** (AF-5X, AF-24, AF-24HD, AF-11FX: airOS login, `status.cgi` with its `airfiber` block) and **LTU, airFiber 5XHD and Wave** (REST API: `POST /api/v1.0/user/login` → `X-Auth-Token`, then `/api/v1.0/statistics` and `/api/v1.0/device`), and polls every second. It shows signal, chain RSSI, remote signal, noise, SNR, frequency/width, distance, rates and link quality/capacity, plus, where the radio reports them, EIRP and antenna gain, separate Tx/Rx frequencies (FDD airFiber), link capacity, the radio's own ideal signal and (Wave) its built-in tilt/roll sensor, with a live chart, and compares them with the plan's expected RSSI. **Feed RSSI to Align tab** fills the peaking log's chain values live. **➕ Plan** adds a found radio to a site with its model matched. Works in the **desktop and Android** apps. Browsers and iPhone can't send UDP broadcasts or accept the radios' self-signed certificates. airFiber 60/60 LR, GigaBeam and other UISP-firmware devices are found by the scan; the LTU-style REST API is tried first, so they may work too, but they haven't been tested. If one doesn't connect, use **Open web UI**. The LTU/Wave field names follow a real airFiber 5XHD capture ([ubnt-exporter](https://github.com/savitarMK/ubnt-exporter)) and the [waveControl](https://github.com/yellowman/wavecontrol) API notes; classic airFiber follows waveControl's status.cgi examples. Classic airFiber reports EIRP, so the Tx power shown is EIRP − antenna gain.
- **Accurate site coordinates from the radios (Network tab → connect → Radio location):** lists every position found for the connected radio and the far end. Sources: the radio's own GPS (with satellites, HDOP and a ±m estimate), the location saved in the radio (*System → Location*), the far-end radio (logged into over the link with the same login), and your phone's GPS averaged for 30 s while standing at the radio. *Set site* moves the site on the map, re-reads ground height and terrain, and the site card records where the position came from. The app also compares the link distance the radio measures with the distance between the two sites in the plan, and warns when they disagree (the radio's figure is only good to about ±100 m).
- **⚙ Voice settings (Align tab):** choose the language and voice the guide speaks with, and its speed and pitch; each change plays a sample, and **↺ Default voice** goes back to automatic. Settings are kept on the device. Voices come from the device (Android: Settings → Text-to-speech; Linux: espeak-ng through speech-dispatcher, which the desktop app now enables).
- **★ Natural voices (desktop, optional):** the system voices on Linux (espeak-ng) sound robotic. Install [Piper](https://github.com/rhasspy/piper) and the guide speaks with a natural, human-sounding voice, offline. Voice settings marks these voices **★ … – natural voice**, and *Automatic* uses one when it's there. On Linux:
  ```sh
  mkdir -p ~/.local/opt ~/.local/share/piper-voices
  curl -L https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_x86_64.tar.gz | tar -xz -C ~/.local/opt
  cd ~/.local/share/piper-voices
  V=https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/lessac/medium/en_US-lessac-medium
  curl -LO "$V.onnx" -LO "$V.onnx.json"
  ```
  More voices (other accents, male/female) are listed at [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices); put each `.onnx` + `.onnx.json` pair in `~/.local/share/piper-voices`. Windows: unzip `piper_windows_amd64.zip` to `%LOCALAPPDATA%\piper` and put voices in `%LOCALAPPDATA%\piper\voices`. Restart LinkAlign after adding voices. Phones already have natural voices (Android: Settings → Text-to-speech).
- **Voice guide (Align tab):** press *🗣 Voice guide* and the phone speaks one instruction at a time, so you can keep your eyes on the radio. It says which way to pan first ("Right 12 degrees"), then tilt ("Pan is good. Tilt down 1.5 degrees"). On target it says "On target. Lock the bolts". If a radio is connected in the Network tab, it then reads out the live signal ("Signal minus 58"). It speaks again when the error changes or every few seconds, and warns if the radio is knocked off target. Android uses the system text-to-speech engine, desktop and iPhone the built-in speech voices. On Linux, install `speech-dispatcher` and `espeak-ng` if there are no voices. The tone guide is still there and quietens while the voice speaks.
- **Light and dark mode:** the header button switches between 🖥 Auto (follows the phone or computer setting), ☀️ Light and 🌙 Dark. The choice is remembered. Light mode is easier to read in direct sunlight on a roof or tower.
- **Signal strength meter (Align tab):** a red → orange → yellow → green bar with the current signal in big coloured numbers. The colour shows how close you are to what this link should get: the radio's own "ideal signal" (LTU, airFiber 5XHD, Wave), else the plan's expected signal for the end you're aligning (within 3 dB = green "Aligned", 3–6 dB = light green, 6–10 dB = yellow "Keep peaking", 10–15 dB = orange, more = red "side lobe or blocked"); without a plan it uses fixed dBm levels. It also shows the target (▼), the best signal so far (dashed line, with "go back" when you've moved 3 dB past it), whether the signal is rising or falling, chain imbalance and the far end's signal. It reads the connected radio live (Network tab), or the RSSI typed into the peaking log.
- **🆘 Help me align (Align and Network tabs):** asks the AI to diagnose the alignment from the live radio readings, signal history, phone sensors and plan, and say which end to move, which way and how far. Needs an Anthropic API key.
- **Align, Dish/Feed, AI:** as before. Pick which link end you're standing at, or use "Align at …" from the link details.

## Project layout
```
src/            the app (index.html, main.js, catalog.js = radio library, uisp.js = Design Center KMZ import/export,
                radionet.js = radio discovery + airOS / airFiber / LTU / Wave clients, style.css)
electron/       desktop shell (main.cjs, preload.cjs, net.cjs = UDP discovery + HTTPS to radios)
android/.../RadioNetPlugin.java   the same network access on Android
android/ ios/   native projects generated by Capacitor
build/ assets/  icons and splash screens
.github/workflows/build.yml   builds all 4 platforms in the cloud
```

## Toolchain on this machine
Node.js and JDK 21 are installed in user space:
```
export PATH=~/.local/opt/node/bin:$PATH
export JAVA_HOME=~/.local/opt/jdk21
export ANDROID_HOME=~/Android/Sdk
```

## Building locally
```
npm install
npm run dev          # browser preview at http://localhost:5173
npm run desktop      # run the desktop app
npm run dist:linux   # AppImage + .deb  -> release/
npx electron-builder --win zip   # Windows portable zip (the .exe installer needs Windows or Wine)
npm run dist:mac     # macOS .dmg + .zip (Apple Silicon + Intel) – only on a Mac
npm run android:apk  # Android debug APK -> android/app/build/outputs/apk/debug/
npm run ios:sync     # then open ios/App/App.xcodeproj in Xcode on a Mac
```
After changing anything in `src/`, run `npx cap sync` so Android and iOS pick it up.

## Building everything in the cloud (recommended for Windows + iPhone)
1. Push this folder to a GitHub repository.
2. **Actions → Build all platforms** runs automatically. Download the five builds from the run's *Artifacts*.
3. Push a tag such as `v1.0.0` to also publish them as a GitHub Release.

## Installing
See **[INSTALL.md](INSTALL.md)** for step-by-step instructions for every platform.

## Android signing key (maintainers)
Release APKs are signed with one permanent key, so phones accept each new version as an update. The key lives **outside the repository** in `~/.config/linkalign-signing/` (`linkalign-release.jks` plus `README-PASSWORD.txt`), and CI gets it from the repository secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. Tag builds refuse to run without it.
- **Back up that folder** (password manager, encrypted USB stick). If the key is lost, installed apps can never be updated again.
- Never commit it (`*.jks` and `*.keystore` are git-ignored).
- Local signed build: `ANDROID_KEYSTORE_FILE=~/.config/linkalign-signing/linkalign-release.jks ANDROID_KEYSTORE_PASSWORD=… ANDROID_KEY_ALIAS=linkalign ANDROID_KEY_PASSWORD=… ./gradlew assembleRelease` in `android/`.
- For Google Play, enrol in Play App Signing and upload with this key as the *upload key*.

## Notes
- **AI assistant:** needs an Anthropic API key (console.anthropic.com), stored only on the device.
- **Terrain:** comes from the Open-Meteo elevation API (~90 m DEM), which excludes buildings and trees, so enter those as clutter height. Site coordinates are sent to that API.
- **Compass:** can be off by 5–20° near steel. Use it for coarse aim, then peak on RSSI.
- **Estimates:** capacity figures and radio presets are approximate. Check datasheets and local EIRP limits.
- **Radio access security:** the native network layer skips certificate checks (radios use self-signed certificates). So it only talks to private (10/8, 172.16/12, 192.168/16), CGNAT (100.64/10) and link-local addresses. Radio passwords are kept in memory only.
- **Desktop GPS:** usually unavailable on desktop. Enter coordinates or click the map.
