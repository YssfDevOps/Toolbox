// Proxy que rechaza y anota toda petición que le llega. El navegador va directo a localhost;
// cualquier otro destino acaba aquí, así que el registro debe quedar vacío.
// Uso: node scripts/deny-proxy.mjs <puerto> <archivo de registro>
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

export function startDenyProxy(port, log) {
  const note = (kind, target) => appendFileSync(log, `${new Date().toISOString()}\t${kind}\t${target}\n`);
  const server = createServer((req, res) => {
    note("HTTP", req.url);
    res.writeHead(403).end();
  });
  server.on("connect", (req, socket) => {
    note("CONNECT", req.url);
    socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
  });
  return new Promise((res) => server.listen(Number(port), "127.0.0.1", () => res(server)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , port, log] = process.argv;
  const server = await startDenyProxy(port, log);
  console.log(`deny-proxy en 127.0.0.1:${server.address().port}`);
}
