import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { makeApi } from "../test-api";

const h = vi.hoisted(() => ({ current: null as ReturnType<typeof makeApi> | null }));
vi.mock("../api", () => ({
  get api() {
    return h.current!.fake;
  },
}));

import Download from "./Download";

beforeEach(() => {
  h.current = makeApi();
});

test("avisa del uso personal y de que no se elude ninguna protección", () => {
  render(<Download />);
  expect(screen.getByText(/uso personal/)).toBeInTheDocument();
  expect(screen.getByText(/DRM/)).toBeInTheDocument();
});

test("un texto que no es un enlace web no llega al backend", async () => {
  render(<Download />);
  await userEvent.type(screen.getByLabelText("Enlace"), "file:///C:/secreto.mp4");
  await userEvent.click(screen.getByRole("button", { name: "Consultar" }));
  expect(h.current!.fake.downloadProbe).not.toHaveBeenCalled();
  expect(screen.getByText(/http:\/\/ o https:\/\//)).toBeInTheDocument();
});

test("consulta, elige MP4 a 720p y descarga", async () => {
  render(<Download />);
  await userEvent.type(screen.getByLabelText("Enlace"), "https://example.org/v");
  await userEvent.click(screen.getByRole("button", { name: "Consultar" }));
  expect(await screen.findByText("Vídeo")).toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText("Calidad"), "720");
  await userEvent.click(screen.getByRole("button", { name: "Descargar MP4" }));
  expect(h.current!.fake.downloadStart).toHaveBeenCalledWith("https://example.org/v", "Vídeo", { format: "mp4", maxHeight: 720 }, null);
});

test("MP3 no pide calidad de vídeo", async () => {
  render(<Download />);
  await userEvent.type(screen.getByLabelText("Enlace"), "https://example.org/v");
  await userEvent.click(screen.getByRole("button", { name: "Consultar" }));
  await screen.findByText("Vídeo");
  await userEvent.click(screen.getByRole("radio", { name: "Solo audio (MP3)" }));
  expect(screen.queryByLabelText("Calidad")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Descargar MP3" }));
  expect(h.current!.fake.downloadStart).toHaveBeenCalledWith("https://example.org/v", "Vídeo", { format: "mp3", maxHeight: null }, null);
});

test("un error de consulta se muestra tal cual", async () => {
  h.current!.fake.downloadProbe.mockRejectedValueOnce("Este contenido está protegido con DRM y no se puede descargar.");
  render(<Download />);
  await userEvent.type(screen.getByLabelText("Enlace"), "https://example.org/v");
  await userEvent.click(screen.getByRole("button", { name: "Consultar" }));
  expect(await screen.findByText("Este contenido está protegido con DRM y no se puede descargar.")).toBeInTheDocument();
});
