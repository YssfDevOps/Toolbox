import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inflateRawSync } from "node:zlib";
import { zipDir } from "./zip.mjs";

/** Lee un ZIP con el directorio central, como hace la app. */
function readZip(file) {
  const buf = readFileSync(file);
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = {};
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const at = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const body = buf.subarray(at + 30 + buf.readUInt16LE(at + 26), at + 30 + buf.readUInt16LE(at + 26) + size);
    out[name] = method === 8 ? inflateRawSync(body).toString() : body.toString();
    p += 46 + nameLen;
  }
  return out;
}

test("empaqueta la carpeta con rutas relativas y el archivo extra en la raíz", () => {
  const d = mkdtempSync(join(tmpdir(), "zip-"));
  mkdirSync(join(d, "site", "pdf", "ñ"), { recursive: true });
  writeFileSync(join(d, "site", "index.html"), "<h1>hola</h1>".repeat(50));
  writeFileSync(join(d, "site", "pdf", "ñ", "a.txt"), "x");
  const file = join(d, "u.zip");
  const n = zipDir(join(d, "site"), file, [{ name: ".toolbox.json", data: Buffer.from('{"commit":"abc"}') }]);
  assert.equal(n, 3);
  const z = readZip(file);
  assert.deepEqual(Object.keys(z), [".toolbox.json", "index.html", "pdf/ñ/a.txt"]);
  assert.equal(z["index.html"], "<h1>hola</h1>".repeat(50));
  assert.equal(z[".toolbox.json"], '{"commit":"abc"}');
  // Si hay un unzip a mano, también tiene que aceptarlo.
  try {
    execFileSync("unzip", ["-tq", file], { stdio: "pipe" });
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
});
