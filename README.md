# Local Toolbox

**Convert, download, edit PDFs and send files to your phone without uploading anything.**

Local Toolbox is a Windows 11 desktop app that brings together the everyday tools
people usually find on websites: file converters, PDF editors, video downloaders,
small utilities. Everything runs on your own PC. Your documents never pass through
someone else's server.

> **Status: early development.** The app shell and the engine installer exist.
> The tools themselves are being built milestone by milestone (see [Roadmap](#roadmap)).

## What it does

| Tab | What you get | Powered by |
|---|---|---|
| **Convert** | Audio, video, images and documents, e.g. MP4 → MP3, HEIC → JPG, DOCX → PDF | ffmpeg, ImageMagick, pandoc, LibreOffice |
| **Download** | Paste a link, pick MP4 or MP3 and a quality | yt-dlp + ffmpeg |
| **PDF** | Merge, split, compress, rotate, reorder, watermark, page numbers, protect, OCR, sign, redact, compare, convert to and from Office and images | Stirling-PDF (MIT core), qpdf, Tesseract |
| **Send** | Swap files with your iPhone over your home Wi-Fi, using the official LocalSend app on the phone | LocalSend protocol, implemented in Rust |
| **Utilities** | Hundreds of small tools: JSON and CSV, hashes, QR codes, colours, calculators, text, images | [OpenJellyKit](https://github.com/OpenJellyKit/openjellykit), pinned and audited |

Drop files on the window, choose what to do, and the result lands next to the original.
Originals are never overwritten.

## Privacy by design

The rule is simple: **your files do not leave your PC.**

- **No cloud, no accounts, no telemetry.**
- **Engines are walled off from the internet.** A one-time script adds Windows Firewall
  rules that block outgoing connections for every engine that does not need the network.
  Only the downloader can go online, and only to fetch the video you asked for.
- **Every third-party binary is pinned.** [`engines/manifest.json`](engines/manifest.json)
  lists each one with its version, official source, licence and SHA-256. If a hash does
  not match, the file is not installed and nothing runs.
- **One exception to pinning:** yt-dlp updates itself so downloads keep working. Each
  update is checked against the hash published in the official release, logged where you
  can see it, and can be switched off.
- **The PDF engine only listens on `127.0.0.1`**, on a random port, behind a secret path
  that changes every session.
- **Utilities run in an isolated view.** They cannot talk to the rest of the app, and a
  content security policy stops them from reaching any other site.
- **The privacy claim is tested.** A check script watches the app's network connections
  while it works and fails if anything unexpected shows up.
- **User input never reaches a shell.** Engines are started with argument lists, so a
  file name cannot become a command.
- **Temporary files** live in a private folder and are deleted after each job and when
  the app closes.

## Requirements

- Windows 11 (x64)
- About 3 GB of disk space for the engines and Utilities

## Building from source

You need [Node.js 24+](https://nodejs.org), [Rust](https://rustup.rs) (MSVC toolchain)
and the [Visual Studio C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/).

```powershell
npm install
npm run engines      # download, verify and unpack the engines
npm run tauri dev    # start the app
```

Then, **once, in an administrator PowerShell**, block the engines from the network:

```powershell
.\scripts\firewall.ps1
```

Run the tests with:

```powershell
npm test
cd src-tauri; cargo test
```

> **Smart App Control.** Windows 11's Smart App Control blocks the unsigned programs
> that Rust produces while compiling. On a machine where it is on, the build fails with
> *"An Application Control policy has blocked this file"* (os error 4551).

## Roadmap

1. **App shell, Convert and Download**: in progress
2. **PDF**
3. **Send to iPhone**
4. **Utilities**

Each milestone has to build, pass its tests and be usable before the next one starts.
The full design is in [`docs/design.md`](docs/design.md) and the step-by-step plan in
[`docs/superpowers/plans/`](docs/superpowers/plans/).

## Project layout

```
engines/          pinned engine manifest
scripts/          engine installer, firewall and network checks
src/              React interface
src-tauri/        Rust backend: job queue, engines, PDF server, LocalSend
docs/             design documents and implementation plan
```

## Not in scope

macOS, Linux or mobile versions, cloud sync, anything that uploads your files, and
getting around DRM.

## Licence

Local Toolbox is released under the [Apache License 2.0](LICENSE).
The engines it downloads keep their own licences: ffmpeg is GPL, LibreOffice is MPL 2.0,
Stirling-PDF's core is MIT. Only Stirling-PDF's MIT-licensed build is used, never its
proprietary modules. The downloader is meant for personal use, within each site's terms.

Local Toolbox is not affiliated with any of the projects it builds on.
