// pdf.js empaquetado en local: sin CDN y sin XFA. La CSP de la app no permite eval.
// Se carga solo al abrir el primer PDF: así la app arranca antes.
import type { PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

let lib: Promise<typeof import("pdfjs-dist")> | null = null;
function pdfjs() {
  return (lib ??= import("pdfjs-dist").then((m) => {
    m.GlobalWorkerOptions.workerSrc = workerUrl;
    return m;
  }));
}

export type Doc = PDFDocumentProxy;

export interface PageInfo {
  width: number;
  height: number;
  rotation: number;
}

export async function openPdf(data: Uint8Array): Promise<Doc> {
  return (await pdfjs()).getDocument({
    data,
    enableXfa: false,
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    wasmUrl: "/pdfjs/wasm/",
    iccUrl: "/pdfjs/iccs/",
  }).promise;
}

export async function pageInfo(doc: Doc, n: number): Promise<PageInfo> {
  const page = await doc.getPage(n);
  const [x0, y0, x1, y1] = page.view;
  return { width: x1 - x0, height: y1 - y0, rotation: page.rotate };
}

/** Imagen de la página `n` con la anchura indicada en píxeles. */
export async function renderPage(doc: Doc, n: number, width: number): Promise<{ url: string; scale: number }> {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const scale = width / base.width;
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport }).promise;
  return { url: canvas.toDataURL("image/png"), scale };
}

/** Texto de cada página, para Comparar. */
export async function pageTexts(doc: Doc): Promise<string[]> {
  const out: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    out.push(tc.items.map((it) => ("str" in it ? it.str : "")).join(" "));
  }
  return out;
}

/** Explicación para personas de por qué no se abre un PDF. */
export function pdfError(e: unknown): string {
  const name = (e as { name?: string } | null)?.name ?? "";
  if (name === "PasswordException") return "Este PDF tiene contraseña. Quítasela primero con la herramienta «Quitar contraseña» y vuelve a intentarlo.";
  if (name === "InvalidPDFException") return "No se puede abrir: el archivo está vacío, dañado o no es un PDF de verdad. Prueba con «Reparar».";
  return `No se ha podido abrir el PDF (${e instanceof Error ? e.message : String(e)}).`;
}
