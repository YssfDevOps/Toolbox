import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { makeApi } from "./test-api";

vi.mock("./api", () => ({ api: makeApi().fake }));
import App from "./App";

test("muestra las cinco pestañas en orden", () => {
  render(<App />);
  expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
    "Convertir",
    "Descargar",
    "PDF",
    "Enviar",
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

test("PDF indica que llega en un hito posterior", async () => {
  render(<App />);
  await userEvent.click(screen.getByRole("tab", { name: "PDF" }));
  expect(screen.getByRole("tabpanel")).toHaveTextContent("Disponible en un hito posterior");
});
