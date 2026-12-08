# Installing LinkAlign

LinkAlign is free. Click the file for your device below. The links always download the newest version, from the official **[Releases page](https://github.com/aminchi/linkalign/releases/latest)**.

| Your device | Download this file |
|---|---|
| Windows 10 / 11 (64-bit) | **[LinkAlign-Windows-Setup.exe](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-Windows-Setup.exe)** (installer) – or [LinkAlign-Windows-Portable.exe](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-Windows-Portable.exe) (portable, no install) |
| Mac with Apple chip (M1, M2, M3, M4…) | **[LinkAlign-Mac-AppleChip.dmg](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-Mac-AppleChip.dmg)** |
| Mac with Intel chip | **[LinkAlign-Mac-Intel.dmg](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-Mac-Intel.dmg)** |
| Ubuntu, Debian, Linux Mint, Kali | **[LinkAlign-Linux.deb](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-Linux.deb)** |
| Any other Linux (64-bit) | **[LinkAlign-Linux.AppImage](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-Linux.AppImage)** |
| Android 8.0 or newer | **[LinkAlign-android.apk](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-android.apk)** |
| iPhone / iPad, iOS 16 or newer | **[LinkAlign-ios-unsigned.ipa](https://github.com/aminchi/linkalign/releases/latest/download/LinkAlign-ios-unsigned.ipa)** (needs extra steps – see below) |

These links always download the newest version. The Releases page also has the same files with the version number in their names.

> **Which apps do what?** The **phone apps** do everything, including live alignment with the compass, tilt sensor and voice guide. The **computer apps** do planning, terrain and Fresnel checks, radio scanning, the dish calculator and the AI assistant, but not live alignment (computers have no compass or tilt sensor). Scanning the network for radios works on computers and Android, not yet on iPhone.

> **Why the security warnings?** LinkAlign isn't yet signed with paid Apple, Microsoft or Google developer certificates, so each system warns the first time. The steps below show how to get past each warning safely. Only download LinkAlign from the link above.

Not sure which Mac you have? Click the Apple menu → **About This Mac**. "Chip: Apple M…" means Apple chip; "Processor: Intel…" means Intel.

---

## Windows

### Installer (recommended)
1. Download **`LinkAlign-Windows-Setup.exe`**.
2. Open your **Downloads** folder and double-click the file.
3. If a blue box says **"Windows protected your PC"**, click **More info**, then **Run anyway**.
4. Choose **Only for me** (no admin needed) or **Anyone who uses this computer**, then **Next**.
5. Keep the suggested folder (or choose another) and click **Install**.
6. Click **Finish**. LinkAlign opens.

From now on, open it from the **Start menu** (type *LinkAlign*) or the **desktop shortcut**.

### Portable (no install)
1. Download **`LinkAlign-Windows-Portable.exe`** and put it anywhere, e.g. on a USB stick.
2. Double-click it. If SmartScreen warns, click **More info → Run anyway**.

### Firewall prompt
The first time you scan for radios, Windows may ask whether LinkAlign may use the network. Tick **Private networks** and click **Allow access**, otherwise the scan finds nothing.

---

## macOS

1. Download the `.dmg` for your Mac (**arm64** = Apple chip, **x64** = Intel).
2. Double-click the downloaded `.dmg`. A window opens.
3. Drag the **LinkAlign** icon onto the **Applications** folder.
4. Open **Applications** and double-click **LinkAlign**.
5. macOS says it **can't verify the app** ("Apple could not verify…"). Click **Done** (not *Move to Bin*).
6. Open **System Settings → Privacy & Security**. Scroll down to the message about LinkAlign and click **Open Anyway**. Confirm with **Open Anyway** again and enter your Mac password.
   *(On macOS 14 and older you can instead right-click LinkAlign in Applications → **Open** → **Open**.)*
7. When asked, click **Allow** for **Local Network** (needed to find radios) and for **Location**.

You only do steps 5–6 once. Afterwards open LinkAlign from **Launchpad**, **Spotlight** (⌘ Space, type *LinkAlign*) or the Applications folder. You can eject the LinkAlign disk on the desktop.

If macOS still says the app is "damaged" or won't open, open **Terminal** and run:
```
xattr -dr com.apple.quarantine /Applications/LinkAlign.app
```

---

## Linux

### Ubuntu, Debian, Mint, Kali (.deb – recommended)
1. Download **`LinkAlign-Linux.deb`**.
2. Open a terminal in your Downloads folder and run:
   ```
   sudo apt install ./LinkAlign-Linux.deb
   ```
   (Or double-click the file and click **Install** in your software centre.)
3. Open **LinkAlign** from your applications menu (under **Network** or **Internet**), or type `linkalign` in a terminal.

### Any distribution (AppImage)
1. Download **`LinkAlign-Linux.AppImage`**.
2. Make it runnable: right-click → **Properties → Permissions → Allow executing as program**, or in a terminal:
   ```
   chmod +x LinkAlign-Linux.AppImage
   ```
3. Double-click it, or run `./LinkAlign-Linux.AppImage`.

If nothing happens or you see **"dlopen(): error loading libfuse.so.2"**, install FUSE 2:
- Ubuntu 24.04 and newer: `sudo apt install libfuse2t64`
- Ubuntu 22.04, Debian, Mint, Kali: `sudo apt install libfuse2`
- Fedora: `sudo dnf install fuse-libs`

Or run it without FUSE: `APPIMAGE_EXTRACT_AND_RUN=1 ./LinkAlign-Linux.AppImage`

### Using a USB GPS on Linux
Your user must be allowed to use serial ports. Run this once, then **log out and back in**:
```
sudo usermod -aG dialout $USER
```

---

## Android

1. On the phone, open **https://github.com/aminchi/linkalign/releases/latest** in Chrome.
2. Under **Assets**, tap **`LinkAlign-android.apk`** to download it.
3. When the download finishes, tap **Open** (or open it from **Files → Downloads**).
4. If Android says **"For your security, your phone is not allowed to install unknown apps from this source"**, tap **Settings**, turn on **Allow from this source**, then go back.
5. Tap **Install**.
6. If **Google Play Protect** warns about an unknown app, tap **More details → Install anyway**. (If it offers to scan the app, you can let it.)
7. Tap **Open**. Allow **Location** (*While using the app*, and turn on **Precise**) so GPS and alignment work.

LinkAlign is now on your home screen / app drawer.

> **Updating on Android:** from version 1.0.1 on, every LinkAlign APK is signed with the same permanent key, so a new version installs straight over the old one and keeps your projects. **Once only**, when moving from **1.0.0** (which used a temporary key), Android says **"App not installed"** or **"conflicts with an existing package"**. Then: open each project and use **⬇ Export** to save it as a file (uninstalling deletes saved projects), uninstall the old LinkAlign, install the new APK and **⬆ Import** your projects.

---

## iPhone / iPad

Apple only lets you install apps from the App Store or apps signed with an Apple ID. Until LinkAlign is on the App Store, you sign it yourself with your own (free) Apple ID. You need a **Windows PC or Mac** and a **USB cable** for your iPhone.

1. On the computer, download **`LinkAlign-ios-unsigned.ipa`** from the Releases page.
2. Install a sideloading tool such as **Sideloadly** (Windows or Mac) or **AltStore**, and follow its setup (on Windows it needs **iTunes** and **iCloud** from Apple's website, not the Microsoft Store versions).
3. Connect the iPhone with the cable, unlock it and tap **Trust This Computer** if asked.
4. In the tool, choose the `.ipa`, enter your **Apple ID**, and click **Start** / **Install**.
5. On the iPhone, turn on **Developer Mode**: **Settings → Privacy & Security → Developer Mode → On**, then restart the phone and tap **Turn On** when asked.
6. Trust your Apple ID: **Settings → General → VPN & Device Management**, tap your Apple ID under *Developer App*, then **Trust**.
7. Open **LinkAlign**. Allow **Location** (*While Using the App*, **Precise Location** on), and when you start aligning, allow **Motion & Orientation** access (for the compass and tilt sensor).

> With a **free Apple ID**, the app stops opening after **7 days**; reinstall it with the same tool (Sideloadly and AltStore can refresh it for you). A paid Apple Developer account ($99/year) makes it last a year. If you have a Mac with Xcode, you can also build it yourself: see *Building* in the README.

---

## Natural voice on a computer (optional)

On a computer, the voice guide uses the system's built-in voices, which can sound robotic (especially on Linux). You can install **Piper**, a free speech engine with human-sounding voices that works offline. LinkAlign finds it automatically. Phones don't need this: they already have natural voices (on Android pick a voice marked **HQ**).

**Linux:** open a terminal and run these lines (about 115 MB, no admin rights needed):
```
mkdir -p ~/.local/opt ~/.local/share/piper-voices
curl -L https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_x86_64.tar.gz | tar -xz -C ~/.local/opt
cd ~/.local/share/piper-voices
V=https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/lessac/medium/en_US-lessac-medium
curl -L -o en_US-lessac-medium.onnx "$V.onnx" -o en_US-lessac-medium.onnx.json "$V.onnx.json"
```

**Windows:**
1. Download **[piper_windows_amd64.zip](https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip)**.
2. Press **Win + R**, type `%LOCALAPPDATA%` and press Enter. Unzip the download there, so you get a folder called **piper** with `piper.exe` inside.
3. In that **piper** folder, create a folder called **voices**.
4. Download both files of a voice into **voices**, for example [en_US-lessac-medium.onnx](https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/lessac/medium/en_US-lessac-medium.onnx) and [en_US-lessac-medium.onnx.json](https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/lessac/medium/en_US-lessac-medium.onnx.json).

**Then:** restart LinkAlign, open **Align → ⚙ Voice settings** and press **▶ Test voice**. Natural voices are marked **★**, and *Automatic* uses one when it's there.

**More voices** (British, Australian, male, female, other languages) are listed at [huggingface.co/rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices). Each voice is a pair of files, `name.onnx` and `name.onnx.json`: put both in the voices folder.

---

## First steps after installing

1. **Plan tab:** press **➕ Add site** and tap the map, or right-click the map → **Add site here**. Add a second site, then press **🔗 Link sites** and tap both sites.
2. Tap a site to choose its radios (**➕ Add radio** opens the product list) and set the mounting height.
3. Tap the link line to see distance, signal, speed and the terrain profile.
4. **Map style:** the layers button (top right of the map) switches between Street and Satellite.
5. **Light / dark:** the button at the top right of the app.
6. **AI tab (optional):** paste an Anthropic API key from https://console.anthropic.com to use the assistant. The key stays on your device.
7. **On site (phone):** open the **Align** tab and follow the arrows and voice to aim the radio.

Saved projects stay on the device. Use **⬇ Export** to back them up or move them to another device.

---

## Updating

Download the new file with the same link as above and install it the same way. Your saved projects are kept (on Android, the one-time move from 1.0.0 is the exception: see the Android note above). On Windows, the installer replaces the old version; on Linux, `sudo apt install ./LinkAlign-Linux.deb` upgrades it.

## Uninstalling

| Device | How |
|---|---|
| Windows | **Settings → Apps → Installed apps → LinkAlign → Uninstall** (portable: just delete the `.exe`) |
| macOS | Drag **LinkAlign** from **Applications** to the **Bin** |
| Linux (.deb) | `sudo apt remove linkalign` |
| Linux (AppImage) | Delete the `.AppImage` file |
| Android / iPhone | Long-press the LinkAlign icon → **Uninstall** / **Remove App** |

## Something not working?

| Problem | Fix |
|---|---|
| **📍 My GPS** fails on a computer | Computers have no GPS. Tap the map where the site is, type the coordinates, plug in a USB GPS (**🛰 USB GPS**), or use the phone app. |
| Radio scan finds nothing | Be on the same network as the radios (or connect directly). On Windows, allow LinkAlign through the firewall; on macOS, allow **Local Network** (System Settings → Privacy & Security → Local Network). Radio scanning isn't available in the iPhone app yet. |
| Map is blank | The map needs internet access. Check your connection. |
| Compass or tilt not moving (phone) | Allow the motion / orientation permission when asked (iPhone: delete and reinstall the app if you refused it). Move away from metal (towers, cars) and wave the phone in a figure 8 to calibrate the compass. |
| No voice guidance | Turn up the media volume; on Android check a text-to-speech engine is installed (Settings → *Text-to-speech*). |
| AI asks for a key | Open the **AI** tab and paste your Anthropic API key in the key box. |

Still stuck? Open an issue at **https://github.com/aminchi/linkalign/issues** and say which device you use and what you see.
