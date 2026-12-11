import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { makeApi } from "../test-api";
import { renderInStore } from "../test-utils";

const h = vi.hoisted(() => ({ current: null as ReturnType<typeof makeApi> | null }));
vi.mock("../api", () => ({
  get api() {
    return h.current!.fake;
  },
}));

import Utilities from "./Utilities";

beforeEach(() => {
  h.current = makeApi();
});

test("abre la ventana de Utilidades, también por categoría, y muestra la versión", async () => {
  renderInStore(<Utilities />);
  expect(await screen.findByText("24202e246a3b")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Abrir Utilidades" }));
  expect(h.current!.fake.utilitiesOpen).toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: /Calculadoras/ }));
  expect(h.current!.fake.utilitiesOpen).toHaveBeenLastCalledWith("/calc/");
});

test("mientras se preparan, espera y después deja abrir", async () => {
  h.current!.fake.utilitiesStatus
    .mockResolvedValueOnce({ commit: null, preparing: true })
    .mockResolvedValue({ commit: "24202e246a3bf329010ad590ae30c0d413a8446b", preparing: false });
  renderInStore(<Utilities />);
  expect(await screen.findByRole("button", { name: "Preparando…" })).toBeDisabled();
  expect(await screen.findByRole("button", { name: "Abrir Utilidades" }, { timeout: 3000 })).toBeEnabled();
});

test("si esta copia no las incluye, lo dice y no deja abrir", async () => {
  h.current!.fake.utilitiesStatus.mockResolvedValue({ commit: null, preparing: false });
  renderInStore(<Utilities />);
  expect(await screen.findByText(/build-utilities\.mjs/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Abrir Utilidades" })).toBeDisabled();
});
