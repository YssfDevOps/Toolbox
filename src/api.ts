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
  engineVersions: () => invoke<EngineInfo[]>("engine_versions"),
  onYtdlpUpdate: async (cb: (o: UpdateOutcome) => void) => listen<UpdateOutcome>("ytdlp-update", (e) => cb(e.payload)),
  onJobChanged: async (cb: (job: JobView) => void) => listen<JobView>("job-changed", (e) => cb(e.payload)),
  onFileDrop: async (cb: (paths: string[]) => void) =>
    getCurrentWebview().onDragDropEvent((e) => {
      if (e.payload.type === "drop") cb(e.payload.paths);
    }),
  pickFiles: async () => {
    const r = await open({ multiple: true, directory: false });
    return r ? (Array.isArray(r) ? r : [r]) : [];
  },
  pickFolder: async () => {
    const r = await open({ directory: true, multiple: false });
    return typeof r === "string" ? r : null;
  },
};
