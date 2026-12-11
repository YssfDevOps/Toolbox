import { expect, test } from "vitest";
import { compare } from "./compare";

test("una palabra cambiada aparece como quitada y añadida", () => {
  const [p] = compare(["El precio es 100 euros"], ["El precio es 120 euros"]);
  expect(p.page).toBe(1);
  expect(p.parts).toEqual([
    { kind: "same", text: "El precio es" },
    { kind: "removed", text: "100" },
    { kind: "added", text: "120" },
    { kind: "same", text: "euros" },
  ]);
});

test("una página añadida sale entera como añadida", () => {
  const d = compare(["uno"], ["uno", "dos nueva"]);
  expect(d).toHaveLength(2);
  expect(d[0].parts).toEqual([{ kind: "same", text: "uno" }]);
  expect(d[1]).toEqual({ page: 2, parts: [{ kind: "added", text: "dos nueva" }] });
});

test("páginas iguales no tienen cambios y los espacios no cuentan", () => {
  const d = compare(["a  b\nc"], ["a b c"]);
  expect(d[0].parts).toEqual([{ kind: "same", text: "a b c" }]);
});
