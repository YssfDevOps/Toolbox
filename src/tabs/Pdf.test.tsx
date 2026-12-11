import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { makeApi, setupOf } from "../test-api";
import { renderInStore } from "../test-utils";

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

import Pdf, { autoName } from "./Pdf";

beforeEach(() => {
  h.current = makeApi();
  h.texts = [];
});

async function open(tool: string) {
  renderInStore(<Pdf />);
  await userEvent.click(await screen.findByRole("button", { name: new RegExp(`^${tool}`) }));
}

async function choose(paths: string[]) {
  h.current!.fake.pickFiles.mockResolvedValueOnce(paths);
  const empty = screen.queryByRole("button", { name: /^Suelta aquí/ });
  await userEvent.click(empty ?? screen.getByRole("button", { name: /Añadir más|Cambiar archivo/ }));
}

const order = () =>
  within(screen.getByRole("list", { name: "Archivos, en orden" }))
    .getAllByRole("listitem")
    .map((li) => li.querySelector(".file-name")!.textContent);

test("las herramientas están agrupadas y se pueden buscar", async () => {
  renderInStore(<Pdf />);
  for (const g of ["Organizar", "Optimizar", "Editar", "Seguridad", "Convertir", "Comparar"]) {
    expect(await screen.findByRole("heading", { name: g })).toBeInTheDocument();
  }
  expect(within(screen.getByRole("region", { name: "Organizar" })).getByRole("button", { name: /^Unir/ })).toBeInTheDocument();
  await userEvent.type(screen.getByRole("searchbox", { name: "Buscar herramienta de PDF" }), "contrasena");
  expect(screen.getByRole("button", { name: /^Proteger con contraseña/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Unir/ })).not.toBeInTheDocument();
});

test("sin el componente PDF ofrece instalarlo", async () => {
  h.current!.fake.setupStatus.mockResolvedValue(setupOf(["pdf"]));
  renderInStore(<Pdf />);
  expect(await screen.findByText("Falta un componente: PDF")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Unir/ })).not.toBeInTheDocument();
});

test("unir: elegir otro archivo lo AÑADE al que ya estaba", async () => {
  await open("Unir");
  await choose(["C:\\Docs\\Contrato.pdf"]);
  await choose(["C:\\Docs\\Anexo.pdf"]);
  expect(order()).toEqual(["1. Contrato.pdf", "2. Anexo.pdf"]);
});

test("unir: ignora lo que no es PDF y respeta el orden elegido", async () => {
  await open("Unir");
  await choose(["C:\\a.pdf", "C:\\b.pdf", "C:\\c.txt"]);
  expect(screen.getByRole("status")).toHaveTextContent("Se ha ignorado 1 archivo que no son PDF");
  await userEvent.click(screen.getByRole("button", { name: "Subir b.pdf" }));
  expect(order()).toEqual(["1. b.pdf", "2. a.pdf"]);
  await userEvent.click(screen.getByRole("button", { name: "Unir PDF" }));
  expect(h.current!.fake.pdfStart).toHaveBeenCalledWith(["C:\\b.pdf", "C:\\a.pdf"], { op: "merge" }, null, null);
});

test("unir: el nombre propuesto nombra los dos PDF y se puede cambiar", async () => {
  await open("Unir");
  await choose(["C:\\Docs\\Contrato.pdf", "C:\\Docs\\Anexo I.pdf"]);
  const name = screen.getByLabelText("Nombre del archivo");
  expect(name).toHaveValue("Contrato + Anexo I");
  await choose(["C:\\Docs\\Fotos.pdf"]);
  expect(name).toHaveValue("Contrato + Anexo I + Fotos");
  await userEvent.clear(name);
  await userEvent.type(name, "Todo junto");
  await userEvent.click(screen.getByRole("button", { name: "Unir PDF" }));
  expect(h.current!.fake.pdfStart).toHaveBeenCalledWith(
    ["C:\\Docs\\Contrato.pdf", "C:\\Docs\\Anexo I.pdf", "C:\\Docs\\Fotos.pdf"],
    { op: "merge" },
    null,
    "Todo junto",
  );
});

test("autoName resume a partir de cuatro archivos", () => {
  const merge = { id: "merge", suffix: "" } as never;
  expect(autoName(merge, ["a.pdf", "b.pdf", "c.pdf", "d.pdf", "e.pdf"])).toBe("a + b + c y 2 más");
  expect(autoName({ id: "rotate", suffix: "girado" } as never, ["C:\\x\\plano.pdf"])).toBe("plano-girado");
});

test("con un solo archivo, elegir otro lo sustituye", async () => {
  await open("Girar");
  await choose(["C:\\a.pdf"]);
  await choose(["C:\\b.pdf"]);
  expect(screen.queryByText("a.pdf")).not.toBeInTheDocument();
  expect(screen.getByText("b.pdf")).toBeInTheDocument();
});

