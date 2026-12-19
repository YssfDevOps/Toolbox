// API de demostración: la interfaz completa con datos de ejemplo, sin backend.
// Se usa con `npm run demo` (para revisar el diseño en un navegador y hacer las capturas del README).
import type { api as realApi } from "../api";

type Api = typeof realApi;
type Listener<T> = (v: T) => void;

const params = new URLSearchParams(location.search);
const fresh = params.has("fresh");
const missing = params.get("missing")?.split(",") ?? [];

const jobListeners: Listener<import("../api").JobView>[] = [];
const appUpdateListeners: Listener<{ done: number; total: number }>[] = [];
const progressListeners: Listener<import("../api").SetupProgress>[] = [];
let nextId = 10;
const jobs: import("../api").JobView[] = params.has("jobs")
  ? [
      { id: 1, kind: "pdf", title: "Unir Contrato.pdf y Anexo I.pdf", state: "done", progress: 1, outputs: ["C:\\Users\\Ana\\Documents\\Contrato + Anexo I.pdf"], error: null },
      { id: 2, kind: "convert", title: "Vacaciones.mov → MP4", state: "running", progress: 0.62, outputs: [], error: null },
      { id: 3, kind: "download", title: "Concierto completo en directo", state: "done", progress: 1, outputs: ["C:\\Users\\Ana\\Downloads\\Concierto completo en directo.mp3"], error: null },
      { id: 4, kind: "convert", title: "presentacion.key → PDF", state: "failed", progress: null, outputs: [], error: "Este tipo de archivo todavía no se puede convertir." },
    ]
  : [];

let pdfPick = 0;

