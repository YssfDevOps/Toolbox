// Doble de `api` para las pruebas: cada función es un vi.fn() con una respuesta neutra.
import { vi } from "vitest";
import type { Device, IncomingRequest, JobView, SendStatus, UpdateOutcome } from "./api";

export function makeApi() {
  let jobListener: ((j: JobView) => void) | null = null;
  let updateListener: ((o: UpdateOutcome) => void) | null = null;
  let devicesListener: ((d: Device[]) => void) | null = null;
  let incomingListener: ((r: IncomingRequest) => void) | null = null;
  let receivedListener: ((p: string) => void) | null = null;
  const fake = {
    convertTargets: vi.fn(async () => [] as never[]),
    convertStart: vi.fn(async () => [1]),
    jobList: vi.fn(async () => [] as JobView[]),
    jobCancel: vi.fn(async () => {}),
    openFolder: vi.fn(async () => {}),
    settingsGet: vi.fn(async () => ({ outputDir: null, ytdlpAutoUpdate: true, deviceAlias: "PC", receiveDir: null, alwaysReceive: false })),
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
    sendStatus: vi.fn(
      async (): Promise<SendStatus> => ({ running: true, alias: "PC", fingerprint: "ab".repeat(32), receiveError: null, multicast: true, devices: [] }),
    ),
    sendActivate: vi.fn(async () => {}),
    utilitiesStatus: vi.fn(async () => ({ commit: "24202e246a3bf329010ad590ae30c0d413a8446b" as string | null })),
    utilitiesOpen: vi.fn(async () => {}),
    sendScan: vi.fn(async () => {}),
    sendAddIp: vi.fn(async () => ({}) as Device),
    sendFiles: vi.fn(async () => 1),
    sendAnswer: vi.fn(async () => {}),
    sendReveal: vi.fn(async () => {}),
    onSendDevices: vi.fn(async (cb: (d: Device[]) => void) => {
      devicesListener = cb;
      return () => {};
    }),
    onSendIncoming: vi.fn(async (cb: (r: IncomingRequest) => void) => {
      incomingListener = cb;
      return () => {};
    }),
    onSendReceived: vi.fn(async (cb: (p: string) => void) => {
      receivedListener = cb;
      return () => {};
    }),
  };
  return {
    fake,
    emitJob: (j: JobView) => jobListener?.(j),
    emitUpdate: (o: UpdateOutcome) => updateListener?.(o),
    emitDevices: (d: Device[]) => devicesListener?.(d),
    emitIncoming: (r: IncomingRequest) => incomingListener?.(r),
    emitReceived: (p: string) => receivedListener?.(p),
  };
}
