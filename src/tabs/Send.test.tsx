import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { Device, IncomingRequest } from "../api";
import { makeApi } from "../test-api";

const h = vi.hoisted(() => ({ current: null as ReturnType<typeof makeApi> | null }));
vi.mock("../api", () => ({
  get api() {
    return h.current!.fake;
  },
}));

import Incoming, { formatFingerprint, formatSize } from "../components/Incoming";
import Send from "./Send";

beforeEach(() => {
  h.current = makeApi();
});

const iphone: Device = {
  alias: "iPhone de Ana",
  deviceModel: "iPhone",
  deviceType: "mobile",
  ip: "192.168.1.40",
  port: 53317,
  fingerprint: "cd".repeat(32),
  verified: true,
  https: true,
  fingerprintChanged: false,
};

const request: IncomingRequest = {
  id: 7,
  alias: "iPhone de Ana",
  deviceModel: "iPhone",
  ip: "192.168.1.40",
  fingerprint: "ef".repeat(32),
  verified: false,
  fingerprintChanged: false,
  files: [
    { id: "a", name: "IMG_0001.HEIC", size: 2_500_000, fileType: "image/heic" },
    { id: "b", name: "vídeo.mov", size: 40_000_000, fileType: "video/quicktime" },
  ],
  total: 42_500_000,
};

test("la solicitud entrante muestra alias, huella, archivos y tamaño", async () => {
  render(<Incoming />);
  await waitFor(() => expect(h.current!.fake.onSendIncoming).toHaveBeenCalled());
  act(() => h.current!.emitIncoming(request));
  const dialog = await screen.findByRole("alertdialog", { name: /iPhone de Ana quiere enviarte 2 archivos/ });
  expect(dialog).toHaveTextContent("IMG_0001.HEIC");
  expect(dialog).toHaveTextContent("vídeo.mov");
  expect(dialog).toHaveTextContent(formatSize(42_500_000));
  expect(dialog).toHaveTextContent(formatFingerprint("ef".repeat(32)));
  expect(dialog).toHaveTextContent("no verificada");
});

test("el foco empieza en Rechazar, y Rechazar no acepta nada", async () => {
  render(<Incoming />);
  await waitFor(() => expect(h.current!.fake.onSendIncoming).toHaveBeenCalled());
  act(() => h.current!.emitIncoming(request));
  const reject = await screen.findByRole("button", { name: "Rechazar" });
  expect(reject).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(h.current!.fake.sendAnswer).toHaveBeenCalledWith(7, false, []);
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
});

test("Aceptar acepta todos los archivos", async () => {
  render(<Incoming />);
  await waitFor(() => expect(h.current!.fake.onSendIncoming).toHaveBeenCalled());
  act(() => h.current!.emitIncoming(request));
  await userEvent.click(await screen.findByRole("button", { name: "Aceptar" }));
  expect(h.current!.fake.sendAnswer).toHaveBeenCalledWith(7, true, ["a", "b"]);
});

test("avisa si la huella de un dispositivo aceptado ha cambiado", async () => {
  render(<Incoming />);
  await waitFor(() => expect(h.current!.fake.onSendIncoming).toHaveBeenCalled());
  act(() => h.current!.emitIncoming({ ...request, fingerprintChanged: true }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/no es la de la última vez/);

  render(<Send />);
  await waitFor(() => expect(h.current!.fake.onSendDevices).toHaveBeenCalled());
  act(() => h.current!.emitDevices([{ ...iphone, fingerprintChanged: true }]));
  expect(await screen.findByText(/ha cambiado desde la última vez/)).toBeInTheDocument();
});

test("la pestaña activa el servicio al abrirse y lo para al cerrarse", async () => {
  const { unmount } = render(<Send />);
  await waitFor(() => expect(h.current!.fake.sendActivate).toHaveBeenCalledWith(true));
  unmount();
  expect(h.current!.fake.sendActivate).toHaveBeenCalledWith(false);
});

test("enviar exige dispositivo y archivos, y manda la huella elegida", async () => {
  h.current!.fake.pickFiles.mockResolvedValue(["C:\\fotos\\a.jpg"]);
  render(<Send />);
  await waitFor(() => expect(h.current!.fake.onSendDevices).toHaveBeenCalled());
  act(() => h.current!.emitDevices([iphone]));
  expect(screen.getByRole("button", { name: "Elige un dispositivo" })).toBeDisabled();
  await userEvent.click(screen.getByRole("radio", { name: /iPhone de Ana/ }));
  await userEvent.click(screen.getByRole("button", { name: "Elegir archivos" }));
  await userEvent.click(await screen.findByRole("button", { name: "Enviar a iPhone de Ana" }));
  expect(h.current!.fake.sendFiles).toHaveBeenCalledWith(iphone.fingerprint, ["C:\\fotos\\a.jpg"]);
});