/** Un PDF de verdad, pequeño, para ver miniaturas y comparaciones en la demo. */
function samplePdf(version: 1 | 2): Uint8Array<ArrayBuffer> {
  const pages = [
    ["CONTRATO DE ARRENDAMIENTO", "", "Entre Ana Garcia y Inmobiliaria Sol.", `Renta mensual: ${version === 1 ? "850" : "900"} euros.`, "Duracion: 12 meses."],
    ["CLAUSULAS", "", "1. El pago se hara antes del dia 5.", "2. La fianza es de dos mensualidades.", version === 1 ? "3. Se admiten mascotas." : "3. No se admiten mascotas."],
    ["ANEXO I", "", "Inventario del piso.", "Firmas de las partes."],
  ];
  const objs: string[] = [];
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ");
  objs.push("<< /Type /Catalog /Pages 2 0 R >>");
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  pages.forEach((lines, i) => {
    const text = lines
      .map((l, j) => `BT /F1 ${j === 0 ? 22 : 13} Tf 72 ${740 - j * 30} Td (${l}) Tj ET`)
      .concat(["0.85 0.87 0.92 rg 72 420 451 150 re f", "0.35 0.42 0.94 rg 72 380 200 12 re f"])
      .join("\n");
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    objs.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  });
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Uint8Array(new TextEncoder().encode(out));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const settings = {
  outputDir: null as string | null,
  ytdlpAutoUpdate: true,
  deviceAlias: "PC de Ana",
  receiveDir: null as string | null,
  alwaysReceive: false,
  theme: ((params.get("theme") as "light" | "dark" | null) ?? "system") as "system" | "light" | "dark",
  welcomed: !fresh,
  appUpdateCheck: true,
};

const components = [
  { id: "media", label: "Vídeo y audio", description: "Convierte vídeo y audio. También lo usa Descargar.", engines: ["ffmpeg"], download: 119467219 },
  { id: "images", label: "Imágenes", description: "Convierte entre JPG, PNG, WebP, HEIC, AVIF y más.", engines: ["imagemagick"], download: 12320818 },
  { id: "documents", label: "Documentos", description: "Word, Excel, PowerPoint, OpenDocument, Markdown y EPUB.", engines: ["pandoc", "libreoffice"], download: 415614099 },
  { id: "download", label: "Descargas", description: "Baja vídeo o audio de un enlace.", engines: ["ffmpeg", "yt-dlp", "deno"], download: 67994779 },
  { id: "pdf", label: "PDF", description: "Unir, dividir, comprimir, OCR, firmar, proteger y convertir PDF.", engines: ["7zip", "jre", "stirling-pdf", "qpdf", "tesseract"], download: 422785497 },
] as const;
const installed = new Set<string>(fresh ? [] : components.map((c) => c.id).filter((id) => !missing.includes(id)));

const sample = {
  pdf: ["C:\\Users\\Ana\\Documents\\Contrato.pdf", "C:\\Users\\Ana\\Documents\\Anexo I.pdf"],
  any: ["C:\\Users\\Ana\\Videos\\Vacaciones.mov", "C:\\Users\\Ana\\Videos\\Cumpleaños de Lucía.mp4"],
};
let pickCount = 0;

function emitJob(j: import("../api").JobView) {
  const i = jobs.findIndex((x) => x.id === j.id);
  if (i < 0) jobs.push(j);
  else jobs[i] = j;
  jobListeners.forEach((l) => l({ ...j }));
}

function fakeJob(kind: import("../api").JobView["kind"], title: string, output: string) {
  const id = nextId++;
  emitJob({ id, kind, title, state: "running", progress: 0, outputs: [], error: null });
  let p = 0;
  const t = setInterval(() => {
    p += 0.2;
    if (p >= 1) {
      clearInterval(t);
      emitJob({ id, kind, title, state: "done", progress: 1, outputs: [output], error: null });
    } else emitJob({ id, kind, title, state: "running", progress: p, outputs: [], error: null });
  }, 400);
  return id;
}

const noop = async () => () => {};

export const api: Api = {
  convertTargets: async (paths) => {
    const video = paths.every((p) => /\.(mov|mp4|mkv|webm)$/i.test(p));
    return video
      ? ([
          { ext: "mp4", engine: "ffmpeg", label: "Vídeo MP4" },
          { ext: "mkv", engine: "ffmpeg", label: "Vídeo MKV" },
          { ext: "webm", engine: "ffmpeg", label: "Vídeo WebM" },
          { ext: "gif", engine: "ffmpeg", label: "GIF animado" },
          { ext: "mp3", engine: "ffmpeg", label: "Audio MP3" },
          { ext: "m4a", engine: "ffmpeg", label: "Audio M4A (AAC)" },
          { ext: "wav", engine: "ffmpeg", label: "Audio WAV" },
          { ext: "flac", engine: "ffmpeg", label: "Audio FLAC" },
        ] as import("../api").Target[]).filter((t) => !paths.some((p) => p.toLowerCase().endsWith(`.${t.ext}`)))
      : [];
  },
  convertStart: async (paths, ext) => paths.map((p) => fakeJob("convert", `${p.split("\\").pop()} → ${ext.toUpperCase()}`, p.replace(/\.[^.]+$/, `.${ext}`))),
  jobList: async () => jobs.map((j) => ({ ...j })),
  jobCancel: async () => {},
  openFolder: async () => {},
  settingsGet: async () => ({ ...settings }),
  settingsSet: async (s) => void Object.assign(settings, s),
  downloadProbe: async () => {
    await sleep(700);
    return { title: "Cómo hacer pan de masa madre en casa, paso a paso", duration: 1124, heights: [2160, 1440, 1080, 720, 480, 360] };
  },
  downloadStart: async (_u, title, c) => fakeJob("download", title, `C:\\Users\\Ana\\Downloads\\${title}.${c.format}`),
  ytdlpStatus: async () => ({ version: "2026.12.06", last: null, log: [] }),
  appUpdateCheck: async () => {
    await sleep(700);
    return params.has("update")
      ? {
          result: "available",
          current: "0.3.0",
          release: { version: "0.4.0", installerName: "Toolbox-0.4.0-Windows-x64-setup.exe", installerUrl: "", sumsUrl: "", size: 59_895_265, notes: "" },
        }
      : { result: "upToDate", version: "0.4.0" };
  },
  appUpdateInstall: async () => {
    for (let i = 1; i <= 20; i++) {
      await sleep(150);
      appUpdateListeners.forEach((cb) => cb({ done: i * 3_000_000, total: 60_000_000 }));
    }
  },
  onAppUpdateProgress: async (cb) => {
    appUpdateListeners.push(cb);
    return () => {};
  },
  ytdlpCheckNow: async () => ({ result: "upToDate", version: "2026.12.06" }),
  engineVersions: async () => [
    { id: "ffmpeg", version: "9.1", license: "GPL-3.0-or-later", installed: installed.has("media") },
    { id: "imagemagick", version: "7.1.2-37", license: "ImageMagick", installed: installed.has("images") },
    { id: "stirling-pdf", version: "3.5.0", license: "MIT", installed: installed.has("pdf") },
  ],
  onYtdlpUpdate: noop,
  pdfStart: async (paths, op, _o, name) => {
    const stems = paths.map((p) => p.split("\\").pop()!.replace(/\.pdf$/i, ""));
    const out = name ?? (op.op === "merge" ? stems.join(" + ") : `${stems[0]}-${op.op}`);
    return fakeJob("pdf", op.op === "merge" ? `Unir ${paths.map((p) => p.split("\\").pop()).join(" y ")}` : `${stems[0]}.pdf`, `C:\\Users\\Ana\\Documents\\${out}.pdf`);
  },
  pdfMergedName: async (paths) => paths.map((p) => p.split("\\").pop()!.replace(/\.pdf$/i, "")).join(" + "),
  jobReveal: async () => {},
  jobOpen: async () => {},
  jobDismiss: async (id) => {
    for (let i = jobs.length - 1; i >= 0; i--) if ((id === null || jobs[i].id === id) && jobs[i].state !== "running") jobs.splice(i, 1);
  },
  fileInfo: async (paths) => paths.map((p, i) => ({ path: p, name: p.split("\\").pop()!, size: [2_480_113, 845_002, 1_204_993_211, 58_993_100][i % 4], isFile: true })),
  appInfo: async () => ({ version: params.has("update") ? "0.3.0" : "0.4.0", dataDir: "C:\\Users\\Ana\\AppData\\Local\\io.github.yssfdevops.toolbox", downloadsDir: "C:\\Users\\Ana\\Downloads" }),
  openDir: async () => {},
  setupStatus: async () => ({
    components: components.map((c) => ({ ...c, engines: [...c.engines], download: installed.has(c.id) ? 0 : c.download, installed: installed.has(c.id) })),
    installing: false,
    firewall: !fresh,
  }),
  setupInstall: async (ids) => {
    const engines = ids.flatMap((id) => components.find((c) => c.id === id)!.engines);
    for (let i = 0; i < engines.length; i++) {
      for (let d = 0; d <= 10; d++) {
        progressListeners.forEach((l) => l({ engine: engines[i], phase: "download", done: d * 4_000_000, total: 40_000_000, index: i, count: engines.length }));
        await sleep(60);
      }
    }
    ids.forEach((id) => installed.add(id));
    return engines.length;
  },
  setupCancel: async () => {},
  onSetupProgress: async (cb) => {
    progressListeners.push(cb);
    return () => {};
  },
  firewallApply: async () => true,
  readPdf: async (path) => samplePdf(/v2|nuev/i.test(path) ? 2 : 1),
  pickFilesOf: async (_name, _ext, multiple) =>
    multiple === false ? [pdfPick++ % 2 ? "C:\\Users\\Ana\\Documents\\Contrato v2.pdf" : "C:\\Users\\Ana\\Documents\\Contrato v1.pdf"] : [],
  sendStatus: async () => ({
    running: true,
    alias: "PC de Ana",
    fingerprint: "9f2c41aa07d3e8b6c1f0a95e3d7b2c84f6a1e09d5b3c7a2e8f4d1c6b9a0e3f7d",
    receiveError: null,
    multicast: true,
    devices: [
      { alias: "iPhone de Ana", deviceModel: "iPhone", deviceType: "mobile", ip: "192.168.1.34", port: 53317, fingerprint: "a1", verified: true, https: true, fingerprintChanged: false },
      { alias: "Portátil del salón", deviceModel: "Windows", deviceType: "desktop", ip: "192.168.1.51", port: 53317, fingerprint: "b2", verified: true, https: true, fingerprintChanged: false },
    ],
  }),
  sendActivate: async () => {},
  sendScan: async () => void (await sleep(900)),
  sendAddIp: async () => {
    throw new Error("No hay ningún dispositivo con LocalSend en esa dirección.");
  },
  sendFiles: async (_f, paths) => fakeJob("send", `${paths.length} archivos → iPhone de Ana`, ""),
  sendAnswer: async () => {},
  sendReveal: async () => {},
  onSendDevices: noop,
  onSendIncoming: noop,
  onSendReceived: noop,
  utilitiesStatus: async () => ({ commit: "24202e246a3bf329010ad590ae30c0d413a8446b", preparing: false }),
  utilitiesOpen: async () => {},
  onJobChanged: async (cb) => {
    jobListeners.push(cb);
    return () => {};
  },
  onFileDrop: noop,
  pickFiles: async (filters) => {
    pickCount++;
    const pdf = filters?.some((f) => f.extensions.includes("pdf"));
    const list = pdf ? sample.pdf : sample.any;
    return [list[(pickCount - 1) % list.length]];
  },
  pickFolder: async () => "D:\\Resultados",
};
