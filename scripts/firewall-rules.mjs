// Lógica pura de las reglas del cortafuegos: qué ejecutables bloquear y con qué nombre.
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export const PREFIX = "Local Toolbox - sin red - ";

export function listExes(dir) {
  const out = [];
  const walk = (d) => {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(exe|bin|com)$/i.test(e.name) && statSync(p).size > 0) out.push(p);
    }
  };
  walk(dir);
  return out.sort();
}

/** Una regla de salida bloqueada por cada ejecutable de los motores sin red. */
export function plan(manifest, enginesRoot, list = listExes) {
  const rules = [];
  for (const e of manifest.engines) {
    if (e.network) continue;
    const dir = join(enginesRoot, e.id);
    for (const exe of list(dir)) {
      rules.push({ name: `${PREFIX}${e.id}\\${relative(dir, exe)}`, program: exe });
    }
  }
  return rules;
}

export function addArgs(rule) {
  return ["advfirewall", "firewall", "add", "rule", `name=${rule.name}`, "dir=out", "action=block", `program=${rule.program}`, "enable=yes", "profile=any"];
}

export function deleteArgs(rule) {
  return ["advfirewall", "firewall", "delete", "rule", `name=${rule.name}`];
}

export const SEND_PREFIX = "Local Toolbox - Enviar - ";

/** Entrada para Enviar (LocalSend): solo la app, solo el puerto 53317 y solo en redes privadas. */
export function sendRules(appExe) {
  return ["TCP", "UDP"].map((protocol) => ({ name: `${SEND_PREFIX}${protocol}`, program: appExe, protocol }));
}

export function sendAddArgs(rule) {
  return ["advfirewall", "firewall", "add", "rule", `name=${rule.name}`, "dir=in", "action=allow", `program=${rule.program}`, `protocol=${rule.protocol}`, "localport=53317", "profile=private", "enable=yes"];
}
