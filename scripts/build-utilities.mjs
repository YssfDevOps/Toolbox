// Compila Utilidades (OpenJellyKit fijado en third_party/openjellykit) y copia el sitio estático
// a la carpeta de datos de Toolbox (utilities), de donde lo sirve la app.
// Uso: node scripts/build-utilities.mjs [--dest <carpeta>] [--skip-build] [--zip <archivo.zip>]
// Con --zip no se instala: se crea el ZIP que lleva el instalador (src-tauri/resources/utilities.zip).
import { dataRoot } from "./paths.mjs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanEnv, PINNED, problemsOf, XLSX_SHA256 } from "./utilities-check.mjs";
import { zipDir } from "./zip.mjs";

const argv = process.argv.slice(2);
const value = (f) => (argv.indexOf(f) >= 0 ? argv[argv.indexOf(f) + 1] : undefined);
const repo = fileURLToPath(new URL("../third_party/openjellykit/", import.meta.url));
const dest = value("--dest") ?? join(dataRoot(), "utilities");
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

if (!existsSync(join(repo, "package.json"))) fail("Falta el submódulo: git submodule update --init third_party/openjellykit");
const head = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
if (head !== PINNED) fail(`OpenJellyKit está en ${head}, no en el commit fijado ${PINNED}.`);
const xlsx = createHash("sha256").update(readFileSync(join(repo, "vendor", "xlsx-0.20.3.tgz"))).digest("hex");
if (xlsx !== XLSX_SHA256) fail(`vendor/xlsx-0.20.3.tgz no coincide con el publicado por SheetJS (${xlsx}).`);

// pnpm sin pasar por una shell: npx de la instalación de Node.
const npx = join(dirname(process.execPath), "node_modules", "npm", "bin", "npx-cli.js");
const env = cleanEnv(process.env);
const pnpm = (args) => execFileSync(process.execPath, [npx, "--yes", "pnpm@11.0.0", ...args], { cwd: repo, env, stdio: "inherit" });
if (!argv.includes("--skip-build")) {
  pnpm(["install", "--frozen-lockfile"]);
  pnpm(["build"]);
}

const out = join(repo, "out");
const problems = [];
let count = 0;
const walk = (d) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) walk(p);
    else {
      count++;
      problems.push(...problemsOf(relative(out, p).replaceAll("\\", "/"), () => readFileSync(p, "utf8")));
    }
  }
};
walk(out);
if (problems.length) fail("La compilación de Utilidades no es aceptable:\n" + problems.slice(0, 20).join("\n"));

const meta = JSON.stringify({ commit: PINNED, files: count, builtAt: new Date().toISOString() }, null, 2);
const zip = value("--zip");
if (zip) {
  mkdirSync(dirname(zip), { recursive: true });
  zipDir(out, zip, [{ name: ".toolbox.json", data: Buffer.from(meta) }]);
  console.log(`Utilidades: ${count} archivos de OpenJellyKit ${PINNED.slice(0, 12)} en ${zip}.`);
  process.exit(0);
}

// Copia atómica: primero a una carpeta aparte y luego se cambia por la anterior.
const tmp = `${dest}.nuevo`;
rmSync(tmp, { recursive: true, force: true });
mkdirSync(dirname(dest), { recursive: true });
cpSync(out, tmp, { recursive: true });
writeFileSync(join(tmp, ".toolbox.json"), meta);
rmSync(dest, { recursive: true, force: true });
renameSync(tmp, dest);
console.log(`Utilidades: ${count} archivos de OpenJellyKit ${PINNED.slice(0, 12)} en ${dest}.`);
