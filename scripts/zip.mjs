// Escritor ZIP mínimo (deflate, sin ZIP64) para empaquetar Utilidades en el instalador.
import { closeSync, openSync, readdirSync, readFileSync, writeSync } from "node:fs";
import { join, relative } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";

/** Archivos de `dir`, con su ruta relativa y barras normales, en orden estable. */
export function listFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) out.push({ path: p, name: relative(dir, p).replaceAll("\\", "/") });
    }
  };
  walk(dir);
  return out;
}

/** Escribe `entries` ({ name, data }) en `file`. */
export function writeZip(file, entries) {
  if (entries.length >= 0xffff) throw new Error(`Demasiados archivos para un ZIP sin ZIP64: ${entries.length}`);
  const fd = openSync(file, "w");
  const central = [];
  let offset = 0;
  const put = (buf) => {
    writeSync(fd, buf);
    offset += buf.length;
  };
  // 1980-01-01: fecha fija para que el ZIP sea reproducible.
  const DOS_TIME = 0;
  const DOS_DATE = (0 << 9) | (1 << 5) | 1;
  try {
    for (const { name, data } of entries) {
      const nameBuf = Buffer.from(name, "utf8");
      const packed = deflateRawSync(data, { level: 9 });
      const stored = packed.length >= data.length;
      const body = stored ? data : packed;
      const crc = crc32(data);
      if (offset + 30 + nameBuf.length + body.length > 0xffffffff) throw new Error("El ZIP pasa de 4 GB");
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(0x0800, 6); // nombres en UTF-8
      local.writeUInt16LE(stored ? 0 : 8, 8);
      local.writeUInt16LE(DOS_TIME, 10);
      local.writeUInt16LE(DOS_DATE, 12);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(body.length, 18);
      local.writeUInt32LE(data.length, 22);
      local.writeUInt16LE(nameBuf.length, 26);
      local.writeUInt16LE(0, 28);
      const at = offset;
      put(local);
      put(nameBuf);
      put(body);
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0);
      c.writeUInt16LE(20, 4);
      c.writeUInt16LE(20, 6);
      c.writeUInt16LE(0x0800, 8);
      c.writeUInt16LE(stored ? 0 : 8, 10);
      c.writeUInt16LE(DOS_TIME, 12);
      c.writeUInt16LE(DOS_DATE, 14);
      c.writeUInt32LE(crc, 16);
      c.writeUInt32LE(body.length, 20);
      c.writeUInt32LE(data.length, 24);
      c.writeUInt16LE(nameBuf.length, 28);
      c.writeUInt32LE(at, 42);
      central.push(c, nameBuf);
    }
    const start = offset;
    for (const b of central) put(b);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(offset - start, 12);
    end.writeUInt32LE(start, 16);
    put(end);
  } finally {
    closeSync(fd);
  }
}

/** Empaqueta una carpeta entera. */
export function zipDir(dir, file, extra = []) {
  const entries = listFiles(dir).map((f) => ({ name: f.name, data: readFileSync(f.path) }));
  writeZip(file, [...extra, ...entries]);
  return entries.length + extra.length;
}
