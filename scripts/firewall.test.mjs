import assert from "node:assert/strict";
import { test } from "node:test";
import { addArgs, plan, PREFIX } from "./firewall-rules.mjs";

const manifest = {
  engines: [
    { id: "ffmpeg", network: false },
    { id: "libreoffice", network: false },
    { id: "yt-dlp", network: true },
  ],
};
const fake = (dir) =>
  ({
    "E:\\eng\\ffmpeg": ["E:\\eng\\ffmpeg\\bin\\ffmpeg.exe", "E:\\eng\\ffmpeg\\bin\\ffprobe.exe"],
    "E:\\eng\\libreoffice": ["E:\\eng\\libreoffice\\program\\soffice.bin", "E:\\eng\\libreoffice\\program\\soffice.exe"],
    "E:\\eng\\yt-dlp": ["E:\\eng\\yt-dlp\\yt-dlp.exe"],
  })[dir] ?? [];

test("bloquea cada ejecutable de los motores sin red, incluidos los auxiliares", () => {
  const rules = plan(manifest, "E:\\eng", fake);
  assert.deepEqual(
    rules.map((r) => r.program),
    ["E:\\eng\\ffmpeg\\bin\\ffmpeg.exe", "E:\\eng\\ffmpeg\\bin\\ffprobe.exe", "E:\\eng\\libreoffice\\program\\soffice.bin", "E:\\eng\\libreoffice\\program\\soffice.exe"],
  );
});

test("yt-dlp no se bloquea", () => {
  assert.ok(!plan(manifest, "E:\\eng", fake).some((r) => r.program.includes("yt-dlp")));
});

test("los nombres son estables, así que repetir no duplica reglas", () => {
  const a = plan(manifest, "E:\\eng", fake).map((r) => r.name);
  const b = plan(manifest, "E:\\eng", fake).map((r) => r.name);
  assert.deepEqual(a, b);
  assert.equal(new Set(a).size, a.length);
  assert.ok(a.every((n) => n.startsWith(PREFIX)));
});

test("la regla es de salida, de bloqueo y para todos los perfiles; cada valor es un argumento", () => {
  const args = addArgs({ name: `${PREFIX}x`, program: "C:\\Program Files\\a b\\x.exe" });
  assert.ok(args.includes("dir=out") && args.includes("action=block") && args.includes("profile=any"));
  assert.ok(args.includes("program=C:\\Program Files\\a b\\x.exe"));
});

import { sendAddArgs, sendRules } from "./firewall-rules.mjs";

test("Enviar: entrada TCP y UDP en 53317, solo la app y solo redes privadas", () => {
  const rules = sendRules("C:\\Users\\u\\AppData\\Local\\Local Toolbox\\local-toolbox.exe");
  assert.deepEqual(rules.map((r) => r.protocol), ["TCP", "UDP"]);
  for (const r of rules) {
    const args = sendAddArgs(r);
    assert.ok(args.includes("dir=in") && args.includes("action=allow") && args.includes("localport=53317") && args.includes("profile=private"));
    assert.ok(args.includes(`program=${r.program}`));
    assert.ok(!args.includes("profile=any") && !args.includes("profile=public"));
  }
});
