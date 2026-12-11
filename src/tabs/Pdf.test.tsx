import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { makeApi } from "../test-api";

const h = vi.hoisted(() => ({ current: null as ReturnType<typeof makeApi> | null, texts: [] as string[][] }));
vi.mock("../api", () => ({
  get api() {
    return h.current!.fake;
  },
}));
vi.mock("../pdf/pdfjs", () => ({
  openPdf: vi.fn(async () => ({ numPages: 3 })),
  pageInfo: vi.fn(async () => ({ width: 600, height: 800, rotation: 0 })),
  renderPage: vi.fn(async () => ({ url: "data:image/png;base64,", scale: 1 })),
  pageTexts: vi.fn(async () => h.texts.shift() ?? []),
}));

import Pdf from "./Pdf";

beforeEach(() => {
  h.current = makeApi();
  h.texts = [];
});

async function open(tool: string) {
  render(<Pdf />);
  await userEvent.click(screen.getByRole("button", { name: new RegExp(`^${tool}`) }));
}

async function choose(paths: string[]) {
  h.current!.fake.pickFiles.mockResolvedValueOnce(paths);
  await userEvent.click(screen.getByRole("button", { name: "Elegir archivos" }));
}

test("las herramientas están agrupadas como en el diseño", () => {
  render(<Pdf />);
  for (const g of ["Organizar", "Optimizar", "Editar", "Seguridad", "Convertir", "Comparar"]) {
    expect(screen.getByRole("heading", { name: g })).toBeInTheDocument();
  }
  const org = screen.getByRole("region", { name: "Organizar" });
  expect(within(org).getByRole("button", { name: /^Unir/ })).toBeInTheDocument();
});

test("unir respeta el orden elegido", async () => {
  await open("Unir");
  await choose(["C:\\a.pdf", "C:\\b.pdf", "C:\\c.txt"]);
  expect(screen.getByText(/no son PDF/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Subir b.pdf" }));
  await userEvent.click(screen.getByRole("button", { name: "Unir PDF" }));
  expect(h.current!.fake.pdfStart).toHaveBeenCalledWith(["C:\\b.pdf", "C:\\a.pdf"], { op: "merge" }, null);
});

test("dividir manda las páginas de corte", async () => {
  await open("Dividir");
  await choose(["C:\\a.pdf"]);
  await userEvent.type(screen.getByLabelText(/Cortar después de las páginas/), "2,5");
  await userEvent.click(screen.getByRole("button", { name: "Dividir PDF" }));
  expect(h.current!.fake.pdfStart).toHaveBeenCalledWith(["C:\\a.pdf"], { op: "split", afterPages: "2,5" }, null);
});

test("extraer páginas usa las miniaturas marcadas", async () => {
  await open("Extraer páginas");
  await choose(["C:\\a.pdf"]);
  await userEvent.click(await screen.findByRole("button", { name: "Página 3" }));
  await userEvent.click(screen.getByRole("button", { name: "Página 1" }));
  await userEvent.click(screen.getByRole("button", { name: "Extraer páginas" }));
  expect(h.current!.fake.pdfStart).toHaveBeenCalledWith(["C:\\a.pdf"], { op: "extract", pages: "1,3" }, null);
});

test("OCR en español por defecto", async () => {
  await open("OCR");
  await choose(["C:\\scan.pdf"]);
  expect(screen.getByRole("checkbox", { name: "Español" })).toBeChecked();
  await userEvent.click(screen.getByRole("checkbox", { name: "Inglés" }));
  await userEvent.click(screen.getByRole("button", { name: "Reconocer texto" }));
  expect(h.current!.fake.pdfStart).toHaveBeenCalledWith(["C:\\scan.pdf"], { op: "ocr", langs: ["spa", "eng"] }, null);
});

test("proteger exige repetir la contraseña", async () => {
  await open("Proteger");
  await choose(["C:\\a.pdf"]);
  await userEvent.type(screen.getByLabelText("Contraseña"), "abc");
  await userEvent.type(screen.getByLabelText("Repite la contraseña"), "abd");
  await userEvent.click(screen.getByRole("button", { name: "Proteger PDF" }));
  expect(screen.getByText("Las contraseñas no coinciden.")).toBeInTheDocument();
  expect(h.current!.fake.pdfStart).not.toHaveBeenCalled();
  await userEvent.clear(screen.getByLabelText("Repite la contraseña"));
  await userEvent.type(screen.getByLabelText("Repite la contraseña"), "abc");
  await userEvent.click(screen.getByRole("button", { name: "Proteger PDF" }));
  expect(h.current!.fake.pdfStart).toHaveBeenCalledWith(["C:\\a.pdf"], { op: "protect", password: "abc" }, null);
  expect(screen.getByLabelText("Contraseña")).toHaveValue("");
});

test("censurar por palabras, una por línea", async () => {
  await open("Censurar");
  await choose(["C:\\a.pdf"]);
  await userEvent.type(screen.getByLabelText("Palabras o frases, una por línea"), "DNI 123{enter}Juan");
  await userEvent.click(screen.getByRole("button", { name: "Censurar PDF" }));
  expect(h.current!.fake.pdfStart).toHaveBeenCalledWith(["C:\\a.pdf"], { op: "redactText", words: ["DNI 123", "Juan"] }, null);
});

test("comparar muestra la palabra cambiada", async () => {
  h.texts = [["El precio es 100"], ["El precio es 120"]];
  await open("Comparar");
  h.current!.fake.pickFilesOf.mockResolvedValueOnce(["C:\\v1.pdf"]).mockResolvedValueOnce(["C:\\v2.pdf"]);
  await userEvent.click(screen.getByRole("button", { name: "Elegir el PDF original" }));
  await userEvent.click(screen.getByRole("button", { name: "Elegir el PDF nuevo" }));
  await userEvent.click(screen.getByRole("button", { name: "Comparar PDF" }));
  expect(await screen.findByText("100")).toHaveClass("diff-removed");
  expect(screen.getByText("120")).toHaveClass("diff-added");
  expect(h.current!.fake.pdfStart).not.toHaveBeenCalled();
});

test("comparar un escaneado sin texto propone el OCR", async () => {
  h.texts = [[""], ["algo"]];
  await open("Comparar");
  h.current!.fake.pickFilesOf.mockResolvedValueOnce(["C:\\scan.pdf"]).mockResolvedValueOnce(["C:\\v2.pdf"]);
  await userEvent.click(screen.getByRole("button", { name: "Elegir el PDF original" }));
  await userEvent.click(screen.getByRole("button", { name: "Elegir el PDF nuevo" }));
  await userEvent.click(screen.getByRole("button", { name: "Comparar PDF" }));
  expect(await screen.findByText(/scan.pdf no tiene texto/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Hacer OCR primero" }));
  expect(screen.getByRole("heading", { level: 2, name: "OCR" })).toBeInTheDocument();
});

test("lo que el motor nativo no hace abre la herramienta de Utilidades", async () => {
  render(<Pdf />);
  await userEvent.click(screen.getByRole("button", { name: /Recortar/ }));
  expect(h.current!.fake.utilitiesOpen).toHaveBeenCalledWith("/pdf/crop-pdf/");
});
