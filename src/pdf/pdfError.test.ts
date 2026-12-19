import { expect, test } from "vitest";
import { pdfError } from "./pdfjs";

test("explica en palabras por qué no se abre un PDF", () => {
  expect(pdfError(Object.assign(new Error("x"), { name: "PasswordException" }))).toMatch(/contraseña/);
  expect(pdfError(Object.assign(new Error("x"), { name: "InvalidPDFException" }))).toMatch(/dañado/);
  expect(pdfError(new Error("raro"))).toContain("raro");
});
