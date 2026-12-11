<div align="center">

# Local Toolbox

**Convert, download, edit PDFs, send files to your iPhone and use hundreds of small tools —
without uploading anything.**

Windows 11 · Tauri 2 · Rust · React · everything runs on your PC

</div>

---

Local Toolbox is a desktop app that brings together the everyday tools people usually look
for on websites: file converters, PDF editors, video downloaders, phone transfers and a big
box of small utilities. The difference is where the work happens. **Every file is processed
on your own computer.** Nothing goes to someone else's server, there is no account, and the
app sends no telemetry.

## What's inside

| Tab | What you can do | Under the hood |
|---|---|---|
| **Convertir** · Convert | Audio, video, images and documents: MP4 → MP3, MOV → MP4, HEIC → JPG, PNG → WEBP, DOCX → PDF, Markdown → DOCX, XLSX → CSV and many more. Drop files, pick a format, done. | ffmpeg, ImageMagick, pandoc, LibreOffice |
| **Descargar** · Download | Paste a link, check what it is, choose MP4 (with a maximum quality) or MP3. | yt-dlp + ffmpeg + Deno |
| **PDF** | Merge, split, extract, reorder by dragging pages, remove, rotate, compress, repair, OCR (Spanish and English), watermark, page numbers, redact words or drawn areas, protect and unlock, sign with an image or a certificate, PDF ↔ images, PDF → Word / PowerPoint / Excel, Office and HTML → PDF, and a side-by-side text compare. Crop, forms and a free editor open in Utilities. | Stirling-PDF (MIT core), qpdf, Tesseract, pdf.js |
| **Enviar** · Send | Swap photos, videos and files with your iPhone over your home Wi-Fi, using the official LocalSend app on the phone. You always approve incoming files first. | LocalSend protocol v2, implemented in Rust |
| **Utilidades** · Utilities | About 845 small tools in 12 categories: images, PDF, CSV/JSON/Excel, developer helpers, text, colour and design, ZIP, calculators, invoices, QR codes, audio and video, hashes and passwords. | [OpenJellyKit](https://github.com/OpenJellyKit/openjellykit), pinned and audited |
| **Ajustes** · Settings | Where results go, the name your PC shows on the network, where received files land, automatic yt-dlp updates, and the version and licence of every engine. | |

The interface is in Spanish. Originals are never overwritten: results get a new name next to
the original or in the folder you choose.

## Privacy by design

The rule is simple: **your files do not leave your PC**, except when *you* send them to your
own phone.

- **No cloud, no accounts, no telemetry.**
- **Every engine is pinned.** [`engines/manifest.json`](engines/manifest.json) lists each
  binary with its version, official source, licence and SHA-256. If a single byte differs,
  it is not installed and nothing runs.
- **Engines are walled off from the internet.** A one-time script adds Windows Firewall rules
  that block outgoing connections for every engine except the downloader.
- **One self-updating engine.** yt-dlp updates itself so downloads keep working. Each update
  is checked against the hash in the official release, logged where you can see it, and can
  be switched off.
- **The PDF engine is private.** It starts only when you use PDF, listens only on `127.0.0.1`,
  on a random port, behind a random 256-bit path that changes every time, and stops after ten
  idle minutes.
- **Send is local and opt-in.** The app only listens for LocalSend while the Send tab is open
  (or if you turn on *always receive*), only on private networks, and every transfer is
  pinned to the other device's certificate fingerprint. Nothing is written until you accept.
- **Utilities are sandboxed.** They open in their own window with their own origin and a
  content security policy that blocks every connection to other sites. The backend rejects
  any call that does not come from the main window, and external links open in your browser
  only after you confirm.
- **User input never reaches a shell.** Engines are started with argument lists inside a
  Windows Job Object, so a file name cannot become a command and no engine outlives the app.
- **Temporary files** live in a private folder and are deleted after each job and when the
  app closes.
- **The privacy claims are tested**, not just promised. See [How it is tested](#how-it-is-tested).

## Getting started

### Requirements

- Windows 11 (x64)
- About 3 GB of disk space for the engines and Utilities
- To build: [Node.js 24+](https://nodejs.org), [Rust](https://rustup.rs) (MSVC toolchain) and
  the [Visual Studio C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)

### Build and run

```powershell
git clone --recurse-submodules https://github.com/YssfDevOps/Toolbox.git
cd Toolbox
npm install
npm run engines                     # download, verify and unpack the pinned engines
node scripts/build-utilities.mjs    # build Utilities from the pinned OpenJellyKit commit
npm run tauri dev                   # start the app
```

Then, **once, in an administrator terminal**, add the firewall rules:

```powershell
node scripts/firewall.mjs
```

It blocks outgoing connections for every engine except yt-dlp, and allows LocalSend's
incoming port (53317) for the app on private networks only. It is safe to run again after an
engine update; `--what-if` shows the rules without touching anything and `--remove` deletes
them.

To build the release executable:

```powershell
npm run tauri build
```

### Sending to your iPhone

1. Install the free [LocalSend](https://localsend.org) app on the iPhone.
2. Put the phone and the PC on the same Wi-Fi.
3. Open the **Enviar** tab. The phone appears in the list; if your network blocks discovery,
   press *Buscar en la red* or type the phone's IP.
4. Drop files and press *Enviar*. To receive, send from the phone and accept on the PC.

## How it is tested

| What | Command |
|---|---|
| Interface (Vitest) and script logic (node:test) | `npm test` |
| Backend unit tests, LocalSend round trip, rejection, tampering and path traversal | `cd src-tauri; cargo test` |
| Real engines: conversions, PDF operations, the private PDF server | `cargo test --features engine-tests` |
| Interop with the official LocalSend 1.19 CLI (development only) | `$env:LT_LOCALSEND_CLI="<path>"; cargo test --test send_interop -- --test-threads=1` |
| Network privacy: watches every engine while the tests run and checks that ffmpeg cannot reach the internet | `node scripts/check-network.mjs` |
| Utilities inside the real app: no backend access, CSP enforced, all ~870 pages walked with zero outside requests (uses a separate audit build that opens WebView2 debugging on loopback; never ship it) | `node scripts/utilities-inapp.mjs --build` |
| Utilities audit: OpenJellyKit's own unit and end-to-end tests in Edge, with every off-machine request refused and logged | `node scripts/audit-utilities.mjs` |

The results of the Utilities audit are written up in
[`docs/utilities-audit.md`](docs/utilities-audit.md).

## Project layout

```
engines/            pinned engine manifest (+ dev-only tools)
scripts/            engine installer, firewall, network checks, Utilities build and audit
src/                React interface (one file per tab, pdf.js helpers)
src-tauri/          Rust backend
  src/convert/        ffmpeg, ImageMagick, pandoc and LibreOffice jobs
  src/download/       yt-dlp jobs and the verified self-updater
  src/pdf/            private Stirling-PDF server and PDF operations
  src/send/           LocalSend: identity, discovery, client, server
  src/utilities.rs    the isolated Utilities origin
third_party/        OpenJellyKit (git submodule, pinned commit)
docs/               design, implementation plan and audits
```

## Not in scope

macOS, Linux and mobile versions, cloud sync, anything that uploads your files, and getting
around DRM or paywalls. The downloader is meant for personal use, within each site's terms.

## Licence

Local Toolbox is released under the [Apache License 2.0](LICENSE). The engines it downloads
keep their own licences (ffmpeg and pandoc are GPL, LibreOffice is MPL-2.0, Stirling-PDF's core
is MIT, OpenJellyKit is MIT, …); [THIRD_PARTY.md](THIRD_PARTY.md) lists every one with its
version and checksum. Only Stirling-PDF's MIT-licensed core is used, never its proprietary
modules.

Local Toolbox is not affiliated with any of the projects it builds on. OpenJellyKit is an
independent project, unrelated to jellykit.site.
