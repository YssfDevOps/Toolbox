# Third-party components

Local Toolbox does not ship these programs inside its own code. `npm run engines`
downloads each one from its official source, checks the SHA-256 against
[`engines/manifest.json`](engines/manifest.json) and unpacks it into
`%LOCALAPPDATA%\LocalToolbox\engines`. Each keeps its own licence.

| Component | Version | Licence | Where the hash comes from | Network |
|---|---|---|---|---|
| [FFmpeg](https://ffmpeg.org) (gyan.dev "essentials" build) | 9.1 | GPL-3.0-or-later | `.sha256` file published by gyan.dev | blocked |
| [ImageMagick](https://imagemagick.org) portable Q16 | 7.1.2-37 | ImageMagick licence (Apache-2.0 style) | GitHub release digest | blocked |
| [pandoc](https://pandoc.org) | 3.14 | GPL-2.0-or-later | GitHub release digest | blocked |
| [LibreOffice](https://www.libreoffice.org) | 26.2.7 | MPL-2.0 | `.sha256` file published by The Document Foundation | blocked |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | 2026.12.06 (self-updating) | Unlicense | `SHA2-256SUMS` in the official release | allowed |
| [Deno](https://deno.com) | 2.9.9 | MIT | GitHub release digest | blocked |

Every executable the app starts is also pinned by its own SHA-256 (`exes` in the manifest).
These per-file hashes were computed by us from the verified archives.

LibreOffice is unpacked with `msiexec /a`, which copies its files without installing it
or touching the Windows registry.
