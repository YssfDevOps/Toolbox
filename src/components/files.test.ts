import { expect, test } from "vitest";
import { addPaths, baseName, dirName, extOf, formatSize, kindOf, move, stemOf } from "./files";

test("añadir archivos acumula y no repite (sin distinguir mayúsculas)", () => {
  const a = addPaths([], ["C:\\d\\uno.pdf"]);
  const b = addPaths(a, ["C:\\D\\UNO.pdf", "C:\\d\\dos.pdf"]);
  expect(b).toEqual(["C:\\d\\uno.pdf", "C:\\d\\dos.pdf"]);
});

test("rutas de Windows", () => {
  expect(baseName("C:\\a b\\c.d.PDF")).toBe("c.d.PDF");
  expect(dirName("C:\\a b\\c.pdf")).toBe("C:\\a b");
  expect(extOf("C:\\x\\Foto.JPG")).toBe("jpg");
  expect(stemOf("C:\\x\\informe.final.pdf")).toBe("informe.final");
  expect(kindOf("a.mkv")).toBe("video");
  expect(kindOf("a.xyz")).toBe("other");
});

test("tamaños legibles y mover elementos", () => {
  expect(formatSize(512)).toBe("512 B");
  expect(formatSize(1536)).toBe("1,5 KB");
  expect(formatSize(null)).toBe("");
  expect(move(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
});
