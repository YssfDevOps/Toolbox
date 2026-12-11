import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { makeApi } from "./test-api";

const h = vi.hoisted(() => ({ current: null as ReturnType<typeof makeApi> | null }));
vi.mock("./api", () => ({
  get api() {
    return (h.current ??= makeApi()).fake;
  },
}));
import App from "./App";

test("muestra las seis pestañas en orden", () => {
  render(<App />);
  expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
    "Convertir",
    "Descargar",
    "PDF",
    "Enviar",
    "Utilidades",
    "Ajustes",
  ]);
});

test("las flechas cambian de pestaña y dan la vuelta", async () => {
  render(<App />);
  screen.getByRole("tab", { name: "Convertir" }).focus();
  await userEvent.keyboard("{ArrowDown}");
  expect(screen.getByRole("tab", { name: "Descargar" })).toHaveAttribute("aria-selected", "true");
  await userEvent.keyboard("{ArrowUp}{ArrowUp}");
  expect(screen.getByRole("tab", { name: "Ajustes" })).toHaveFocus();
});

test("Enviar abre su pestaña y activa el servicio", async () => {
  render(<App />);
  await userEvent.click(screen.getByRole("tab", { name: "Enviar" }));
  expect(screen.getByRole("heading", { level: 1, name: "Enviar" })).toBeInTheDocument();
  await waitFor(() => expect(h.current!.fake.sendActivate).toHaveBeenCalledWith(true));
});

test("una actualización con hash incorrecto avisa en toda la app", async () => {
  render(<App />);
  await waitFor(() => expect(h.current!.fake.onYtdlpUpdate).toHaveBeenCalled());
  act(() => h.current!.emitUpdate({ result: "hashMismatch", version: "2026.12.20" }));
  expect(screen.getByRole("alert")).toHaveTextContent("no coincide con su huella SHA-256");
  await userEvent.click(screen.getByRole("tab", { name: "Ajustes" }));
  expect(screen.getByRole("alert")).toBeInTheDocument();
});
