// Pasada por Utilidades dentro de la app real (WebView2), con depuración remota solo en loopback.
//  - Desde la ventana de Utilidades, el backend rechaza cualquier llamada.
//  - La CSP impide conectar con internet.
//  - Recorre todas las rutas y anota cualquier petición que no sea a utilidades.localhost.
// Necesita la compilación de auditoría (feature inapp-audit), que abre la depuración remota de
// WebView2 solo en 127.0.0.1. Con --build la genera: compila con la feature y MUEVE el ejecutable a
// src-tauri/target/audit/release, para que en target/release nunca quede uno con depuración.
// Uso: node scripts/utilities-inapp.mjs [--build] [--exe <local-toolbox.exe>] [--limit N]
import { dataRoot } from "./paths.mjs";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const argv = process.argv.slice(2);
const value = (f) => (argv.indexOf(f) >= 0 ? argv[argv.indexOf(f) + 1] : undefined);
const exe = value("--exe") ?? fileURLToPath(new URL("../src-tauri/target/audit/release/local-toolbox.exe", import.meta.url));
const limit = Number(value("--limit") ?? Infinity);
const site = join(dataRoot(), "utilities");
// Puerto fijo: si WebView2 reutiliza su proceso del arranque anterior, sigue siendo el mismo.
const port = Number(value("--port") ?? 9301);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function isOwn(url) {
  return /^(https?:\/\/utilidades\.localhost(\/|$)|utilidades:|data:|blob:|about:|chrome-extension:|devtools:)/.test(url);
}

