import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanEnv, problemsOf } from "./utilities-check.mjs";

test("el entorno de compilación no lleva Vercel, Sentry ni NEXT_PUBLIC_ y apaga la telemetría", () => {
  const env = cleanEnv({ PATH: "x", VERCEL: "1", VERCEL_ENV: "production", SENTRY_AUTH_TOKEN: "t", NEXT_PUBLIC_SENTRY_DSN: "d", HOME: "h" });
  assert.deepEqual(Object.keys(env).sort(), ["HOME", "NEXT_TELEMETRY_DISABLED", "PATH"]);
  assert.equal(env.NEXT_TELEMETRY_DISABLED, "1");
});

test("se rechazan mapas, analítica de Vercel y DSN de Sentry", () => {
  assert.equal(problemsOf("_next/static/a.js.map", () => "").length, 1);
  assert.equal(problemsOf("a.js", () => 'fetch("/_vercel/insights/view")').length, 1);
  assert.equal(problemsOf("b.js", () => "https://0123456789abcdef@o1.ingest.sentry.io/42").length, 1);
  assert.equal(problemsOf("c.html", () => "<p>Sentry no aparece aquí</p>").length, 0);
  assert.equal(problemsOf("d.wasm", () => { throw new Error("no se lee"); }).length, 0);
});
