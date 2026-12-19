import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { makeApi, setupOf, SETTINGS } from "./test-api";

const h = vi.hoisted(() => ({ current: null as ReturnType<typeof makeApi> | null }));
vi.mock("./api", () => ({
  get api() {
    return h.current!.fake;
  },
}));
import App from "./App";

beforeEach(() => {
  h.current = makeApi();
});

test("muestra las seis secciones en orden", async () => {
  render(<App />);
  expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Convertir", "Descargar", "PDF", "Enviar", "Utilidades", "Ajustes"]);
  await waitFor(() => expect(h.current!.fake.settingsGet).toHaveBeenCalled());
});

test("las flechas cambian de sección y dan la vuelta", async () => {
  render(<App />);
  screen.getByRole("tab", { name: "Convertir" }).focus();
  await userEvent.keyboard("{ArrowDown}");
  expect(screen.getByRole("tab", { name: "Descargar" })).toHaveAttribute("aria-selected", "true");
  await userEvent.keyboard("{ArrowUp}{ArrowUp}");
  expect(screen.getByRole("tab", { name: "Ajustes" })).toHaveFocus();
});

test("lo elegido en una sección sigue ahí al volver", async () => {
  h.current!.fake.pickFiles.mockResolvedValueOnce(["C:\\a\\uno.mp4"]);
  render(<App />);
  await userEvent.click(screen.getByRole("button", { name: /Suelta aquí lo que quieras convertir/ }));
  expect(screen.getByText("uno.mp4")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("tab", { name: "PDF" }));
  await userEvent.click(screen.getByRole("tab", { name: "Convertir" }));
  expect(screen.getByText("uno.mp4")).toBeInTheDocument();
});

test("solo la sección a la vista recibe lo que se suelta", async () => {
  render(<App />);
  await userEvent.click(screen.getByRole("tab", { name: "PDF" }));
  await userEvent.click(await screen.findByRole("button", { name: /^Unir/ }));
  act(() => void h.current!.drop(["C:\\a.pdf"]));
  expect(screen.getByText("a.pdf")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("tab", { name: "Convertir" }));
  expect(screen.queryByRole("list", { name: "Archivos elegidos" })).not.toBeInTheDocument();
});

test("Enviar se activa al abrirla y se apaga al salir", async () => {
  render(<App />);
  await userEvent.click(screen.getByRole("tab", { name: "Enviar" }));
  expect(screen.getByRole("heading", { level: 1, name: "Enviar al móvil" })).toBeInTheDocument();
  await waitFor(() => expect(h.current!.fake.sendActivate).toHaveBeenCalledWith(true));
  await userEvent.click(screen.getByRole("tab", { name: "Convertir" }));
  expect(h.current!.fake.sendActivate).toHaveBeenLastCalledWith(false);
});

test("un trabajo terminado avisa, y Actividad lo lista con sus acciones", async () => {
  render(<App />);
  await waitFor(() => expect(h.current!.fake.onJobChanged).toHaveBeenCalled());
  act(() => h.current!.emitJob({ kind: "pdf", id: 4, title: "Unir a.pdf y b.pdf", state: "running", progress: null, outputs: [], error: null }));
  expect(screen.getByRole("button", { name: "Actividad, 1 en curso" })).toBeInTheDocument();
  act(() => h.current!.emitJob({ kind: "pdf", id: 4, title: "Unir a.pdf y b.pdf", state: "done", progress: 1, outputs: ["C:\\a + b.pdf"], error: null }));
  expect(await screen.findByText("Listo")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Actividad" }));
  const drawer = screen.getByRole("dialog", { name: "Actividad" });
  await userEvent.click(within(drawer).getByRole("button", { name: "Mostrar en la carpeta: Unir a.pdf y b.pdf" }));
  expect(h.current!.fake.jobReveal).toHaveBeenCalledWith(4, 0);
  await userEvent.click(within(drawer).getByRole("button", { name: "Limpiar terminados" }));
  expect(h.current!.fake.jobDismiss).toHaveBeenCalledWith(null);
  expect(within(drawer).queryByText("Unir a.pdf y b.pdf")).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("dialog", { name: "Actividad" })).not.toBeInTheDocument();
});

test("la primera vez da la bienvenida e instala lo elegido", async () => {
  h.current!.fake.settingsGet.mockResolvedValue({ ...SETTINGS, welcomed: false });
  h.current!.fake.setupStatus.mockResolvedValue(setupOf(["media", "images", "documents", "download", "pdf"], false));
  render(<App />);
  const dialog = await screen.findByRole("dialog", { name: "Bienvenido a Toolbox" });
  await within(dialog).findAllByText("Vídeo y audio");
  await userEvent.click(within(dialog).getByRole("checkbox", { name: /Documentos/ }));
  h.current!.fake.setupInstall.mockImplementation(async () => {
    h.current!.fake.setupStatus.mockResolvedValue(setupOf(["documents"], false));
    return 1;
  });
  await userEvent.click(within(dialog).getByRole("button", { name: "Instalar" }));
  expect(h.current!.fake.setupInstall).toHaveBeenCalledWith(["media", "images", "download", "pdf"]);
  const fw = await screen.findByRole("dialog", { name: "Un último paso: privacidad" });
  await userEvent.click(within(fw).getByRole("button", { name: "Proteger y empezar" }));
  expect(h.current!.fake.firewallApply).toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(h.current!.fake.settingsSet).toHaveBeenLastCalledWith(expect.objectContaining({ welcomed: true }));
});

test("una actualización con hash incorrecto avisa en toda la app", async () => {
  render(<App />);
  await waitFor(() => expect(h.current!.fake.onYtdlpUpdate).toHaveBeenCalled());
  act(() => void h.current!.emitUpdate({ result: "hashMismatch", version: "2026.12.20" }));
  expect(screen.getByRole("alert")).toHaveTextContent("no coincide con su huella SHA-256");
  await userEvent.click(screen.getByRole("tab", { name: "Ajustes" }));
  expect(screen.getByRole("alert")).toBeInTheDocument();
});

test("al abrir, avisa en la barra lateral si hay una versión nueva y lleva a Ajustes", async () => {
  h.current!.fake.settingsGet.mockResolvedValue({ ...SETTINGS, appUpdateCheck: true });
  h.current!.fake.appUpdateCheck.mockResolvedValue({
    result: "available",
    current: "0.3.0",
    release: { version: "0.4.0", installerName: "x.exe", installerUrl: "", sumsUrl: "", size: 0, notes: "" },
  });
  render(<App />);
  const pill = await screen.findByRole("button", { name: /Versión 0.4.0/ }, { timeout: 6000 });
  await userEvent.click(pill);
  expect(screen.getByRole("tab", { name: "Ajustes" })).toHaveAttribute("aria-selected", "true");
}, 10000);

test("con el aviso apagado no se consulta nada al abrir", async () => {
  render(<App />);
  await waitFor(() => expect(h.current!.fake.settingsGet).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 4300));
  expect(h.current!.fake.appUpdateCheck).not.toHaveBeenCalled();
}, 10000);