test("dividir manda las páginas de corte", async () => {
  await open("Dividir");
  await choose(["C:\\a.pdf"]);
  await userEvent.type(screen.getByLabelText(/Cortar después de las páginas/), "2,5");
  await userEvent.click(screen.getByRole("button", { name: "Dividir PDF" }));
  expect(h.current!.fake.pdfStart).toHaveBeenCalledWith(["C:\\a.pdf"], { op: "split", afterPages: "2,5" }, null, null);
});

test("extraer páginas usa las miniaturas marcadas", async () => {
  await open("Extraer páginas");
  await choose(["C:\\a.pdf"]);
  await userEvent.click(await screen.findByRole("button", { name: "Página 3" }));
  await userEvent.click(screen.getByRole("button", { name: "Página 1" }));
  await userEvent.click(screen.getByRole("button", { name: "Extraer páginas" }));
  expect(h.current!.fake.pdfStart).toHaveBeenCalledWith(["C:\\a.pdf"], { op: "extract", pages: "1,3" }, null, null);
});

test("OCR en español por defecto", async () => {
  await open("Reconocer texto");
  await choose(["C:\\scan.pdf"]);
  expect(screen.getByRole("checkbox", { name: "Español" })).toBeChecked();
  await userEvent.click(screen.getByRole("checkbox", { name: "Inglés" }));
  await userEvent.click(screen.getByRole("button", { name: "Reconocer texto" }));
  expect(h.current!.fake.pdfStart).toHaveBeenCalledWith(["C:\\scan.pdf"], { op: "ocr", langs: ["spa", "eng"] }, null, null);
});

test("proteger exige repetir la contraseña", async () => {
  await open("Proteger con contraseña");
  await choose(["C:\\a.pdf"]);
  await userEvent.type(screen.getByLabelText("Contraseña"), "abc");
  await userEvent.type(screen.getByLabelText("Repite la contraseña"), "abd");
  await userEvent.click(screen.getByRole("button", { name: "Proteger PDF" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Las dos contraseñas no coinciden.");
  expect(h.current!.fake.pdfStart).not.toHaveBeenCalled();
  await userEvent.clear(screen.getByLabelText("Repite la contraseña"));
  await userEvent.type(screen.getByLabelText("Repite la contraseña"), "abc");
  await userEvent.click(screen.getByRole("button", { name: "Proteger PDF" }));
  expect(h.current!.fake.pdfStart).toHaveBeenCalledWith(["C:\\a.pdf"], { op: "protect", password: "abc" }, null, null);
});

test("censurar por palabras, una por línea", async () => {
  await open("Censurar");
  await choose(["C:\\a.pdf"]);
  await userEvent.type(screen.getByLabelText("Palabras o frases, una por línea"), "DNI 123{enter}Juan");
  await userEvent.click(screen.getByRole("button", { name: "Censurar PDF" }));
  expect(h.current!.fake.pdfStart).toHaveBeenCalledWith(["C:\\a.pdf"], { op: "redactText", words: ["DNI 123", "Juan"] }, null, null);
});

test("comparar muestra la palabra cambiada", async () => {
  h.texts = [["El precio es 100"], ["El precio es 120"]];
  await open("Comparar textos");
  h.current!.fake.pickFilesOf.mockResolvedValueOnce(["C:\\v1.pdf"]).mockResolvedValueOnce(["C:\\v2.pdf"]);
  await userEvent.click(screen.getByRole("button", { name: "Elegir el PDF original" }));
  await userEvent.click(screen.getByRole("button", { name: "Elegir el PDF nuevo" }));
  await userEvent.click(screen.getByRole("button", { name: "Comparar" }));
  expect(await screen.findByText("100")).toHaveClass("diff-removed");
  expect(screen.getByText("120")).toHaveClass("diff-added");
  expect(h.current!.fake.pdfStart).not.toHaveBeenCalled();
});

test("comparar un escaneado sin texto propone el OCR", async () => {
  h.texts = [[""], ["algo"]];
  await open("Comparar textos");
  h.current!.fake.pickFilesOf.mockResolvedValueOnce(["C:\\scan.pdf"]).mockResolvedValueOnce(["C:\\v2.pdf"]);
  await userEvent.click(screen.getByRole("button", { name: "Elegir el PDF original" }));
  await userEvent.click(screen.getByRole("button", { name: "Elegir el PDF nuevo" }));
  await userEvent.click(screen.getByRole("button", { name: "Comparar" }));
  expect(await screen.findByText(/scan.pdf no tiene texto/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Reconocer texto primero" }));
  expect(screen.getByRole("heading", { level: 2, name: "Reconocer texto (OCR)" })).toBeInTheDocument();
});

test("lo que el motor nativo no hace abre la herramienta de Utilidades", async () => {
  renderInStore(<Pdf />);
  await userEvent.click(await screen.findByRole("button", { name: /^Recortar/ }));
  expect(h.current!.fake.utilitiesOpen).toHaveBeenCalledWith("/pdf/crop-pdf/");
});
