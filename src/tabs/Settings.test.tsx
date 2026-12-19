import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { makeApi, setupOf, SETTINGS } from "../test-api";
import { renderInStore } from "../test-utils";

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
  renderInStore(<Settings />);
  const sw = await screen.findByRole("checkbox", { name: "Actualizar yt-dlp automáticamente" });
  expect(sw).toBeChecked();
  await userEvent.click(sw);
  expect(h.current!.fake.settingsSet).toHaveBeenCalledWith({ ...SETTINGS, ytdlpAutoUpdate: false });
});

test("elegir la carpeta de resultados la guarda y la muestra", async () => {
  h.current!.fake.pickFolder.mockResolvedValueOnce("D:\\Salidas");
  renderInStore(<Settings />);
  expect(await screen.findByText(/Junto al archivo original/)).toBeInTheDocument();
  await userEvent.click(screen.getAllByRole("button", { name: "Elegir carpeta" })[0]);
  await waitFor(() => expect(h.current!.fake.settingsSet).toHaveBeenCalledWith(expect.objectContaining({ outputDir: "D:\\Salidas" })));
  expect(screen.getByText("D:\\Salidas")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /Junto al original/ }));
  expect(h.current!.fake.settingsSet).toHaveBeenLastCalledWith(expect.objectContaining({ outputDir: null }));
});

test("la carpeta de datos se puede abrir", async () => {
  renderInStore(<Settings />);
  expect(await screen.findByText("C:\\Datos\\Toolbox")).toBeInTheDocument();
  const row = screen.getByText("Datos de la app").closest(".setting") as HTMLElement;
  await userEvent.click(within(row).getByRole("button", { name: /Abrir/ }));
  expect(h.current!.fake.openDir).toHaveBeenCalledWith("data");
});

test("instala lo que falta con un botón", async () => {
  h.current!.fake.setupStatus.mockResolvedValue(setupOf(["documents", "pdf"]));
  renderInStore(<Settings />);
  expect(await screen.findByText("Faltan 2 componentes")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Instalar lo que falta" }));
  expect(h.current!.fake.setupInstall).toHaveBeenCalledWith(["documents", "pdf"]);
});

test("activar la protección de red llama al cortafuegos", async () => {
  h.current!.fake.setupStatus.mockResolvedValue(setupOf([], false));
  h.current!.fake.firewallApply.mockImplementation(async () => {
    h.current!.fake.setupStatus.mockResolvedValue(setupOf([], true));
    return true;
  });
  renderInStore(<Settings />);
  await userEvent.click(await screen.findByRole("button", { name: "Activar" }));
  expect(h.current!.fake.firewallApply).toHaveBeenCalled();
  expect(await screen.findByText("Componentes sin acceso a internet")).toBeInTheDocument();
});

test("el tema se cambia y se guarda", async () => {
  renderInStore(<Settings />);
  const group = await screen.findByRole("group", { name: "Tema" });
  await userEvent.click(within(group).getByRole("button", { name: /Oscuro/ }));
  expect(h.current!.fake.settingsSet).toHaveBeenLastCalledWith(expect.objectContaining({ theme: "dark" }));
  expect(document.documentElement.dataset.theme).toBe("dark");
});

test("muestra versiones de los programas y el registro de actualizaciones", async () => {
  h.current!.fake.ytdlpStatus.mockResolvedValue({
    version: "2026.12.20",
    last: null,
    log: [{ date: "2026-12-20T10:00:00Z", from: "2026.12.06", to: "2026.12.20", sha256: "ab", outcome: { result: "installed", from: "2026.12.06", to: "2026.12.20" } }],
  } as never);
  renderInStore(<Settings />);
  expect(await screen.findByText("9.1")).toBeInTheDocument();
  expect(await screen.findByText(/Actualizado de 2026.12.06 a 2026.12.20/)).toBeInTheDocument();
});

test("buscar ahora muestra el resultado", async () => {
  renderInStore(<Settings />);
  await userEvent.click(await screen.findByRole("button", { name: "Buscar actualización" }));
  expect(await screen.findByText(/Ya tienes la última versión/)).toBeInTheDocument();
});

test("Enviar: nombre del equipo y recibir siempre se guardan", async () => {
  renderInStore(<Settings />);
  const always = await screen.findByRole("checkbox", { name: "Recibir aunque Enviar esté cerrada" });
  expect(always).not.toBeChecked();
  await userEvent.click(always);
  expect(h.current!.fake.settingsSet).toHaveBeenLastCalledWith(expect.objectContaining({ alwaysReceive: true }));
  const name = screen.getByLabelText("Nombre de este PC");
  await userEvent.clear(name);
  await userEvent.type(name, "Portátil");
  await userEvent.tab();
  expect(h.current!.fake.settingsSet).toHaveBeenLastCalledWith(expect.objectContaining({ deviceAlias: "Portátil" }));
});

test("una versión nueva de Toolbox se instala encima desde Ajustes", async () => {
  h.current!.fake.appUpdateCheck.mockResolvedValue({
    result: "available",
    current: "0.3.0",
    release: { version: "0.4.0", installerName: "Toolbox-0.4.0-Windows-x64-setup.exe", installerUrl: "", sumsUrl: "", size: 60_000_000, notes: "Mejoras" },
  });
  renderInStore(<Settings />);
  await userEvent.click(await screen.findByRole("button", { name: "Buscar actualizaciones" }));
  const card = await screen.findByRole("region", { name: "Versión nueva disponible" });
  expect(within(card).getByText("Toolbox 0.4.0 está disponible")).toBeInTheDocument();
  expect(within(card).getByText(/se conservan: no hay que volver a descargarlos/)).toBeInTheDocument();
  await userEvent.click(within(card).getByRole("button", { name: /Actualizar ahora/ }));
  expect(h.current!.fake.appUpdateInstall).toHaveBeenCalled();
});

test("si la instalación de la versión nueva falla, se explica y se puede reintentar", async () => {
  h.current!.fake.appUpdateCheck.mockResolvedValue({
    result: "available",
    current: "0.3.0",
    release: { version: "0.4.0", installerName: "x.exe", installerUrl: "", sumsUrl: "", size: 0, notes: "" },
  });
  h.current!.fake.appUpdateInstall.mockRejectedValueOnce("El instalador descargado no coincide con su huella SHA-256 oficial.");
  renderInStore(<Settings />);
  await userEvent.click(await screen.findByRole("button", { name: "Buscar actualizaciones" }));
  await userEvent.click(await screen.findByRole("button", { name: /Actualizar ahora/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/no coincide con su huella/);
  expect(screen.getByRole("button", { name: /Actualizar ahora/ })).toBeEnabled();
});

test("ya al día: lo dice al comprobar", async () => {
  renderInStore(<Settings />);
  await userEvent.click(await screen.findByRole("button", { name: "Buscar actualizaciones" }));
  expect(await screen.findByText("Tienes la última versión.")).toBeInTheDocument();
});

test("el aviso de versiones nuevas se puede apagar", async () => {
  renderInStore(<Settings />);
  await userEvent.click(await screen.findByRole("checkbox", { name: "Avisar de versiones nuevas de Toolbox" }));
  expect(h.current!.fake.settingsSet).toHaveBeenCalledWith(expect.objectContaining({ appUpdateCheck: true }));
});
