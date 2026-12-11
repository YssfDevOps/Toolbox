// Copia a public/pdfjs los datos que pdf.js carga aparte (fuentes estándar, cmaps, wasm, perfiles ICC),
// para servirlos desde la propia app y no desde internet.
import { cp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const src = `${root}node_modules/pdfjs-dist/`;
const dst = `${root}public/pdfjs/`;
await rm(dst, { recursive: true, force: true });
for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"]) await cp(src + dir, dst + dir, { recursive: true });
