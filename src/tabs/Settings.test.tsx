import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { makeApi } from "../test-api";

const h = vi.hoisted(() => ({ current: null as ReturnType<typeof makeApi> | null }));
vi.mock("../api", () => ({
  get api() {
    return h.current!.fake;
  },
}));

import Settings from "./Settings";

beforeEach(() => {
  h.current = makeApi();
});

test("apagar la actualización de yt-dlp guarda el ajuste", async () => {
  render(<Settings />);
  const sw = await screen.findByRole("checkbox", { name: /Actualizar yt-dlp automáticamente/ });
  expect(sw).toBeChecked();
  await userEvent.click(sw);
  expect(h.current!.fake.settingsSet).toHaveBeenCalledWith({ outputDir: null, ytdlpAutoUpdate: false, deviceAlias: "PC" });
});

test("elegir carpeta de salida la guarda", async () => {
  h.current!.fake.pickFolder.mockResolvedValueOnce("D:\\Salidas");
  render(<Settings />);
  await userEvent.click(await screen.findByRole("button", { name: "Cambiar carpeta" }));
  await waitFor(() => expect(h.current!.fake.settingsSet).toHaveBeenCalledWith(expect.objectContaining({ outputDir: "D:\\Salidas" })));
});

test("muestra versiones de motores y el registro de actualizaciones", async () => {
  h.current!.fake.ytdlpStatus.mockResolvedValue({
    version: "2026.12.20",
    last: null,
    log: [{ date: "2026-12-20T10:00:00Z", from: "2026.12.06", to: "2026.12.20", sha256: "ab", outcome: { result: "installed", from: "2026.12.06", to: "2026.12.20" } }],
  } as never);
  render(<Settings />);
  expect(await screen.findByText("ffmpeg")).toBeInTheDocument();
  expect(await screen.findByText(/2026.12.06 → 2026.12.20/)).toBeInTheDocument();
});

test("buscar ahora muestra el resultado", async () => {
  render(<Settings />);
  await userEvent.click(await screen.findByRole("button", { name: "Buscar ahora" }));
  expect(await screen.findByText(/Ya tienes la última versión/)).toBeInTheDocument();
});
