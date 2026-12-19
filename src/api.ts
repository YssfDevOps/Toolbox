// Llamadas tipadas al backend. Las pruebas sustituyen este módulo entero.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";

export type JobState = "queued" | "running" | "done" | "failed" | "cancelled";

export interface JobView {
  id: number;
  kind: "convert" | "download" | "pdf" | "send";
  title: string;
  state: JobState;
  progress: number | null;
  outputs: string[];
  error: string | null;
}

export interface Target {
  ext: string;
  engine: "ffmpeg" | "magick" | "pandoc" | "libreoffice";
  label: string;
}

export interface Settings {
  outputDir: string | null;
  ytdlpAutoUpdate: boolean;
  deviceAlias: string;
  receiveDir: string | null;
  alwaysReceive: boolean;
  theme: "system" | "light" | "dark";
  welcomed: boolean;
  /** Avisar cuando haya una versión nueva de Toolbox. */
  appUpdateCheck: boolean;
}

export interface AppRelease {
  version: string;
  installerName: string;
  installerUrl: string;
  sumsUrl: string;
  size: number;
  notes: string;
}

export type AppUpdateCheck =
  | { result: "upToDate"; version: string }
  | { result: "available"; current: string; release: AppRelease }
  | { result: "offline" }
  | { result: "error"; message: string };

export interface FileInfo {
  path: string;
  name: string;
  size: number | null;
  isFile: boolean;
}

export interface AppInfo {
  version: string;
  dataDir: string;
  downloadsDir: string | null;
}

export type ComponentId = "media" | "images" | "documents" | "download" | "pdf";

export interface ComponentStatus {
  id: ComponentId;
  label: string;
  description: string;
  engines: string[];
  download: number;
  installed: boolean;
}

export interface SetupStatus {
  components: ComponentStatus[];
  installing: boolean;
  firewall: boolean;
}

export interface SetupProgress {
  engine: string;
  phase: "download" | "verify" | "extract" | "done";
  done: number;
  total: number;
  index: number;
  count: number;
}

export interface MediaInfo {
  title: string;
  duration: number | null;
  heights: number[];
}

export interface Choice {
  format: "mp4" | "mp3";
  maxHeight: number | null;
}

export type UpdateOutcome =
  | { result: "upToDate"; version: string }
  | { result: "installed"; from: string; to: string }
  | { result: "hashMismatch"; version: string }
  | { result: "offline" }
  | { result: "disabled" }
  | { result: "error"; message: string };

export interface YtdlpStatus {
  version: string;
  last: UpdateOutcome | null;
  log: { date: string; from: string; to?: string; sha256: string | null; outcome: UpdateOutcome }[];
}

export interface EngineInfo {
  id: string;
  version: string;
  license: string;
  installed: boolean;
}

export type PdfOp =
  | { op: "merge" }
  | { op: "split"; afterPages: string }
  | { op: "extract"; pages: string }
  | { op: "reorder"; order: string }
  | { op: "remove"; pages: string }
  | { op: "rotate"; angle: 90 | 180 | 270 }
  | { op: "compress"; level: number }
  | { op: "repair" }
  | { op: "ocr"; langs: string[] }
  | { op: "watermark"; text: string; opacity: number }
  | { op: "pageNumbers"; position: number; start: number }
  | { op: "redactText"; words: string[] }
  | { op: "redactAreas"; areas: { page: number; x: number; y: number; width: number; height: number }[] }
  | { op: "protect"; password: string }
  | { op: "unprotect"; password: string }
  | { op: "signImage"; image: string; page: number; x: number; y: number; height: number }
  | { op: "signCert"; p12: string; password: string; reason: string }
  | { op: "toImages"; format: "png" | "jpg"; dpi: number }
  | { op: "fromImages" }
  | { op: "toWord" }
  | { op: "toPowerPoint" }
  | { op: "toExcel" }
  | { op: "fromOffice" }
  | { op: "fromHtml" };

export interface Device {
  alias: string;
  deviceModel: string | null;
  deviceType: string | null;
  ip: string;
  port: number;
  fingerprint: string;
  verified: boolean;
  https: boolean;
  fingerprintChanged: boolean;
}

export interface SendStatus {
  running: boolean;
  alias: string;
  fingerprint: string;
  receiveError: string | null;
  multicast: boolean;
  devices: Device[];
}

export interface IncomingRequest {
  id: number;
  alias: string;
  deviceModel: string | null;
  ip: string;
  fingerprint: string;
  verified: boolean;
  fingerprintChanged: boolean;
  files: { id: string; name: string; size: number; fileType: string }[];
  total: number;
}

