import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { installEngine } from "./fetch-engines.mjs";

const TAR = join(process.env.SystemRoot, "System32", "tar.exe");
const sha = (b) => createHash("sha256").update(b).digest("hex");
let dir, zip, entry;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "engines-"));
  mkdirSync(join(dir, "src", "demo-1.0", "bin"), { recursive: true });
  writeFileSync(join(dir, "src", "demo-1.0", "bin", "demo.exe"), "programa");
  execFileSync(TAR, ["-a", "-cf", join(dir, "demo.zip"), "-C", join(dir, "src"), "demo-1.0"]);
  zip = readFileSync(join(dir, "demo.zip"));
  entry = {
    id: "demo", version: "1.0", url: "https://example.invalid/demo.zip", sha256: sha(zip),
    archive: "zip", strip: 1, exes: { demo: { path: "bin/demo.exe", sha256: sha("programa") } },
  };
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const from = (bytes) => async (_url, file) => writeFileSync(file, bytes);
const root = () => join(dir, "engines");

test("instala un motor cuyo hash coincide", async () => {
  assert.equal(await installEngine(entry, root(), from(zip)), "installed");
  assert.equal(readFileSync(join(root(), "demo", "bin", "demo.exe"), "utf8"), "programa");
});

test("un byte cambiado se rechaza y no deja nada", async () => {
  const bad = Buffer.from(zip);
  bad[bad.length - 1] ^= 1;
  await assert.rejects(installEngine(entry, root(), from(bad)), /SHA-256/);
  assert.deepEqual(readdirSync(root()), []);
});

test("un ejecutable extraído con otro hash se rechaza", async () => {
  entry.exes.demo.sha256 = sha("otro");
  await assert.rejects(installEngine(entry, root(), from(zip)), /demo\.exe/);
  assert.equal(existsSync(join(root(), "demo")), false);
});

test("si ya está y coincide, no descarga", async () => {
  await installEngine(entry, root(), from(zip));
  const never = async () => assert.fail("no debía descargar");
  assert.equal(await installEngine(entry, root(), never), "verified");
});

test("un ejecutable alterado después se repara", async () => {
  await installEngine(entry, root(), from(zip));
  writeFileSync(join(root(), "demo", "bin", "demo.exe"), "alterado");
  assert.equal(await installEngine(entry, root(), from(zip)), "installed");
  assert.equal(readFileSync(join(root(), "demo", "bin", "demo.exe"), "utf8"), "programa");
});

test("un fallo al actualizar conserva la versión anterior", async () => {
  await installEngine(entry, root(), from(zip));
  const next = { ...entry, sha256: "0".repeat(64) };
  await assert.rejects(installEngine(next, root(), from(zip)), /SHA-256/);
  assert.equal(readFileSync(join(root(), "demo", "bin", "demo.exe"), "utf8"), "programa");
});
