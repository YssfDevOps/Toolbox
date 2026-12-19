<div align="center">

<img src="docs/logo.svg" alt="" width="96">

# Toolbox

**Convert files, download videos, edit PDFs, send things to your phone and use 800+ small tools.
Nothing is uploaded anywhere.**

[**Download for Windows**](https://github.com/YssfDevOps/Toolbox/releases/latest) ·
[What's inside](#whats-inside) ·
[Privacy](#your-files-stay-on-your-pc) ·
[Build it yourself](#for-developers)

<br>

<img src="docs/screenshots/convert.png" alt="Toolbox converting a MOV video: the file is in the tray, the formats are grouped by Video and Audio, and the save location is shown above the Convert button" width="900">

</div>

---

Most of us visit a different website every time we need to turn a video into an MP3, merge two
PDFs or shrink a photo. Each of those sites gets a copy of your file.

Toolbox puts all of those jobs in one desktop app, and **does every one of them on your own
computer**. There's no account, no upload, no ads and no telemetry. It's free and open source.

## What's inside

<table>
<tr>
<td width="50%" valign="top">

### Convert
Video, audio, images and documents. MOV → MP4, MP4 → MP3, HEIC → JPG, PNG → WebP,
Word → PDF, Markdown → Word, Excel → CSV and many more. Drop in several files, pick a format,
done. The original is never touched.

</td>
<td width="50%" valign="top">

### Download
Paste a link and save the video (up to 4K) or just the audio as MP3. Works with YouTube and
hundreds of other sites. For personal use only.

</td>
</tr>
<tr>
<td valign="top">

### PDF
Merge, split, extract or remove pages, reorder them by dragging, rotate, compress, repair,
OCR scanned documents (Spanish and English), add a watermark or page numbers, redact text for
real, password-protect or unlock, sign, and convert to and from Word, PowerPoint, Excel, images
and HTML. You can also compare two versions of a document to see what changed.

</td>
<td valign="top">

### Send to your phone
Move photos, videos and documents between the PC and your iPhone or Android phone over your
home Wi-Fi with the free [LocalSend](https://localsend.org) app. Nothing goes through the
internet, and you always approve incoming files first.

</td>
</tr>
<tr>
<td colspan="2" valign="top">

### Utilities
About 845 small tools in their own sandboxed window: image editors, QR codes, CSV/JSON/Excel
helpers, calculators, invoices, colour pickers, hash and password generators, and more. They
come from [OpenJellyKit](https://github.com/OpenJellyKit/openjellykit) and work offline.

</td>
</tr>
</table>

<p align="center">
  <img src="docs/screenshots/pdf.png" alt="The PDF section: tools grouped into Organise, Optimise, Edit, Security, Convert and Compare, with a search box" width="49%">
  <img src="docs/screenshots/pdf-merge.png" alt="Merging two PDFs: both files in order, a suggested name 'Contrato + Anexo I', and where the result will be saved" width="49%">
</p>
<p align="center">
  <img src="docs/screenshots/pdf-compare.png" alt="Comparing two versions of a contract in dark mode: the rent changed from 850 to 900 and a clause about pets changed" width="98%">
</p>
<p align="center">
  <img src="docs/screenshots/download-dark.png" alt="Download in dark mode: a video found from a link, Video or Audio only, and quality from 360p to 4K" width="49%">
  <img src="docs/screenshots/send.png" alt="Send to phone: nearby devices, a drop area for files, and the Send button" width="49%">
</p>

## Designed to be easy

- **Files add up.** Choosing or dropping more files adds them to the list instead of replacing
  it. Reorder them by dragging, or remove just one.
- **You always know where results go.** Each tool shows the folder before you start: next to
  the original, your Downloads folder, or any folder you choose for that job or as your default.
  When a job finishes you can open the file or show it in Explorer straight away.
- **Sensible names.** Merging `Contract.pdf` and `Annex I.pdf` suggests
  `Contract + Annex I.pdf`, and you can type any name you like. Existing files are never
  overwritten.
- **Your choices stay put.** Switch to another section and come back: your files are still there.
- **One place for everything that's running.** *Activity* lists every job with its progress,
  and lets you cancel, open or clear them.
- **Made for any window size.** Maximised, each section opens into two columns: your work on the left, and on the right what helps (results, supported formats and sites, this PC's name for Send). In a small window it all stacks up neatly, and Toolbox remembers the size and position you left it at.
- **Updates in one click.** When a new version is out, Toolbox tells you and installs it over the current one from *Settings*: no uninstalling, and your settings and components (LibreOffice, FFmpeg…) stay where they are. The installer is only run if its SHA-256 matches the one published with the release.
- **Helpful from the first second.** Empty screens show common examples and short how-tos, and pasting a link in Download searches it straight away.
- **Light and dark themes**, following Windows by default.

<p align="center">
  <img src="docs/screenshots/fullscreen.png" alt="Toolbox maximised on a 1920 by 1080 screen: the conversion on the left and, on the right, the results and the formats it can convert" width="900">
</p>

<p align="center">
  <img src="docs/screenshots/activity-dark.png" alt="The Activity panel in dark mode: a finished download, a conversion at 62 percent with Cancel, a merged PDF with Open and Show, and a failed job with its explanation" width="900">
</p>

## Install

1. Download **`Toolbox-…-Windows-x64-setup.exe`** from the
   [latest release](https://github.com/YssfDevOps/Toolbox/releases/latest).
2. Open it. It installs for your user only, so no administrator password is needed.

   Toolbox isn't code-signed yet, so Windows SmartScreen may say it doesn't recognise the app.
   Click **More info → Run anyway**. You can check the download against the `SHA256SUMS.txt`
   file published with every release.
3. The first time you open Toolbox, choose which tools you want. Each one is downloaded once
   from its official website and checked against a fixed SHA-256 fingerprint before it is
   installed. You can add the rest later from **Ajustes → Componentes**, or right where you
   need them.
4. Optionally let Toolbox block the internet for those tools (Windows asks for permission once).

**Updating:** from version 0.4 on, open **Ajustes → Toolbox** and click *Actualizar ahora* when a
new version is out (the sidebar tells you). You can also just run a newer setup file over the
old one. Either way nothing is uninstalled, and your settings and components are kept.

<p align="center">
  <img src="docs/screenshots/welcome.png" alt="First run: pick Video and audio, Images, Documents, Downloads and PDF, with the size of each download" width="700">
</p>

Requirements: Windows 10 or 11, 64-bit. Installing every component takes about 1 GB of downloads
and 3 GB of disk space.

The interface is in Spanish.

## Your files stay on your PC

Converting, PDF work and Utilities all run on your computer. Your documents are never sent
anywhere. The only things that use the network are:

| What | Why |
|---|---|
| **Download** | It has to fetch the video from the site you pasted. |
| **Installing components** | Each one is downloaded once from its official website and verified with SHA-256. |
| **yt-dlp updates** | Sites change often, so the downloader updates itself. Every update is checked against the official checksum, logged in Settings, and can be switched off. |
| **Toolbox updates** | Once when the app opens, Toolbox asks GitHub whether there's a newer release. Nothing about you is sent, and it can be switched off. Updates are only installed when you click, and only if the SHA-256 matches. |
| **Send** | Only on your local network, directly to your phone, only while you're on the Send section (unless you choose otherwise), and only after you accept. |

The details:

- **Pinned tools.** [`engines/manifest.json`](engines/manifest.json) lists every program with
  its version, source, licence and SHA-256, plus a fingerprint for every executable Toolbox starts.
  If one byte is different, it doesn't run.
- **Walled off from the internet.** With one click, Toolbox adds Windows Firewall rules so that
  the tools it uses can't connect out, except the downloader.
- **A private PDF engine.** It listens only on `127.0.0.1`, on a random port, behind a random
  256-bit path that changes every time, and it stops when it's idle.
- **Sandboxed Utilities.** They run in their own window, with a content security policy that
  blocks every connection to other sites. External links open in your browser only after you confirm.
- **No shell tricks.** Tools are started with argument lists inside a Windows Job Object, so a
  file name can't become a command and nothing outlives the app.

## For developers

Toolbox is a [Tauri 2](https://tauri.app) app: a Rust backend and a React + TypeScript interface.

```powershell
git clone --recurse-submodules https://github.com/YssfDevOps/Toolbox.git
cd Toolbox
npm install
npm run tauri dev          # components can be installed from inside the app
```

You need [Node.js 24+](https://nodejs.org), [Rust](https://rustup.rs) (MSVC) and the
[Visual Studio C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/).
To include Utilities in a local build, run `node scripts/build-utilities.mjs` once.

`npm run demo` opens the interface in a browser with sample data and no backend. It is useful
for design work. Add `?theme=dark`, `?fresh` (first run), `?missing=pdf` or `?jobs`.

### Releases

To publish a new version, bump `version` in `src-tauri/tauri.conf.json` and push to `main`.
[`release.yml`](.github/workflows/release.yml) notices that there's no release for that version
yet. It builds Utilities into the installer, compiles the NSIS installer on Windows and publishes
it, with its checksum, as a GitHub Release tagged `v<version>`.

### Tests

| What | Command |
|---|---|
| Interface (Vitest) and scripts (node:test) | `npm test` |
| Backend, including LocalSend round trips, tampering and path traversal | `cd src-tauri; cargo test` |
| Real tools: conversions and every PDF operation | `cargo test --features engine-tests` |
| Network privacy: watches every tool while the tests run | `node scripts/check-network.mjs` |
| Utilities inside the real app: no backend access, CSP enforced, ~870 pages with zero outside requests | `node scripts/utilities-inapp.mjs --build` |
| Utilities audit with every off-machine request refused and logged | `node scripts/audit-utilities.mjs` |

[CI](.github/workflows/ci.yml) runs all of the first three on Windows for every push.

### Layout

```
engines/        pinned tool manifest
scripts/        tool installer (dev), firewall, network checks, Utilities build and audit
src/            React interface: one file per section, shared components, demo API
src-tauri/      Rust backend
  src/setup.rs     in-app component installer (download, verify, unpack)
  src/firewall.rs  one-click firewall rules (elevated helper)
  src/convert/     ffmpeg, ImageMagick, pandoc and LibreOffice jobs
  src/download/    yt-dlp jobs and the verified self-updater
  src/pdf/         private Stirling-PDF server and PDF operations
  src/send/        LocalSend: identity, discovery, client, server
third_party/    OpenJellyKit (git submodule, pinned commit)
```

## Licence

Toolbox is released under the [Apache License 2.0](LICENSE). The tools it downloads keep their
own licences (FFmpeg and pandoc are GPL, LibreOffice is MPL-2.0, Stirling-PDF's core and
OpenJellyKit are MIT, …). [THIRD_PARTY.md](THIRD_PARTY.md) lists each one with its version
and checksum.

Toolbox isn't affiliated with any of the projects it builds on. Downloading is meant for personal
use, within each site's terms. Toolbox doesn't get around DRM or paywalls.
