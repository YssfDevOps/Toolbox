// Comprueba que los motores sin red no salen a internet.
//  1. Vigila las conexiones TCP de los motores mientras se ejecutan las pruebas de conversión.
//  2. Pide a ffmpeg que abra una URL HTTPS: con el cortafuegos activo no debe llegar a conectar.
// Uso: node scripts/check-network.mjs [--engines <ruta>] [--skip-batch]
import { execFile, execFileSync, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listExes } from "./firewall-rules.mjs";

const argv = process.argv.slice(2);
const value = (f) => (argv.indexOf(f) >= 0 ? argv[argv.indexOf(f) + 1] : undefined);
const enginesRoot = value("--engines") ?? process.env.TOOLBOX_ENGINES ?? join(process.env.LOCALAPPDATA ?? "", "LocalToolbox", "engines");
const manifest = JSON.parse(readFileSync(new URL("../engines/manifest.json", import.meta.url), "utf8"));
const sys32 = join(process.env.SystemRoot ?? "C:\\Windows", "System32");

const offline = new Set(
  manifest.engines
    .filter((e) => !e.network)
    .flatMap((e) => listExes(join(enginesRoot, e.id)))
    .map((p) => p.split(/[\\/]/).pop().toLowerCase()),
);

export function isLocal(addr) {
  return /^(127\.|0\.0\.0\.0|\[::1?\]|::1?$|\[::\]|\*)/.test(addr);
}

function run(cmd, args) {
  return new Promise((res) => execFile(cmd, args, { windowsHide: true, maxBuffer: 64 << 20 }, (_e, out) => res(String(out ?? ""))));
}

async function snapshot() {
  const [net, tasks] = await Promise.all([run(join(sys32, "netstat.exe"), ["-ano"]), run(join(sys32, "tasklist.exe"), ["/fo", "csv", "/nh"])]);
  const names = new Map();
  for (const line of tasks.split(/\r?\n/)) {
    const m = line.match(/^"([^"]+)","(\d+)"/);
    if (m) names.set(m[2], m[1].toLowerCase());
  }
  const hits = [];
  for (const line of net.split(/\r?\n/)) {
    const p = line.trim().split(/\s+/);
    if (p[0] !== "TCP" && p[0] !== "UDP") continue;
    const remote = p[2];
    const pid = p[p.length - 1];
    const name = names.get(pid);
    if (name && offline.has(name) && remote && !isLocal(remote)) hits.push(`${name} (${pid}) → ${remote}`);
  }
  return hits;
}

async function watchBatch() {
  console.log("1/2 Vigilando conexiones mientras se ejecutan las pruebas de conversión y de PDF…");
  const seen = new Set();
  let done = false;
  const cargo = spawn("cargo", ["test", "--features", "engine-tests", "--test", "convert_media", "--test", "convert_docs", "--test", "pdf_ops"], {
    cwd: new URL("../src-tauri/", import.meta.url),
    stdio: "ignore",
    windowsHide: true,
  });
  const finished = new Promise((res) => cargo.on("exit", (code) => ((done = true), res(code))));
  while (!done) {
    for (const h of await snapshot()) seen.add(h);
    await new Promise((r) => setTimeout(r, 150));
  }
  const code = await finished;
  if (code !== 0) {
    console.error("   Las pruebas de conversión han fallado; revisa cargo test.");
    return false;
  }
  if (seen.size) {
    console.error("   Conexiones externas de motores sin red:\n   " + [...seen].join("\n   "));
    return false;
  }
  console.log("   Ninguna conexión externa de los motores.");
  return true;
}

function ffmpegProbe() {
  console.log("2/2 Intentando que ffmpeg abra https://example.com …");
  const ffmpeg = join(enginesRoot, "ffmpeg", "bin", "ffmpeg.exe");
  let log = "";
  try {
    execFileSync(ffmpeg, ["-hide_banner", "-v", "trace", "-rw_timeout", "8000000", "-i", "https://example.com/", "-f", "null", "-"], {
      stdio: "pipe",
      windowsHide: true,
      timeout: 20000,
    });
  } catch (e) {
    log = String(e.stderr ?? "");
  }
  if (/Successfully connected to/i.test(log)) {
    console.error("   ffmpeg ha conectado con internet: falta la regla del cortafuegos (node scripts/firewall.mjs como administrador).");
    return false;
  }
  console.log("   ffmpeg no ha podido conectar, como debe.");
  return true;
}

const ok = [argv.includes("--skip-batch") ? true : await watchBatch(), ffmpegProbe()].every(Boolean);
console.log(ok ? "Privacidad de red: correcto." : "Privacidad de red: HAY PROBLEMAS.");
process.exit(ok ? 0 : 1);
