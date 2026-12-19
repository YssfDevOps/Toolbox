import { screen } from "@testing-library/react";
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

import Download from "./Download";

beforeEach(() => {
  h.current = makeApi();
});

async function search(url: string) {
  await userEvent.type(await screen.findByLabelText("Enlace del vídeo o del audio"), url);
  await userEvent.click(screen.getByRole("button", { name: "Buscar" }));
}

test("avisa del uso personal y de que no se elude ninguna protección", async () => {
  renderInStore(<Download />);
  expect(await screen.findByText(/uso personal/)).toBeInTheDocument();
  expect(screen.getByText(/DRM/)).toBeInTheDocument();
});

test("un texto que no es un enlace web no llega al backend", async () => {
  renderInStore(<Download />);
  await search("file:///C:/secreto.mp4");
  expect(h.current!.fake.downloadProbe).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent(/http:\/\/ o https:\/\//);
});

test("busca, elige vídeo a 720p y lo guarda en Descargas", async () => {
  renderInStore(<Download />);
  await search("https://example.org/v");
  expect(await screen.findByText("Vídeo", { selector: ".media-title" })).toBeInTheDocument();
  expect(screen.getByText("Guardar en Descargas")).toBeInTheDocument();
  expect(screen.getByText("C:\\Users\\Ana\\Downloads")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /^720/ }));
  await userEvent.click(screen.getByRole("button", { name: "Descargar vídeo" }));
  expect(h.current!.fake.downloadStart).toHaveBeenCalledWith("https://example.org/v", "Vídeo", { format: "mp4", maxHeight: 720 }, null);
});

test("solo audio no pide calidad de vídeo", async () => {
  renderInStore(<Download />);
  await search("https://example.org/v");
  await screen.findByText("Vídeo", { selector: ".media-title" });
  await userEvent.click(screen.getByRole("radio", { name: /Solo audio/ }));
  expect(screen.queryByRole("heading", { name: "Calidad" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Descargar audio" }));
  expect(h.current!.fake.downloadStart).toHaveBeenCalledWith("https://example.org/v", "Vídeo", { format: "mp3", maxHeight: null }, null);
});

test("un error de consulta se muestra tal cual", async () => {
  h.current!.fake.downloadProbe.mockRejectedValueOnce("Este contenido está protegido con DRM y no se puede descargar.");
  renderInStore(<Download />);
  await search("https://example.org/v");
  expect(await screen.findByText("Este contenido está protegido con DRM y no se puede descargar.")).toBeInTheDocument();
});

test("sin el componente de descargas ofrece instalarlo", async () => {
  h.current!.fake.setupStatus.mockResolvedValue(setupOf(["download"]));
  renderInStore(<Download />);
  expect(await screen.findByText("Falta un componente: Descargas")).toBeInTheDocument();
  expect(screen.queryByLabelText("Enlace del vídeo o del audio")).not.toBeInTheDocument();
});

test("al pegar un enlace en la caja vacía busca sin pulsar nada", async () => {
  renderInStore(<Download />);
  const box = await screen.findByLabelText("Enlace del vídeo o del audio");
  await userEvent.click(box);
  await userEvent.paste("https://example.org/v");
  expect(h.current!.fake.downloadProbe).toHaveBeenCalledWith("https://example.org/v");
  expect(box).toHaveValue("https://example.org/v");
});

test("pegar algo que no es un enlace solo lo escribe", async () => {
  renderInStore(<Download />);
  await userEvent.click(await screen.findByLabelText("Enlace del vídeo o del audio"));
  await userEvent.paste("hola");
  expect(h.current!.fake.downloadProbe).not.toHaveBeenCalled();
});
