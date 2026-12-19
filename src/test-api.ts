// Doble de `api` para las pruebas: cada función es un vi.fn() con una respuesta neutra.
import { vi } from "vitest";
import type {
  AppUpdateCheck,
  ComponentId,
  ComponentStatus,
  Device,
  IncomingRequest,
  JobView,
  SendStatus,
  SetupProgress,
  SetupStatus,
  Settings,
  UpdateOutcome,
} from "./api";

const COMPONENTS: [ComponentId, string, string[]][] = [
  ["media", "Vídeo y audio", ["ffmpeg"]],
  ["images", "Imágenes", ["imagemagick"]],
  ["documents", "Documentos", ["pandoc", "libreoffice"]],
  ["download", "Descargas", ["ffmpeg", "yt-dlp", "deno"]],
  ["pdf", "PDF", ["7zip", "jre", "stirling-pdf", "qpdf", "tesseract"]],
];

/** Estado de los componentes; `missing` son los que faltan. */
export function setupOf(missing: ComponentId[] = [], firewall = true): SetupStatus {
  return {
    components: COMPONENTS.map(
      ([id, label, engines]): ComponentStatus => ({ id, label, description: label, engines, download: 100_000_000, installed: !missing.includes(id) }),
    ),
    installing: false,
    firewall,
  };
}

export const SETTINGS: Settings = {
  outputDir: null,
  ytdlpAutoUpdate: true,
  deviceAlias: "PC",
  receiveDir: null,
  alwaysReceive: false,
  theme: "system",
  welcomed: true,
  appUpdateCheck: false,
};

export function makeApi() {
  const listeners: {
    job?: (j: JobView) => void;
    update?: (o: UpdateOutcome) => void;
    devices?: (d: Device[]) => void;
    incoming?: (r: IncomingRequest) => void;
    received?: (p: string) => void;
    setup?: (p: SetupProgress) => void;
    drop?: (p: string[]) => void;
    appUpdate?: (p: { done: number; total: number }) => void;
  } = {};
  const on =
    <K extends keyof typeof listeners>(k: K) =>
    async (cb: NonNullable<(typeof listeners)[K]>) => {
      listeners[k] = cb as never;
      return () => {
        if (listeners[k] === cb) delete listeners[k];
      };
    };
  const fake = {
    convertTargets: vi.fn(async (_paths: string[]) => [] as never[]),
    convertStart: vi.fn(async (_p: string[], _ext: string, _out: string | null) => [1]),
    jobList: vi.fn(async () => [] as JobView[]),
    jobCancel: vi.fn(async (_id: number) => {}),
    jobReveal: vi.fn(async (_id: number, _i?: number) => {}),
    jobOpen: vi.fn(async (_id: number, _i?: number) => {}),
    jobDismiss: vi.fn(async (_id: number | null) => {}),
    openFolder: vi.fn(async (_id: number) => {}),
    settingsGet: vi.fn(async () => ({ ...SETTINGS })),
    settingsSet: vi.fn(async (_s: Settings) => {}),
    appInfo: vi.fn(async () => ({ version: "0.2.0", dataDir: "C:\\Datos\\Toolbox", downloadsDir: "C:\\Users\\Ana\\Downloads" as string | null })),
    openDir: vi.fn(async (_w: "data" | "output" | "receive") => {}),
    fileInfo: vi.fn(async (paths: string[]) => paths.map((path) => ({ path, name: path, size: 1024 as number | null, isFile: true }))),
    setupStatus: vi.fn(async () => setupOf()),
    setupInstall: vi.fn(async (_c: ComponentId[]) => 1),
    setupCancel: vi.fn(async () => {}),
    onSetupProgress: vi.fn(on("setup")),
    firewallApply: vi.fn(async () => true),
    onJobChanged: vi.fn(on("job")),
    downloadProbe: vi.fn(async (_url: string) => ({ title: "Vídeo", duration: 60 as number | null, heights: [1080, 720, 480] })),
    downloadStart: vi.fn(async (..._a: unknown[]) => 1),
    ytdlpStatus: vi.fn(async () => ({ version: "2026.12.06", last: null, log: [] as never[] })),
    ytdlpCheckNow: vi.fn(async () => ({ result: "upToDate", version: "2026.12.06" }) as UpdateOutcome),
    appUpdateCheck: vi.fn(async (): Promise<AppUpdateCheck> => ({ result: "upToDate", version: "0.2.0" })),
    appUpdateInstall: vi.fn(async () => {}),
    onAppUpdateProgress: vi.fn(on("appUpdate")),
    engineVersions: vi.fn(async () => [{ id: "ffmpeg", version: "9.1", license: "GPL-3.0", installed: true }]),
    onYtdlpUpdate: vi.fn(on("update")),
    pdfStart: vi.fn(async (..._a: unknown[]) => 1),
    pdfMergedName: vi.fn(async (_p: string[]) => ""),
    readPdf: vi.fn(async (_p: string) => new Uint8Array([37, 80, 68, 70])),
    pickFilesOf: vi.fn(async (..._a: unknown[]) => [] as string[]),
    onFileDrop: vi.fn(async (cb: (p: string[]) => void, _hover?: (over: boolean) => void) => {
      listeners.drop = cb;
      return () => {
        if (listeners.drop === cb) delete listeners.drop;
      };
    }),
    pickFiles: vi.fn(async (..._a: unknown[]) => [] as string[]),
    pickFolder: vi.fn(async () => null as string | null),
    sendStatus: vi.fn(
      async (): Promise<SendStatus> => ({ running: true, alias: "PC", fingerprint: "ab".repeat(32), receiveError: null, multicast: true, devices: [] }),
    ),
    sendActivate: vi.fn(async (_open: boolean) => {}),
    utilitiesStatus: vi.fn(async () => ({ commit: "24202e246a3bf329010ad590ae30c0d413a8446b" as string | null, preparing: false })),
    utilitiesOpen: vi.fn(async (_p?: string | null) => {}),
    sendScan: vi.fn(async () => {}),
    sendAddIp: vi.fn(async (_ip: string) => ({}) as Device),
    sendFiles: vi.fn(async (_f: string, _p: string[]) => 1),
    sendAnswer: vi.fn(async (..._a: unknown[]) => {}),
    sendReveal: vi.fn(async (_p: string) => {}),
    onSendDevices: vi.fn(on("devices")),
    onSendIncoming: vi.fn(on("incoming")),
    onSendReceived: vi.fn(on("received")),
  };
  return {
    fake,
    emitJob: (j: JobView) => listeners.job?.(j),
    emitUpdate: (o: UpdateOutcome) => listeners.update?.(o),
    emitDevices: (d: Device[]) => listeners.devices?.(d),
    emitIncoming: (r: IncomingRequest) => listeners.incoming?.(r),
    emitReceived: (p: string) => listeners.received?.(p),
    emitSetup: (p: SetupProgress) => listeners.setup?.(p),
    emitAppUpdate: (p: { done: number; total: number }) => listeners.appUpdate?.(p),
    /** Suelta archivos sobre la ventana: los recibe la sección a la vista. */
    drop: (p: string[]) => listeners.drop?.(p),
  };
}
