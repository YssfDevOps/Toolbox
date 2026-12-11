import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { makeApi } from "../test-api";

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

async function choose(paths: string[]) {
  h.current!.fake.pickFiles.mockResolvedValueOnce(paths);
  await userEvent.click(screen.getByRole("button", { name: "Elegir archivos" }));
}

test("varios archivos muestran solo los destinos comunes", async () => {
  h.current!.fake.convertTargets.mockResolvedValue([
    { ext: "mp3", engine: "ffmpeg", label: "Audio MP3" },
    { ext: "wav", engine: "ffmpeg", label: "Audio WAV" },
  ] as never);
  render(<Convert />);
  await choose(["C:\\a\\uno.mp4", "C:\\a\\dos.wav"]);
  expect(h.current!.fake.convertTargets).toHaveBeenCalledWith(["C:\\a\\uno.mp4", "C:\\a\\dos.wav"]);
  expect(await screen.findByRole("button", { name: "Audio MP3" })).toBeInTheDocument();
  expect(screen.getByText("uno.mp4")).toBeInTheDocument();
});

test("si no hay destino común lo explica", async () => {
  render(<Convert />);
  await choose(["C:\\a\\uno.mp4", "C:\\a\\carta.docx"]);
  expect(await screen.findByText(/no tienen ningún formato de salida en común/)).toBeInTheDocument();
});

test("convertir manda los archivos, el formato y la carpeta", async () => {
  h.current!.fake.convertTargets.mockResolvedValue([{ ext: "mp3", engine: "ffmpeg", label: "Audio MP3" }] as never);
  render(<Convert />);
  await choose(["C:\\a\\uno.mp4"]);
  await userEvent.click(await screen.findByRole("button", { name: "Audio MP3" }));
  await userEvent.click(screen.getByRole("button", { name: "Convertir a MP3" }));
  expect(h.current!.fake.convertStart).toHaveBeenCalledWith(["C:\\a\\uno.mp4"], "mp3", null);
});

test("un trabajo en curso ofrece Cancelar; uno terminado, Abrir carpeta; uno fallido, su error", async () => {
  render(<Convert />);
  await waitFor(() => expect(h.current!.fake.onJobChanged).toHaveBeenCalled());
  act(() => {
    h.current!.emitJob({ kind: "convert", id: 1, title: "a.mp4 → MP3", state: "running", progress: 0.4, outputs: [], error: null });
    h.current!.emitJob({ kind: "convert", id: 2, title: "b.mp4 → MP3", state: "done", progress: 1, outputs: ["C:\\b.mp3"], error: null });
    h.current!.emitJob({ kind: "convert", id: 3, title: "c.mp4 → MP3", state: "failed", progress: null, outputs: [], error: "Este archivo no tiene audio." });
  });
  await userEvent.click(screen.getByRole("button", { name: "Cancelar a.mp4 → MP3" }));
  expect(h.current!.fake.jobCancel).toHaveBeenCalledWith(1);
  await userEvent.click(screen.getByRole("button", { name: "Abrir carpeta de b.mp4 → MP3" }));
  expect(h.current!.fake.openFolder).toHaveBeenCalledWith(2);
  expect(screen.getByText("Este archivo no tiene audio.")).toBeInTheDocument();
  expect(screen.getByRole("progressbar", { name: "a.mp4 → MP3" })).toHaveAttribute("aria-valuenow", "40");
});
