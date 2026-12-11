// Bloquea la salida a internet de cada motor que no la necesita (todos menos yt-dlp).
// Ejecutar en una terminal de administrador:  node scripts/firewall.mjs [--remove] [--what-if] [--engines <ruta>]
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { addArgs, deleteArgs, plan } from "./firewall-rules.mjs";

const argv = process.argv.slice(2);
const flag = (f) => argv.includes(f);
const value = (f) => (argv.indexOf(f) >= 0 ? argv[argv.indexOf(f) + 1] : undefined);
const enginesRoot = value("--engines") ?? process.env.TOOLBOX_ENGINES ?? join(process.env.LOCALAPPDATA ?? "", "LocalToolbox", "engines");
const manifest = JSON.parse(readFileSync(new URL("../engines/manifest.json", import.meta.url), "utf8"));
const netsh = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "netsh.exe");

const rules = plan(manifest, enginesRoot);
if (rules.length === 0) {
  console.error(`No hay motores en ${enginesRoot}. Ejecuta antes "npm run engines" o indica --engines <ruta>.`);
  process.exit(1);
}

function netshRun(args, mayFail = false) {
  if (flag("--what-if")) {
    console.log("netsh " + args.map((a) => (a.includes(" ") ? `"${a}"` : a)).join(" "));
    return true;
  }
  try {
    execFileSync(netsh, args, { stdio: "pipe", windowsHide: true });
    return true;
  } catch (e) {
    if (mayFail) return false;
    const msg = String(e.stdout ?? "") + String(e.stderr ?? "");
    if (/elevat|administrador|administrator|requested operation requires/i.test(msg)) {
      console.error("Hace falta una terminal de administrador.");
    } else {
      console.error(msg.trim() || e.message);
    }
    process.exit(1);
  }
}

for (const rule of rules) {
  // Borrar antes de crear: se puede repetir sin duplicar reglas.
  netshRun(deleteArgs(rule), true);
  if (!flag("--remove")) netshRun(addArgs(rule));
}
console.log(`${flag("--remove") ? "Quitadas" : "Creadas"} ${rules.length} reglas para los motores de ${enginesRoot}.`);
