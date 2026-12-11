# Third-party components

Toolbox does not ship these programs inside its installer. When you install a component from
the app (or run `npm run engines` while developing), each one is downloaded from its official
source, checked against the SHA-256 in [`engines/manifest.json`](engines/manifest.json) and
unpacked into `%LOCALAPPDATA%\io.github.yssfdevops.toolbox\engines`. Each keeps its own licence.

| Component | Version | Licence | Where the hash comes from | Network |
|---|---|---|---|---|
| [FFmpeg](https://ffmpeg.org) (gyan.dev "essentials" build) | 9.1 | GPL-3.0-or-later | `.sha256` file published by gyan.dev | blocked |
| [ImageMagick](https://imagemagick.org) portable Q16 | 7.1.2-37 | ImageMagick licence (Apache-2.0 style) | GitHub release digest | blocked |
| [pandoc](https://pandoc.org) | 3.14 | GPL-2.0-or-later | GitHub release digest | blocked |
| [LibreOffice](https://www.libreoffice.org) | 26.2.7 | MPL-2.0 | `.sha256` file published by The Document Foundation | blocked |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | 2026.12.06 (self-updating) | Unlicense | `SHA2-256SUMS` in the official release | allowed |
| [Deno](https://deno.com) | 2.9.9 | MIT | GitHub release digest | blocked |
| [Stirling-PDF](https://github.com/Stirling-Tools/Stirling-PDF) `Stirling-PDF-server.jar` | 3.5.0 | MIT (core only; built without the proprietary module) | GitHub release digest | blocked |
| [Eclipse Temurin JRE](https://adoptium.net) | 25.0.5.1+2 | GPL-2.0 with Classpath Exception | `.sha256.txt` published by Adoptium | blocked |
| [qpdf](https://qpdf.sourceforge.io) | 12.4.3 | Apache-2.0 | GitHub release digest | blocked |
| [Tesseract OCR](https://github.com/tesseract-ocr/tesseract) (UB Mannheim Windows build) | 5.4.0.20240606 | Apache-2.0 | computed by us: the release publishes none | blocked |
| [tessdata](https://github.com/tesseract-ocr/tessdata) `spa`, `eng`, `osd` | commit `ced7875` | Apache-2.0 | computed by us from the pinned commit | — |
| [7-Zip](https://www.7-zip.org) | 26.06 | LGPL-2.1-or-later with the unRAR restriction | GitHub release digest | blocked |

Every executable the app starts is also pinned by its own SHA-256 (`exes` in the manifest).
These per-file hashes were computed by us from the verified archives.

LibreOffice and 7-Zip are unpacked with `msiexec /a`, which copies their files without installing
them or touching the Windows registry. The Tesseract installer is never run: 7-Zip extracts its
files.

Stirling-PDF runs only on `127.0.0.1`, on a random port, behind a random 256-bit base path that
changes on every start. Its jar contains no `stirling.software.proprietary` classes. It bundles the
PostHog library: analytics are switched off with `SYSTEM_ENABLEANALYTICS=false` and Java is
blocked by the firewall rules.

## Utilities (Utilidades)

| Project | Version | Licence | Integrity | Network |
|---|---|---|---|---|
| [OpenJellyKit](https://github.com/OpenJellyKit/openjellykit) (git submodule `third_party/openjellykit`) | commit `24202e2` | MIT; its 318 dependency licences are checked by its own build | pinned commit; `vendor/xlsx-0.20.3.tgz` matches the SheetJS release byte for byte | none: CSP `connect-src 'self' blob: data:` |
| [LocalSend CLI](https://github.com/localsend/localsend) (development only, never shipped) | 1.19.0 | Apache-2.0 | GitHub release digest (`engines/dev-tools.json`) | local network |

OpenJellyKit is an independent project and has no relation to jellykit.site: no code, name or
branding of jellykit.site is used. Utilities is built with `node scripts/build-utilities.mjs` with
telemetry off and no Vercel, Sentry or `NEXT_PUBLIC_*` variables; the build is refused if the output
contains source maps, Vercel analytics or a Sentry DSN. LAME and libheif-js stay separate files
under their own licences, as OpenJellyKit ships them. The full audit is in
[docs/utilities-audit.md](docs/utilities-audit.md).

## Bundled with the interface

| Project | Licence |
|---|---|
| [React](https://react.dev) | MIT |
| [Tauri](https://tauri.app) | MIT or Apache-2.0 |
| [pdf.js](https://mozilla.github.io/pdf.js/) | Apache-2.0 |
| [Lucide](https://lucide.dev) icons (`lucide-react`) | ISC |
| [Instrument Sans](https://github.com/Instrument/instrument-sans) (via Fontsource) | SIL Open Font License 1.1 |
| [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) (via Fontsource) | SIL Open Font License 1.1 |

The fonts are bundled with the app; nothing is loaded from a font CDN.

