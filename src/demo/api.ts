// API de demostración: la interfaz completa con datos de ejemplo, sin backend.
// Se usa con `npm run demo` (para revisar el diseño en un navegador y hacer las capturas del README).
import type { api as realApi } from "../api";

type Api = typeof realApi;
type Listener<T> = (v: T) => void;

const params = new URLSearchParams(location.search);
const fresh = params.has("fresh");
const missing = params.get("missing")?.split(",") ?? [];

const jobListeners: Listener<import("../api").JobView>[] = [];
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const settings = {
  outputDir: null as string | null,
  ytdlpAutoUpdate: true,
  deviceAlias: "PC de Ana",
  receiveDir: null as string | null,
  alwaysReceive: false,
  theme: ((params.get("theme") as "light" | "dark" | null) ?? "system") as "system" | "light" | "dark",
  welcomed: !fresh,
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
  appInfo: async () => ({ version: "0.2.0", dataDir: "C:\\Users\\Ana\\AppData\\Local\\io.github.yssfdevops.toolbox", downloadsDir: "C:\\Users\\Ana\\Downloads" }),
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
  readPdf: async () => new Uint8Array(),
  pickFilesOf: async () => [],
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
