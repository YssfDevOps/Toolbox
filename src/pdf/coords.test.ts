import { expect, test } from "vitest";
import { toPdfArea } from "./coords";

const page = { width: 600, height: 800 }; // puntos, sin girar

test("sin giro: escala simple", () => {
  expect(toPdfArea({ x: 100, y: 50, width: 200, height: 40 }, page, 0, 2)).toEqual({ x: 50, y: 25, width: 100, height: 20 });
});

test("girada 90°: la esquina superior derecha de la vista es el origen de la página", () => {
  // En pantalla la página mide 800x600 puntos (x2 = 1600x1200 px).
  // Un recuadro arriba a la derecha de la vista corresponde a arriba a la izquierda de la página.
  expect(toPdfArea({ x: 1500, y: 0, width: 100, height: 60 }, page, 90, 2)).toEqual({ x: 0, y: 0, width: 30, height: 50 });
});

test("girada 180° y 270°", () => {
  expect(toPdfArea({ x: 0, y: 0, width: 10, height: 10 }, page, 180, 1)).toEqual({ x: 590, y: 790, width: 10, height: 10 });
  expect(toPdfArea({ x: 0, y: 0, width: 10, height: 20 }, page, 270, 1)).toEqual({ x: 580, y: 0, width: 20, height: 10 });
});
