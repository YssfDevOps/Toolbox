// Doble de `api` para las pruebas: cada función es un vi.fn() con una respuesta neutra.
import { vi } from "vitest";
import type { JobView } from "./api";

export function makeApi() {
  let jobListener: ((j: JobView) => void) | null = null;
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
    onFileDrop: vi.fn(async () => () => {}),
    pickFiles: vi.fn(async () => [] as string[]),
    pickFolder: vi.fn(async () => null as string | null),
  };
  return { fake, emitJob: (j: JobView) => jobListener?.(j) };
}