export const api = {
  convertTargets: (paths: string[]) => invoke<Target[]>("convert_targets", { paths }),
  convertStart: (paths: string[], targetExt: string, outDir: string | null) =>
    invoke<number[]>("convert_start", { paths, targetExt, outDir }),
  jobList: () => invoke<JobView[]>("job_list"),
  jobCancel: (id: number) => invoke<void>("job_cancel", { id }),
  openFolder: (id: number) => invoke<void>("open_folder", { id }),
  settingsGet: () => invoke<Settings>("settings_get"),
  settingsSet: (settings: Settings) => invoke<void>("settings_set", { settings }),
  downloadProbe: (url: string) => invoke<MediaInfo>("download_probe", { url }),
  downloadStart: (url: string, title: string, choice: Choice, outDir: string | null) =>
    invoke<number>("download_start", { url, title, choice, outDir }),
  ytdlpStatus: () => invoke<YtdlpStatus>("ytdlp_status"),
  ytdlpCheckNow: () => invoke<UpdateOutcome>("ytdlp_check_now"),
  appUpdateCheck: () => invoke<AppUpdateCheck>("app_update_check"),
  appUpdateInstall: () => invoke<void>("app_update_install"),
  onAppUpdateProgress: async (cb: (p: { done: number; total: number }) => void) =>
    listen<{ done: number; total: number }>("app-update-progress", (e) => cb(e.payload)),
  engineVersions: () => invoke<EngineInfo[]>("engine_versions"),
  onYtdlpUpdate: async (cb: (o: UpdateOutcome) => void) => listen<UpdateOutcome>("ytdlp-update", (e) => cb(e.payload)),
  pdfStart: (paths: string[], op: PdfOp, outDir: string | null, name: string | null = null) =>
    invoke<number>("pdf_start", { paths, op, outDir, name }),
  pdfMergedName: (paths: string[]) => invoke<string>("pdf_merged_name", { paths }),
  jobReveal: (id: number, index = 0) => invoke<void>("job_reveal", { id, index }),
  jobOpen: (id: number, index = 0) => invoke<void>("job_open", { id, index }),
  jobDismiss: (id: number | null) => invoke<void>("job_dismiss", { id }),
  fileInfo: (paths: string[]) => invoke<FileInfo[]>("file_info", { paths }),
  appInfo: () => invoke<AppInfo>("app_info"),
  openDir: (which: "data" | "output" | "receive") => invoke<void>("open_dir", { which }),
  setupStatus: () => invoke<SetupStatus>("setup_status"),
  setupInstall: (components: ComponentId[]) => invoke<number>("setup_install", { components }),
  setupCancel: () => invoke<void>("setup_cancel"),
  onSetupProgress: async (cb: (p: SetupProgress) => void) => listen<SetupProgress>("setup-progress", (e) => cb(e.payload)),
  firewallApply: () => invoke<boolean>("firewall_apply"),
  readPdf: async (path: string) => new Uint8Array(await invoke<ArrayBuffer>("read_pdf", { path })),
  pickFilesOf: async (name: string, extensions: string[], multiple = true) => {
    const r = await open({ multiple, directory: false, filters: [{ name, extensions }] });
    return r ? (Array.isArray(r) ? r : [r]) : [];
  },
  sendStatus: () => invoke<SendStatus>("send_status"),
  sendActivate: (open: boolean) => invoke<void>("send_activate", { open }),
  sendScan: () => invoke<void>("send_scan"),
  sendAddIp: (ip: string) => invoke<Device>("send_add_ip", { ip }),
  sendFiles: (fingerprint: string, paths: string[]) => invoke<number>("send_files", { fingerprint, paths }),
  sendAnswer: (id: number, accept: boolean, fileIds: string[]) => invoke<void>("send_answer", { id, accept, fileIds }),
  sendReveal: (path: string) => invoke<void>("send_reveal", { path }),
  onSendDevices: async (cb: (d: Device[]) => void) => listen<Device[]>("send-devices", (e) => cb(e.payload)),
  onSendIncoming: async (cb: (r: IncomingRequest) => void) => listen<IncomingRequest>("send-incoming", (e) => cb(e.payload)),
  onSendReceived: async (cb: (path: string) => void) => listen<string>("send-received", (e) => cb(e.payload)),
  utilitiesStatus: () => invoke<{ commit: string | null; preparing: boolean }>("utilities_status"),
  utilitiesOpen: (path: string | null = null) => invoke<void>("utilities_open", { path }),
  onJobChanged: async (cb: (job: JobView) => void) => listen<JobView>("job-changed", (e) => cb(e.payload)),
  onFileDrop: async (cb: (paths: string[]) => void, hover?: (over: boolean) => void) =>
    getCurrentWebview().onDragDropEvent((e) => {
      if (e.payload.type === "drop") {
        hover?.(false);
        cb(e.payload.paths);
      } else if (e.payload.type === "leave") hover?.(false);
      else hover?.(true);
    }),
  pickFiles: async (filters?: { name: string; extensions: string[] }[], multiple = true) => {
    const r = await open({ multiple, directory: false, filters });
    return r ? (Array.isArray(r) ? r : [r]) : [];
  },
  pickFolder: async () => {
    const r = await open({ directory: true, multiple: false });
    return typeof r === "string" ? r : null;
  },
};
