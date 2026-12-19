import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { makeApi, setupOf } from "../test-api";
import { renderInStore } from "../test-utils";

const h = vi.hoisted(() => ({ current: null as ReturnType<typeof makeApi> | null }));
vi.mock("../api", () => ({
  get api() {
    return h.current!.fake;
  },
}));

import Convert from "./Convert";

beforeEach(() => {
  h.current = makeApi();
});

const MP3 = { ext: "mp3", engine: "ffmpeg", label: "MP3" } as const;

async function pick(paths: string[]) {
  h.current!.fake.pickFiles.mockResolvedValueOnce(paths);
  const empty = screen.queryByRole("button", { name: /Suelta aquí lo que quieras convertir/ });
  await userEvent.click(empty ?? screen.getByRole("button", { name: "Añadir más" }));
}

test("elegir más archivos los añade a los que ya había, sin repetir", async () => {
  renderInStore(<Convert />);
  await pick(["C:\\a\\uno.mp4"]);
  await pick(["C:\\a\\dos.mp4", "C:\\a\\UNO.mp4"]);
  const list = screen.getByRole("list", { name: "Archivos elegidos" });
  expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
    expect.stringContaining("uno.mp4"),
    expect.stringContaining("dos.mp4"),
  ]);
  expect(h.current!.fake.convertTargets).toHaveBeenLastCalledWith(["C:\\a\\uno.mp4", "C:\\a\\dos.mp4"]);
});

test("lo que se suelta en la ventana también se acumula", async () => {
  renderInStore(<Convert />);
  await waitFor(() => expect(h.current!.fake.onFileDrop).toHaveBeenCalled());
  act(() => void h.current!.drop(["C:\\x.png"]));
  act(() => void h.current!.drop(["C:\\y.png"]));
  expect(screen.getByText("x.png")).toBeInTheDocument();
  expect(screen.getByText("y.png")).toBeInTheDocument();
});

test("quitar un archivo deja los demás", async () => {
  renderInStore(<Convert />);
  await pick(["C:\\a\\uno.mp4", "C:\\a\\dos.mp4"]);
  await userEvent.click(screen.getByRole("button", { name: "Quitar uno.mp4" }));
  expect(screen.queryByText("uno.mp4")).not.toBeInTheDocument();
  expect(screen.getByText("dos.mp4")).toBeInTheDocument();
});

test("si no hay destino común lo explica", async () => {
  renderInStore(<Convert />);
  await pick(["C:\\a\\uno.mp4", "C:\\a\\carta.docx"]);
  expect(await screen.findByText(/no tienen ningún formato de destino en común/)).toBeInTheDocument();
});

test("convertir manda los archivos, el formato y la carpeta elegida, y vacía la bandeja", async () => {
  h.current!.fake.convertTargets.mockResolvedValue([MP3] as never);
  h.current!.fake.pickFolder.mockResolvedValueOnce("D:\\Salida");
  renderInStore(<Convert />);
  await pick(["C:\\a\\uno.mp4"]);
  await userEvent.click(await screen.findByRole("button", { name: "MP3" }));
  expect(screen.getByText("Guardar junto al original")).toBeInTheDocument();
  expect(screen.getByText("C:\\a")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Cambiar" }));
  expect(screen.getByText("D:\\Salida")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Convertir a MP3" }));
  expect(h.current!.fake.convertStart).toHaveBeenCalledWith(["C:\\a\\uno.mp4"], "mp3", "D:\\Salida");
  expect(await screen.findByRole("button", { name: /Suelta aquí/ })).toBeInTheDocument();
});

test("sin el componente necesario ofrece instalarlo en lugar de convertir", async () => {
  h.current!.fake.setupStatus.mockResolvedValue(setupOf(["media"]));
  h.current!.fake.convertTargets.mockResolvedValue([MP3] as never);
  renderInStore(<Convert />);
  await pick(["C:\\a\\uno.mp4"]);
  await userEvent.click(await screen.findByRole("button", { name: "MP3" }));
  expect(screen.getByText("Falta un componente: Vídeo y audio")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Convertir a MP3" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Instalar ahora" }));
  expect(h.current!.fake.setupInstall).toHaveBeenCalledWith(["media"]);
});

test("los resultados ofrecen Cancelar, Abrir, Mostrar y quitar de la lista", async () => {
  renderInStore(<Convert />);
  await waitFor(() => expect(h.current!.fake.onJobChanged).toHaveBeenCalled());
  act(() => {
    h.current!.emitJob({ kind: "convert", id: 1, title: "a.mp4 → MP3", state: "running", progress: 0.4, outputs: [], error: null });
    h.current!.emitJob({ kind: "convert", id: 2, title: "b.mp4 → MP3", state: "done", progress: 1, outputs: ["C:\\b.mp3"], error: null });
    h.current!.emitJob({ kind: "convert", id: 3, title: "c.mp4 → MP3", state: "failed", progress: null, outputs: [], error: "Este archivo no tiene audio." });
  });
  expect(screen.getByRole("progressbar", { name: "a.mp4 → MP3" })).toHaveAttribute("aria-valuenow", "40");
  await userEvent.click(screen.getByRole("button", { name: "Cancelar a.mp4 → MP3" }));
  expect(h.current!.fake.jobCancel).toHaveBeenCalledWith(1);
  await userEvent.click(screen.getByRole("button", { name: "Abrir b.mp3" }));
  expect(h.current!.fake.jobOpen).toHaveBeenCalledWith(2, 0);
  await userEvent.click(screen.getByRole("button", { name: "Mostrar en la carpeta: b.mp4 → MP3" }));
  expect(h.current!.fake.jobReveal).toHaveBeenCalledWith(2, 0);
  expect(screen.getByText("Este archivo no tiene audio.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Quitar de la lista: c.mp4 → MP3" }));
  expect(screen.queryByText("Este archivo no tiene audio.")).not.toBeInTheDocument();
  expect(h.current!.fake.jobDismiss).toHaveBeenCalledWith(3);
});

test("un ejemplo de «Lo más habitual» abre el selector con ese formato y deja marcado el destino", async () => {
  const MP4 = { ext: "mp4", engine: "ffmpeg", label: "Vídeo MP4" } as const;
  h.current!.fake.convertTargets.mockResolvedValue([MP4, MP3] as never[]);
  h.current!.fake.pickFiles.mockResolvedValueOnce(["C:\\a\\clip.mov"]);
  renderInStore(<Convert />);
  await userEvent.click(screen.getByRole("button", { name: /Vídeos del iPhone/ }));
  expect(h.current!.fake.pickFiles).toHaveBeenCalledWith([{ name: "MOV", extensions: ["mov"] }], true);
  expect(await screen.findByRole("button", { name: "Vídeo MP4" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Convertir a MP4" })).toBeEnabled();
});

test("cancelar el selector de un ejemplo no cambia nada", async () => {
  renderInStore(<Convert />);
  await userEvent.click(screen.getByRole("button", { name: /Word a PDF/ }));
  expect(screen.getByRole("button", { name: /Suelta aquí lo que quieras convertir/ })).toBeInTheDocument();
  expect(h.current!.fake.convertTargets).not.toHaveBeenCalled();
});
