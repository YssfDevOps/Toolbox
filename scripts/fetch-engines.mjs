// Descarga los motores del manifiesto, comprueba su SHA-256 y los extrae.
//   npm run engines            instala lo que falte
//   npm run engines -- --pin   además anota el hash de los ejecutables sin fijar
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const SYSTEM32 = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
const PIN_FILE = ".pin";

export async function sha256(file) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

async function download(url, file) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
}

/** Primer ejecutable o archivo extra que no coincide con el manifiesto, o null. */
async function mismatchedExe(entry, dir) {
  for (const { path, sha256: expected } of [...Object.values(entry.exes), ...(entry.files ?? [])]) {
    const file = join(dir, path);
    if (!existsSync(file)) return path;
    if (expected && (await sha256(file)) !== expected) return path;
  }
  return null;
}

async function isInstalled(entry, dir) {
  const pin = await readFile(join(dir, PIN_FILE), "utf8").catch(() => "");
  return pin === entry.sha256 && (await mismatchedExe(entry, dir)) === null;
}

async function extract(entry, file, out, root) {
  switch (entry.archive) {
    case "zip":
    case "7z":
      execFileSync(join(SYSTEM32, "tar.exe"), ["-xf", file, "-C", out, "--strip-components", String(entry.strip ?? 0)]);
      break;
    case "msi":
      // /a solo extrae los archivos: no instala ni registra nada en Windows.
      execFileSync(join(SYSTEM32, "msiexec.exe"), ["/a", file, "/qn", `TARGETDIR=${out}`]);
      await rm(join(out, basename(file)), { force: true });
      break;
    case "nsis": {
      // Se extrae con 7-Zip sin ejecutar el instalador. 7-Zip debe ir antes en el manifiesto.
      const sevenZip = join(root, "7zip", "Files", "7-Zip", "7z.exe");
      if (!existsSync(sevenZip)) throw new Error(`${entry.id}: falta 7-Zip para extraer el instalador`);
      execFileSync(sevenZip, ["x", "-y", "-bso0", "-bsp0", `-o${out}`, file]);
      await rm(join(out, "$PLUGINSDIR"), { recursive: true, force: true });
      await rm(join(out, "$TEMP"), { recursive: true, force: true });
      break;
    }
    case "none":
      await cp(file, join(out, Object.values(entry.exes)[0].path));
      break;
    default:
      throw new Error(`${entry.id}: tipo de archivo desconocido: ${entry.archive}`);
  }
}

/** Devuelve "verified" si ya estaba, o "installed". Solo reemplaza lo anterior si todo coincide. */
export async function installEngine(entry, root, fetchFile = download, pinMode = false) {
  const dir = join(root, entry.id);
  if (await isInstalled(entry, dir)) return "verified";

  await mkdir(root, { recursive: true });
  // Se prepara en %TEMP%: es la única carpeta de AppData que Windows no redirige cuando
  // el script corre dentro de una app empaquetada, y msiexec la puede leer.
  const staging = await mkdtemp(join(tmpdir(), "lt-engine-"));
  try {
    const file = join(staging, basename(new URL(entry.url).pathname));
    await fetchFile(entry.url, file);
    const actual = await sha256(file);
    if (entry.sha256 === null && pinMode) entry.sha256 = actual;
    if (actual !== entry.sha256) {
      throw new Error(`${entry.id}: el SHA-256 no coincide (esperado ${entry.sha256}, obtenido ${actual})`);
    }
    const out = join(staging, "out");
    await mkdir(out);
    await extract(entry, file, out, root);
    for (const extra of entry.files ?? []) {
      const target = join(out, extra.path);
      await mkdir(dirname(target), { recursive: true });
      await fetchFile(extra.url, target);
      const got = await sha256(target);
      if (extra.sha256 && got !== extra.sha256) throw new Error(`${entry.id}: ${extra.path} no coincide con el manifiesto`);
      extra.sha256 ??= got;
    }
    const bad = await mismatchedExe(entry, out);
    if (bad) throw new Error(`${entry.id}: ${bad} falta o no coincide con el manifiesto`);
    await writeFile(join(out, PIN_FILE), entry.sha256);
    await rm(dir, { recursive: true, force: true });
    await rename(out, dir).catch(async () => {
      await cp(out, dir, { recursive: true });
    });
    return "installed";
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function main() {
  const pin = process.argv.includes("--pin");
  const manifestFile = resolve(dirname(fileURLToPath(import.meta.url)), "../engines/manifest.json");
  const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
  const root = process.env.TOOLBOX_ENGINES ?? join(process.env.LOCALAPPDATA, "LocalToolbox", "engines");
  let failed = false;

  for (const entry of manifest.engines) {
    const unpinned = Object.values(entry.exes).filter((e) => !e.sha256);
    const unpinnedFiles = (entry.files ?? []).some((x) => !x.sha256) || !entry.sha256;
    if ((unpinned.length || unpinnedFiles) && !pin) {
      console.error(`${entry.id}: hay ejecutables sin fijar; usa --pin`);
      failed = true;
      continue;
    }
    try {
      const result = await installEngine(entry, root, download, pin);
      for (const exe of unpinned) exe.sha256 = await sha256(join(root, entry.id, exe.path));
      console.log(`${entry.id} ${entry.version}: ${result === "installed" ? "instalado y verificado" : "verificado"}`);
    } catch (e) {
      console.error(e.message);
      const staged = await readdir(root).catch(() => []);
      if (staged.includes(entry.id)) console.error(`${entry.id}: se conserva la versión anterior`);
      failed = true;
    }
  }
  if (pin) await writeFile(manifestFile, JSON.stringify(manifest, null, 2) + "\n");
  process.exitCode = failed ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
