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
  expect(h.current!.fake.settingsSet).toHaveBeenCalledWith({ outputDir: null, ytdlpAutoUpdate: false, deviceAlias: "PC", receiveDir: null, alwaysReceive: false });
});

test("elegir carpeta de salida la guarda", async () => {
  h.current!.fake.pickFolder.mockResolvedValueOnce("D:\\Salidas");
  render(<Settings />);
  // La primera es la de resultados; la segunda, la de Enviar.
  await userEvent.click((await screen.findAllByRole("button", { name: "Cambiar carpeta" }))[0]);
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

test("Enviar: nombre del equipo y recibir siempre se guardan", async () => {
  render(<Settings />);
  const always = await screen.findByRole("checkbox", { name: /Recibir aunque la pestaña Enviar esté cerrada/ });
  expect(always).not.toBeChecked();
  await userEvent.click(always);
  expect(h.current!.fake.settingsSet).toHaveBeenLastCalledWith(expect.objectContaining({ alwaysReceive: true }));
  const name = screen.getByLabelText("Nombre de este PC en LocalSend");
  await userEvent.clear(name);
  await userEvent.type(name, "Portátil");
  await userEvent.tab();
  expect(h.current!.fake.settingsSet).toHaveBeenLastCalledWith(expect.objectContaining({ deviceAlias: "Portátil" }));
});