function routes() {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory() && !e.name.startsWith("_") && !e.name.startsWith("__next")) walk(join(d, e.name));
      else if (e.name === "index.html") out.push("/" + relative(site, d).replaceAll("\\", "/") + (d === site ? "" : "/"));
    }
  };
  walk(site);
  return out.map((r) => r.replace("//", "/")).sort();
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    ws.addEventListener("message", (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
      } else if (msg.method) this.listeners.forEach((l) => l(msg));
    });
  }
  static async open(url) {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => ((ws.onopen = res), (ws.onerror = rej)));
    return new Cdp(ws);
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { res, rej }));
  }
  async eval(expression) {
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`JS: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value;
  }
  close() {
    this.ws.close();
  }
}

async function targets() {
  try {
    return await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  } catch {
    return [];
  }
}

async function waitTarget(pred, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const t = (await targets()).find((x) => x.type === "page" && pred(x.url));
    if (t) return t;
    await sleep(300);
  }
  throw new Error(`No aparece la ventana esperada. Páginas: ${JSON.stringify((await targets()).map((t) => t.url))}`);
}

if (argv.includes("--build")) {
  const tauri = fileURLToPath(new URL("../node_modules/@tauri-apps/cli/tauri.js", import.meta.url));
  execFileSync(process.execPath, [tauri, "build", "--no-bundle", "--features", "inapp-audit"], { cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: "inherit" });
  const built = fileURLToPath(new URL("../src-tauri/target/release/local-toolbox.exe", import.meta.url));
  mkdirSync(join(exe, ".."), { recursive: true });
  rmSync(exe, { force: true });
  renameSync(built, exe);
  console.log("Compilación de auditoría en " + exe + ". Vuelve a compilar la normal antes de distribuir: npm run tauri build");
}
if (!existsSync(exe)) throw new Error(`Falta ${exe}: node scripts/utilities-inapp.mjs --build`);
if (!existsSync(join(site, "index.html"))) throw new Error(`Falta Utilidades en ${site}: node scripts/build-utilities.mjs`);

const app = spawn(exe, [], {
  env: { ...process.env, LT_AUDIT_PORT: String(port) },
  stdio: "ignore",
});
const problems = [];
try {
  const main = await Cdp.open((await waitTarget((u) => u.includes("tauri.localhost"))).webSocketDebuggerUrl);
  const opened = await main.eval(`window.__TAURI_INTERNALS__.invoke("utilities_open", { path: null }).then(() => "ok", (e) => "error: " + e)`);
  if (opened !== "ok") throw new Error(`utilities_open: ${opened}`);
  main.close();

  const util = await Cdp.open((await waitTarget((u) => u.startsWith("http://utilidades.localhost"))).webSocketDebuggerUrl);
  const external = new Set();
  util.listeners.push((m) => {
    if (m.method === "Network.requestWillBeSent" && !isOwn(m.params.request.url)) external.add(m.params.request.url);
  });
  await util.send("Network.enable");
  await util.send("Page.enable");
  // Las comprobaciones se hacen con la página ya cargada.
  for (let i = 0; i < 50 && (await util.eval("document.readyState")) !== "complete"; i++) await sleep(200);
  await sleep(1000);

  // 1. Sin puente con el backend: ni __TAURI_INTERNALS__ ni acceso directo al protocolo IPC.
  const bridge = await util.eval(`typeof window.__TAURI_INTERNALS__`);
  console.log(`   __TAURI_INTERNALS__: ${bridge}`);
  if (bridge !== "undefined") {
    for (const [cmd, args] of [["settings_get", {}], ["read_pdf", { path: "C:\\x.pdf" }], ["send_status", {}], ["plugin:dialog|open", { options: {} }]]) {
      const r = await util.eval(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)}).then(() => "PERMITIDO", (e) => "rechazado: " + e)`);
      console.log(`   invoke ${cmd}: ${r}`);
      if (!String(r).startsWith("rechazado")) problems.push(`Utilidades pudo llamar a ${cmd}`);
    }
  }
  const ipc = await util.eval(`fetch("http://ipc.localhost/settings_get", { method: "POST", body: "{}" }).then(async (r) => "RESPONDIÓ " + r.status + " " + (await r.text()).slice(0, 120), (e) => "bloqueado: " + e.message)`);
  console.log(`   IPC directo: ${ipc}`);
  if (!String(ipc).startsWith("bloqueado") && (/ytdlpAutoUpdate|deviceAlias/.test(ipc) || !/No permitido/.test(ipc))) problems.push(`Utilidades llegó al IPC: ${ipc}`);
  // 2. La CSP corta internet.
  const net = await util.eval(`fetch("https://example.com/").then(() => "CONECTÓ", (e) => "bloqueado: " + e.message)`);
  console.log(`   fetch externo: ${net}`);
  if (!String(net).startsWith("bloqueado")) problems.push("Utilidades pudo conectar con example.com");
  const csp = await util.eval(`fetch(location.href).then((r) => r.headers.get("content-security-policy"))`);
  if (!String(csp).includes("connect-src 'self' blob: data:")) problems.push(`CSP inesperada: ${csp}`);

  // 3. Todas las rutas.
  const list = routes().slice(0, limit);
  let i = 0;
  for (const r of list) {
    const loaded = new Promise((res) => {
      const l = (m) => m.method === "Page.loadEventFired" && (util.listeners.splice(util.listeners.indexOf(l), 1), res());
      util.listeners.push(l);
    });
    await util.send("Page.navigate", { url: `http://utilidades.localhost${r}` });
    await Promise.race([loaded, sleep(8000)]);
    await sleep(250);
    if (++i % 100 === 0) console.log(`   ${i}/${list.length} rutas…`);
  }
  console.log(`   ${list.length} rutas recorridas; peticiones fuera de utilidades.localhost: ${external.size}`);
  for (const u of external) problems.push(`petición externa: ${u}`);
  util.close();
} catch (e) {
  problems.push(String(e.message ?? e));
} finally {
  app.kill();
  // Deja que WebView2 cierre sus procesos antes de la siguiente pasada.
  await sleep(3000);
}
if (problems.length) {
  console.error("Utilidades en la app: HAY PROBLEMAS\n" + problems.slice(0, 40).join("\n"));
  process.exit(1);
}
console.log("Utilidades en la app: sin acceso al backend y sin conexiones externas.");
