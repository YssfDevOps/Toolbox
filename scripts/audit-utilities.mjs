// Auditoría de Utilidades: las pruebas propias de OpenJellyKit (unitarias y de extremo a extremo
// en Edge, el mismo motor que WebView2) con todo el tráfico que no va a localhost desviado a un
// proxy que lo anota y lo rechaza. Falla si el registro del proxy no está vacío.
// Uso: node scripts/audit-utilities.mjs [--out <carpeta>] [--skip-unit]
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanEnv, PINNED } from "./utilities-check.mjs";

const argv = process.argv.slice(2);
const value = (f) => (argv.indexOf(f) >= 0 ? argv[argv.indexOf(f) + 1] : undefined);
const repo = fileURLToPath(new URL("../third_party/openjellykit/", import.meta.url));
const out = resolve(value("--out") ?? join(tmpdir(), "local-toolbox-audit"));
mkdirSync(out, { recursive: true });
const log = join(out, "proxy.log");
writeFileSync(log, "");

const head = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
if (head !== PINNED) throw new Error(`OpenJellyKit está en ${head}, no en ${PINNED}.`);
if (!existsSync(join(repo, "out", "index.html"))) throw new Error("Falta la compilación: node scripts/build-utilities.mjs");

// El proxy va en su propio proceso: las pruebas se lanzan con spawnSync, que bloquea este.
const proxyProc = spawn(process.execPath, [fileURLToPath(new URL("./deny-proxy.mjs", import.meta.url)), "0", log], { stdio: ["ignore", "pipe", "inherit"] });
const proxyPort = await new Promise((res, rej) => {
  proxyProc.stdout.on("data", (d) => {
    const m = String(d).match(/127\.0\.0\.1:(\d+)/);
    if (m) res(Number(m[1]));
  });
  proxyProc.on("exit", () => rej(new Error("El proxy no ha arrancado.")));
});
const proxyUrl = `http://127.0.0.1:${proxyPort}`;
process.on("exit", () => proxyProc.kill());
// Node también sale por el proxy (NODE_USE_ENV_PROXY), salvo hacia localhost.
const env = { ...cleanEnv(process.env), HTTP_PROXY: proxyUrl, HTTPS_PROXY: proxyUrl, NO_PROXY: "localhost,127.0.0.1,[::1]", NODE_USE_ENV_PROXY: "1" };
// Sin npx ni pnpm: se llama directamente a los programas ya instalados por build-utilities.mjs.
const tool = (script, args) => spawnSync(process.execPath, [join(repo, "node_modules", ...script.split("/")), ...args], { cwd: repo, env, stdio: "inherit" });

const summary = { commit: PINNED, date: new Date().toISOString() };

// Línea base: Edge solo, en about:blank, con el mismo proxy. Lo que aparezca aquí es tráfico del propio
// navegador (no de Utilidades); WebView2 dentro de la app no lo genera, y utilities-inapp.mjs lo comprueba.
const baselineScript = join(out, "baseline.cjs");
writeFileSync(baselineScript, `const { createRequire } = require("node:module");
const { chromium } = createRequire(${JSON.stringify(join(repo, "package.json"))})("@playwright/test");
(async () => {
  const b = await chromium.launch({ channel: "msedge", proxy: { server: ${JSON.stringify(proxyUrl)}, bypass: "localhost,127.0.0.1,[::1]" } });
  const p = await b.newPage();
  await p.goto("about:blank");
  await new Promise((r) => setTimeout(r, 8000));
  await b.close();
})();`);
spawnSync(process.execPath, [baselineScript], { cwd: repo, env, stdio: "inherit" });
const hostsOf = (lines) => new Set(lines.map((l) => l.split("\t")[2]));
const readLog = () => readFileSync(log, "utf8").trim().split("\n").filter(Boolean);
const baselineHosts = hostsOf(readLog());
summary.browserOwnHosts = [...baselineHosts];
writeFileSync(log, "");

if (!argv.includes("--skip-unit") && !(argv.includes("--reuse-unit") && existsSync(join(out, "unit.json")))) {
  tool("vitest/vitest.mjs", ["run", "--reporter=json", `--outputFile=${join(out, "unit.json")}`]);
}
if (existsSync(join(out, "unit.json"))) {
  const u = JSON.parse(readFileSync(join(out, "unit.json"), "utf8"));
  summary.unit = { total: u.numTotalTests, passed: u.numPassedTests, failed: u.numFailedTests };
}

// Configuración temporal en la raíz del submódulo (se borra al terminar): Edge, sin red.
const cfg = join(repo, "playwright.local-toolbox-audit.config.ts");
const e2eJson = join(out, "e2e.json");
writeFileSync(
  cfg,
  `import base from './playwright.config';
const proxy = { server: ${JSON.stringify(proxyUrl)}, bypass: 'localhost,127.0.0.1,[::1]' };
export default {
  ...base,
  maxFailures: undefined,
  reporter: [['json', { outputFile: ${JSON.stringify(e2eJson)} }], ['dot']],
  projects: base.projects!
    .filter((p) => p.name === 'desktop-light' || p.name === 'offline')
    .map((p) => ({ ...p, use: { ...p.use, channel: 'msedge', proxy } })),
};
`,
);
try {
  tool("@playwright/test/cli.js", ["test", "--config", cfg]);
} finally {
  rmSync(cfg, { force: true });
  proxyProc.kill();
}

// Resumen: pruebas y archivos de prueba por herramienta que pasan enteros.
const e2e = JSON.parse(readFileSync(e2eJson, "utf8"));
const files = new Map();
const walk = (suite, file) => {
  const f = suite.file ?? file;
  for (const spec of suite.specs ?? []) {
    const ok = spec.tests.every((t) => ["expected", "skipped", "flaky"].includes(t.status));
    files.set(f, (files.get(f) ?? true) && ok);
  }
  for (const s of suite.suites ?? []) walk(s, f);
};
e2e.suites.forEach((s) => walk(s));
const toolFiles = [...files].filter(([f]) => /tools[\\/]/.test(f));
summary.e2e = { ...e2e.stats, toolSpecFiles: toolFiles.length, toolSpecFilesPassing: toolFiles.filter(([, ok]) => ok).length };
summary.failingToolSpecs = toolFiles.filter(([, ok]) => !ok).map(([f]) => f.replaceAll("\\", "/"));
const all = readLog();
const blocked = all.filter((l) => !baselineHosts.has(l.split("\t")[2]));
summary.browserOwnRequests = all.length - blocked.length;
summary.blockedRequests = blocked;
writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ ...summary, failingToolSpecs: summary.failingToolSpecs.length, blockedRequests: blocked.length }, null, 2));
if (blocked.length) {
  console.error(`Peticiones fuera del PC durante la auditoría (${blocked.length}):\n` + blocked.slice(0, 30).join("\n"));
  process.exit(1);
}
console.log(`Auditoría de Utilidades: ninguna petición fuera del PC. Resumen en ${join(out, "summary.json")}`);
