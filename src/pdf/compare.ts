// Comparación de texto por páginas: diff por palabras (subsecuencia común más larga).
export type PartKind = "same" | "added" | "removed";
export interface PageDiff {
  page: number;
  parts: { kind: PartKind; text: string }[];
}

function words(s: string): string[] {
  return s.split(/\s+/).filter(Boolean);
}

function diffWords(a: string[], b: string[]): PageDiff["parts"] {
  // Tabla de LCS desde el final. Páginas de texto normales: unos pocos miles de palabras.
  const n = a.length;
  const m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out: PageDiff["parts"] = [];
  const push = (kind: PartKind, w: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += " " + w;
    else out.push({ kind, text: w });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push("same", a[i]);
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) push("removed", a[i++]);
    else push("added", b[j++]);
  }
  while (i < n) push("removed", a[i++]);
  while (j < m) push("added", b[j++]);
  return out;
}

export function compare(a: string[], b: string[]): PageDiff[] {
  const pages = Math.max(a.length, b.length);
  return Array.from({ length: pages }, (_, i) => ({ page: i + 1, parts: diffWords(words(a[i] ?? ""), words(b[i] ?? "")) }));
}

export function hasChanges(d: PageDiff[]) {
  return d.some((p) => p.parts.some((x) => x.kind !== "same"));
}
