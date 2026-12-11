// Doble de `api` para las pruebas: cada función es un vi.fn() con una respuesta neutra.
import { vi } from "vitest";
import type { JobView, UpdateOutcome } from "./api";

export function makeApi() {
  let jobListener: ((j: JobView) => void) | null = null;
  let updateListener: ((o: UpdateOutcome) => void) | null = null;
  const fake = {
    convertTargets: vi.fn(async () => [] as never[]),
    convertStart: vi.fn(async () => [1]),
    jobList: vi.fn(async () => [] as JobView[]),
    jobCancel: vi.fn(async () => {}),
    openFolder: vi.fn(async () => {}),
    settingsGet: vi.fn(async () => ({ outputDir: null, ytdlpAutoUpdate: true, deviceAlias: "PC" })),
    settingsSet: vi.fn(async () => {}),
    onJobChanged: vi.fn(async (cb: (j: JobView) => void) => {
      jobListener = cb;
      return () => {};
    }),
    downloadProbe: vi.fn(async () => ({ title: "Vídeo", duration: 60, heights: [1080, 720, 480] })),
    downloadStart: vi.fn(async () => 1),
    ytdlpStatus: vi.fn(async () => ({ version: "2026.12.06", last: null, log: [] as never[] })),
    ytdlpCheckNow: vi.fn(async () => ({ result: "upToDate", version: "2026.12.06" }) as UpdateOutcome),
    engineVersions: vi.fn(async () => [{ id: "ffmpeg", version: "9.1", license: "GPL-3.0", installed: true }]),
    onYtdlpUpdate: vi.fn(async (cb: (o: UpdateOutcome) => void) => {
      updateListener = cb;
      return () => {};
    }),
    pdfStart: vi.fn(async () => 1),
    readPdf: vi.fn(async () => new Uint8Array([37, 80, 68, 70])),
    pickFilesOf: vi.fn(async () => [] as string[]),
    onFileDrop: vi.fn(async () => () => {}),
    pickFiles: vi.fn(async () => [] as string[]),
    pickFolder: vi.fn(async () => null as string | null),
  };
  return { fake, emitJob: (j: JobView) => jobListener?.(j), emitUpdate: (o: UpdateOutcome) => updateListener?.(o) };
}
