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

import Utilities from "./Utilities";

beforeEach(() => {
  h.current = makeApi();
});

test("abre la ventana de Utilidades y muestra la versión fijada", async () => {
  render(<Utilities />);
  expect(await screen.findByText("24202e246a3b")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Abrir Utilidades" }));
  expect(h.current!.fake.utilitiesOpen).toHaveBeenCalled();
});

test("si falta compilar, lo dice y no deja abrir", async () => {
  h.current!.fake.utilitiesStatus.mockResolvedValue({ commit: null });
  render(<Utilities />);
  expect(await screen.findByText(/build-utilities\.mjs/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Abrir Utilidades" })).toBeDisabled();
});
