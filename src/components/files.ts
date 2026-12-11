// Utilidades para rutas y archivos de Windows (también aceptan barras normales).

export function baseName(path: string) {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

export function dirName(path: string) {
  const i = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  return i > 0 ? path.slice(0, i) : path;
}

export function extOf(path: string) {
  const name = baseName(path);
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
}

export function stemOf(path: string) {
  const name = baseName(path);
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(0, i) : name;
}

const KINDS: Record<string, string[]> = {
  video: ["mp4", "mkv", "webm", "mov", "avi", "m4v", "wmv", "flv", "mpg", "ts"],
  audio: ["mp3", "m4a", "aac", "wav", "flac", "ogg", "opus", "wma", "aiff"],
  image: ["jpg", "jpeg", "png", "webp", "avif", "heic", "heif", "tif", "tiff", "bmp", "gif", "ico", "svg", "jxl"],
  pdf: ["pdf"],
  doc: ["docx", "doc", "odt", "rtf"],
  sheet: ["xlsx", "xls", "ods", "csv"],
  slide: ["pptx", "ppt", "odp"],
  text: ["md", "markdown", "html", "htm", "epub", "tex", "txt"],
};

export type FileKind = keyof typeof KINDS | "other";

export function kindOf(path: string): FileKind {
  const e = extOf(path);
  for (const [k, list] of Object.entries(KINDS)) if (list.includes(e)) return k as FileKind;
  return "other";
}

export function formatSize(bytes: number | null | undefined) {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString("es-ES", { maximumFractionDigits: v < 10 ? 1 : 0 })} ${units[i]}`;
}

/** Añade rutas a la lista sin repetir (Windows no distingue mayúsculas en las rutas). */
export function addPaths(current: string[], added: string[]) {
  const seen = new Set(current.map((p) => p.toLowerCase()));
  const out = current.slice();
  for (const p of added) {
    const k = p.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(p);
    }
  }
  return out;
}

export function move<T>(list: T[], from: number, to: number) {
  const copy = list.slice();
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

export function plural(n: number, one: string, many: string) {
  return n === 1 ? `1 ${one}` : `${n.toLocaleString("es-ES")} ${many}`;
}
