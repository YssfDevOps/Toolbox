import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { request } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { startDenyProxy } from "./deny-proxy.mjs";

test("el proxy rechaza HTTP y CONNECT, y anota el destino", async () => {
  const log = join(mkdtempSync(join(tmpdir(), "deny-")), "proxy.log");
  const server = await startDenyProxy(0, log);
  const port = server.address().port;
  const status = await new Promise((res) => request({ host: "127.0.0.1", port, path: "http://example.com/x" }, (r) => res(r.statusCode)).end());
  assert.equal(status, 403);
  const reply = await new Promise((res) => {
    const s = connect(port, "127.0.0.1", () => s.write("CONNECT example.org:443 HTTP/1.1\r\nHost: example.org:443\r\n\r\n"));
    let d = "";
    s.on("data", (c) => (d += c));
    s.on("close", () => res(d));
  });
  assert.match(reply, /403/);
  server.close();
  const lines = readFileSync(log, "utf8").trim().split("\n");
  assert.ok(lines[0].includes("HTTP\thttp://example.com/x"));
  assert.ok(lines[1].includes("CONNECT\texample.org:443"));
});
