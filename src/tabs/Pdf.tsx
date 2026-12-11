import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, type PdfOp } from "../api";
import DropZone, { baseName } from "../components/DropZone";
import JobList from "../components/JobList";
import OutputPicker from "../components/OutputPicker";
import BoxCanvas from "../pdf/BoxCanvas";
import { compare, hasChanges, type PageDiff } from "../pdf/compare";
import { toPdfArea, type Rect } from "../pdf/coords";
import PageGrid from "../pdf/PageGrid";
import { openPdf, pageInfo, pageTexts, renderPage, type Doc, type PageInfo } from "../pdf/pdfjs";

type Accept = "pdf" | "pdfs" | "images" | "office" | "html" | "two";

interface Tool {
  id: string;
  label: string;
  hint: string;
  accept: Accept;
}

const GROUPS: { name: string; tools: Tool[] }[] = [
  {
    name: "Organizar",
    tools: [
      { id: "merge", label: "Unir", hint: "Junta varios PDF en uno", accept: "pdfs" },
      { id: "split", label: "Dividir", hint: "Corta un PDF en varios", accept: "pdf" },
      { id: "extract", label: "Extraer páginas", hint: "Saca las páginas que elijas", accept: "pdf" },
      { id: "reorder", label: "Ordenar páginas", hint: "Cambia el orden arrastrando", accept: "pdf" },
      { id: "remove", label: "Quitar páginas", hint: "Borra las páginas que elijas", accept: "pdf" },
      { id: "rotate", label: "Girar", hint: "Gira todas las páginas", accept: "pdf" },
    ],
  },
  {
    name: "Optimizar",
    tools: [
      { id: "compress", label: "Comprimir", hint: "Reduce el tamaño", accept: "pdf" },
      { id: "repair", label: "Reparar", hint: "Intenta recuperar un PDF dañado", accept: "pdf" },
      { id: "ocr", label: "OCR", hint: "Hace buscable un PDF escaneado", accept: "pdf" },
    ],
  },
  {
    name: "Editar",
    tools: [
      { id: "watermark", label: "Marca de agua", hint: "Añade un texto en diagonal", accept: "pdf" },
      { id: "pageNumbers", label: "Numerar páginas", hint: "Añade el número de página", accept: "pdf" },
      { id: "redact", label: "Censurar", hint: "Borra de verdad texto o zonas", accept: "pdf" },
    ],
  },
  {
    name: "Seguridad",
    tools: [
      { id: "protect", label: "Proteger", hint: "Pide contraseña para abrirlo", accept: "pdf" },
      { id: "unprotect", label: "Quitar contraseña", hint: "Si conoces la contraseña", accept: "pdf" },
      { id: "sign", label: "Firmar", hint: "Con una imagen o un certificado", accept: "pdf" },
    ],
  },
  {
    name: "Convertir",
    tools: [
      { id: "toImages", label: "PDF a imágenes", hint: "Una imagen por página", accept: "pdf" },
      { id: "fromImages", label: "Imágenes a PDF", hint: "Una página por imagen", accept: "images" },
      { id: "toWord", label: "PDF a Word", hint: "DOCX editable", accept: "pdf" },
      { id: "toPowerPoint", label: "PDF a PowerPoint", hint: "PPTX", accept: "pdf" },
      { id: "toExcel", label: "PDF a Excel", hint: "Tablas a XLSX", accept: "pdf" },
      { id: "fromOffice", label: "Office a PDF", hint: "Word, Excel, PowerPoint…", accept: "office" },
      { id: "fromHtml", label: "HTML a PDF", hint: "Página guardada a PDF", accept: "html" },
    ],
  },
  {
    name: "Comparar",
    tools: [{ id: "compare", label: "Comparar", hint: "Diferencias de texto entre dos PDF", accept: "two" }],
  },
];

const ALL = GROUPS.flatMap((g) => g.tools);

/** Lo que el motor nativo no hace, y sí está en Utilidades (en el navegador integrado). */
const IN_UTILITIES = [
  { path: "/pdf/crop-pdf/", label: "Recortar", hint: "Recorta los márgenes de las páginas" },
  { path: "/pdf/fill-pdf-form/", label: "Rellenar formulario", hint: "Escribe en los campos de un PDF" },
  { path: "/pdf/pdf-editor/", label: "Editor", hint: "Texto, formas y notas sobre el PDF" },
  { path: "/pdf/grayscale-pdf/", label: "Escala de grises", hint: "Quita el color" },
  { path: "/pdf/invert-pdf-colors/", label: "Invertir colores", hint: "Modo oscuro para leer" },
  { path: "/pdf/pdf-metadata-editor/", label: "Metadatos", hint: "Título, autor y fechas" },
  { path: "/pdf/pdf-n-up/", label: "Varias por hoja", hint: "2, 4 o más páginas en una" },
  { path: "/pdf/compare-pdfs/", label: "Diferencias visuales", hint: "Superpone dos PDF y marca lo que cambia de aspecto" },
];

const EXTS: Record<Exclude<Accept, "two">, { name: string; exts: string[]; reject: string }> = {
  pdf: { name: "PDF", exts: ["pdf"], reject: "no son PDF" },
  pdfs: { name: "PDF", exts: ["pdf"], reject: "no son PDF" },
  images: { name: "Imágenes", exts: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff"], reject: "no son imágenes" },
  office: {
    name: "Documentos",
    exts: ["docx", "doc", "odt", "rtf", "txt", "xlsx", "xls", "ods", "csv", "pptx", "ppt", "odp"],
    reject: "no son documentos de Office",
  },
  html: { name: "HTML", exts: ["html", "htm"], reject: "no son HTML" },
};

const ACTION: Record<string, string> = {
  merge: "Unir PDF",
  split: "Dividir PDF",
  extract: "Extraer páginas",
  reorder: "Guardar el nuevo orden",
  remove: "Quitar páginas",
  rotate: "Girar PDF",
  compress: "Comprimir PDF",
  repair: "Reparar PDF",
  ocr: "Reconocer texto",
  watermark: "Añadir marca de agua",
  pageNumbers: "Numerar páginas",
  redact: "Censurar PDF",
  protect: "Proteger PDF",
  unprotect: "Quitar contraseña",
  sign: "Firmar PDF",
  toImages: "Convertir a imágenes",
  fromImages: "Crear PDF",
  toWord: "Convertir a Word",
  toPowerPoint: "Convertir a PowerPoint",
  toExcel: "Convertir a Excel",
  fromOffice: "Convertir a PDF",
  fromHtml: "Convertir a PDF",
};

const ext = (p: string) => p.split(".").pop()?.toLowerCase() ?? "";

export default function Pdf() {
  const [toolId, setToolId] = useState<string | null>(null);
  const tool = ALL.find((t) => t.id === toolId);
  return (
    <>
      <h1>PDF</h1>
      {!tool ? (
        <>
          <p className="lede">Todo se hace en este PC con un motor de PDF interno, sin conexión.</p>
          {GROUPS.map((g) => (
            <section key={g.name} className="tool-group" aria-labelledby={`grp-${g.name}`}>
              <h2 id={`grp-${g.name}`}>{g.name}</h2>
              <div className="tool-cards">
                {g.tools.map((t) => (
                  <button key={t.id} type="button" className="tool-card" onClick={() => setToolId(t.id)}>
                    <span className="tool-name">{t.label}</span>
                    <span className="tool-hint">{t.hint}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
          <section className="tool-group" aria-labelledby="grp-utilidades">
            <h2 id="grp-utilidades">Más en Utilidades</h2>
            <div className="tool-cards">
              {IN_UTILITIES.map((t) => (
                <button key={t.path} type="button" className="tool-card" onClick={() => api.utilitiesOpen(t.path).catch(() => {})}>
                  <span className="tool-name">{t.label}</span>
                  <span className="tool-hint">{t.hint}</span>
                </button>
              ))}
            </div>
          </section>
        </>
      ) : (
        <>
          <button type="button" className="ghost back" onClick={() => setToolId(null)}>
            ← Todas las herramientas de PDF
          </button>
          <h2>{tool.label}</h2>
          <p className="lede">{tool.hint}.</p>
          {tool.accept === "two" ? <Compare onOcr={() => setToolId("ocr")} /> : <ToolPanel key={tool.id} tool={tool} />}
        </>
      )}
      <JobList kind="pdf" />
    </>
  );
}

/** Documento abierto con pdf.js: número de páginas y miniaturas, cargadas poco a poco. */
function usePdfDoc(path: string | null, thumbWidth: number) {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setDoc(null);
    setThumbs({});
    setError(null);
    if (!path) return;
    let alive = true;
    (async () => {
      try {
        const d = await openPdf(await api.readPdf(path));
        if (!alive) return;
        setDoc(d);
        for (let i = 1; i <= d.numPages && alive; i++) {
          const { url } = await renderPage(d, i, thumbWidth);
          if (alive) setThumbs((t) => ({ ...t, [i]: url }));
        }
      } catch (e) {
        if (alive) setError(`No se ha podido abrir el PDF: ${String(e)}`);
      }
    })();
    return () => {
      alive = false;
    };
  }, [path, thumbWidth]);
  return { doc, thumbs, error };
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}

function ToolPanel({ tool }: { tool: Tool }) {
  const accept = EXTS[tool.accept as Exclude<Accept, "two">];
  const multiple = tool.accept === "pdfs" || tool.accept === "images";
  const [files, setFiles] = useState<string[]>([]);
  const [rejected, setRejected] = useState(0);
  const [outDir, setOutDir] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  // Opciones de cada herramienta.
  const [afterPages, setAfterPages] = useState("");
  const [order, setOrder] = useState<number[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [angle, setAngle] = useState<90 | 180 | 270>(90);
  const [level, setLevel] = useState(5);
  const [langs, setLangs] = useState<string[]>(["spa"]);
  const [wmText, setWmText] = useState("");
  const [opacity, setOpacity] = useState(30);
  const [position, setPosition] = useState(8);
  const [start, setStart] = useState(1);
  const [redactMode, setRedactMode] = useState<"words" | "areas">("words");
  const [words, setWords] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [signMode, setSignMode] = useState<"image" | "cert">("image");
  const [sigImage, setSigImage] = useState<string | null>(null);
  const [p12, setP12] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [imgFormat, setImgFormat] = useState<"png" | "jpg">("png");
  const [dpi, setDpi] = useState(150);
  const [page, setPage] = useState(1);
  const [boxes, setBoxes] = useState<Rect[]>([]);
  const [view, setView] = useState<{ url: string; scale: number; info: PageInfo } | null>(null);

  const needsGrid = ["extract", "reorder", "remove"].includes(tool.id);
  const needsCanvas = (tool.id === "redact" && redactMode === "areas") || (tool.id === "sign" && signMode === "image");
  const { doc, thumbs, error: docError } = usePdfDoc(needsGrid || needsCanvas ? (files[0] ?? null) : null, needsGrid ? 120 : 64);

  useEffect(() => {
    if (doc) setOrder(Array.from({ length: doc.numPages }, (_, i) => i + 1));
    setSelected([]);
  }, [doc]);

  useEffect(() => {
    setView(null);
    setBoxes([]);
    if (!doc || !needsCanvas) return;
    let alive = true;
    (async () => {
      const info = await pageInfo(doc, page);
      const r = await renderPage(doc, page, 560);
      if (alive) setView({ ...r, info });
    })();
    return () => {
      alive = false;
    };
  }, [doc, page, needsCanvas]);

  const onFiles = useCallback(
    (paths: string[]) => {
      const ok = paths.filter((p) => accept.exts.includes(ext(p)));
      setRejected(paths.length - ok.length);
      setFiles(multiple ? ok : ok.slice(0, 1));
      setError(null);
      setSent(false);
    },
    [accept, multiple],
  );

  function build(): PdfOp | string {
    const areas = () =>
      view ? boxes.map((b) => ({ page, ...toPdfArea(b, view.info, view.info.rotation, view.scale) })) : [];
    switch (tool.id) {
      case "merge":
        return files.length < 2 ? "Elige al menos dos PDF." : { op: "merge" };
      case "split":
        return afterPages.trim() ? { op: "split", afterPages: afterPages.trim() } : "Indica después de qué páginas cortar.";
      case "extract":
        return selected.length ? { op: "extract", pages: selected.join(",") } : "Marca alguna página.";
      case "remove":
        if (!selected.length) return "Marca alguna página.";
        return selected.length === order.length ? "No se pueden quitar todas las páginas." : { op: "remove", pages: selected.join(",") };
      case "reorder":
        return order.length ? { op: "reorder", order: order.join(",") } : "Espera a que se carguen las páginas.";
      case "rotate":
        return { op: "rotate", angle };
      case "compress":
        return { op: "compress", level };
      case "repair":
        return { op: "repair" };
      case "ocr":
        return langs.length ? { op: "ocr", langs } : "Elige al menos un idioma.";
      case "watermark":
        return wmText.trim() ? { op: "watermark", text: wmText.trim(), opacity: opacity / 100 } : "Escribe el texto de la marca.";
      case "pageNumbers":
        return { op: "pageNumbers", position, start };
      case "redact": {
        if (redactMode === "words") {
          const list = words.split("\n").map((w) => w.trim()).filter(Boolean);
          return list.length ? { op: "redactText", words: list } : "Escribe al menos una palabra.";
        }
        const a = areas();
        return a.length ? { op: "redactAreas", areas: a } : "Dibuja al menos una zona sobre la página.";
      }
      case "protect":
        if (!password) return "Escribe una contraseña.";
        return password === password2 ? { op: "protect", password } : "Las contraseñas no coinciden.";
      case "unprotect":
        return { op: "unprotect", password };
      case "sign": {
        if (signMode === "cert") {
          if (!p12) return "Elige tu certificado (.p12 o .pfx).";
          return { op: "signCert", p12, password, reason: reason.trim() };
        }
        if (!sigImage) return "Elige la imagen de tu firma.";
        const [a] = areas();
        if (!a || !view) return "Dibuja en la página dónde va la firma.";
        // El sello se coloca desde la esquina inferior izquierda.
        return { op: "signImage", image: sigImage, page, x: a.x, y: view.info.height - a.y - a.height, height: a.height };
      }
      case "toImages":
        return { op: "toImages", format: imgFormat, dpi };
      default:
        return { op: tool.id } as PdfOp;
    }
  }

  async function run() {
    const op = build();
    if (typeof op === "string") return setError(op);
    try {
      await api.pdfStart(files, op, outDir);
      setError(null);
      setSent(true);
      setPassword("");
      setPassword2("");
    } catch (e) {
      setError(String(e));
    }
  }

  const move = (i: number, d: number) => {
    const copy = files.slice();
    [copy[i], copy[i + d]] = [copy[i + d], copy[i]];
    setFiles(copy);
  };

  return (
    <div className="tool-panel">
      <DropZone
        files={multiple ? [] : files}
        onFiles={onFiles}
        hint={multiple ? `Suelta aquí los archivos (${accept.name}).` : `Suelta aquí el archivo (${accept.name}).`}
      />
      {rejected > 0 && <p className="notice">Se han ignorado {rejected} archivos que {accept.reject}.</p>}
      {multiple && files.length > 0 && (
        <ol className="order-list" aria-label="Orden">
          {files.map((f, i) => (
            <li key={f}>
              <span title={f}>{baseName(f)}</span>
              <button type="button" className="ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Subir ${baseName(f)}`}>
                ↑
              </button>
              <button
                type="button"
                className="ghost"
                disabled={i === files.length - 1}
                onClick={() => move(i, 1)}
                aria-label={`Bajar ${baseName(f)}`}
              >
                ↓
              </button>
              <button type="button" className="ghost" onClick={() => setFiles(files.filter((x) => x !== f))} aria-label={`Quitar ${baseName(f)}`}>
                ✕
              </button>
            </li>
          ))}
        </ol>
      )}

      {files.length > 0 && (
        <div className="options">
          {docError && <p className="job-error">{docError}</p>}
          {tool.id === "split" && (
            <Field id="opt-split" label="Cortar después de las páginas (por ejemplo 2,5)">
              <input id="opt-split" value={afterPages} onChange={(e) => setAfterPages(e.target.value)} inputMode="numeric" />
            </Field>
          )}
          {needsGrid &&
            (order.length ? (
              <PageGrid
                order={order}
                onOrder={setOrder}
                selected={tool.id === "reorder" ? undefined : selected}
                onSelect={setSelected}
                thumbs={thumbs}
              />
            ) : (
              <p className="muted">Cargando páginas…</p>
            ))}
          {tool.id === "rotate" && (
            <Field id="opt-angle" label="Giro">
              <select id="opt-angle" value={angle} onChange={(e) => setAngle(Number(e.target.value) as 90 | 180 | 270)}>
                <option value={90}>90° a la derecha</option>
                <option value={180}>180°</option>
                <option value={270}>90° a la izquierda</option>
              </select>
            </Field>
          )}
          {tool.id === "compress" && (
            <Field id="opt-level" label="Compresión">
              <select id="opt-level" value={level} onChange={(e) => setLevel(Number(e.target.value))}>
                <option value={2}>Ligera (mejor calidad)</option>
                <option value={5}>Media</option>
                <option value={8}>Fuerte (archivo más pequeño)</option>
              </select>
            </Field>
          )}
          {tool.id === "ocr" && (
            <fieldset className="checks">
              <legend>Idiomas del documento</legend>
              {[
                ["spa", "Español"],
                ["eng", "Inglés"],
              ].map(([code, name]) => (
                <label key={code}>
                  <input
                    type="checkbox"
                    checked={langs.includes(code)}
                    onChange={(e) => setLangs(e.target.checked ? [...langs, code] : langs.filter((l) => l !== code))}
                  />
                  {name}
                </label>
              ))}
            </fieldset>
          )}
          {tool.id === "watermark" && (
            <>
              <Field id="opt-wm" label="Texto">
                <input id="opt-wm" value={wmText} onChange={(e) => setWmText(e.target.value)} placeholder="BORRADOR" />
              </Field>
              <Field id="opt-op" label={`Opacidad: ${opacity} %`}>
                <input id="opt-op" type="range" min={5} max={100} step={5} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} />
              </Field>
            </>
          )}
          {tool.id === "pageNumbers" && (
            <>
              <Field id="opt-pos" label="Posición">
                <select id="opt-pos" value={position} onChange={(e) => setPosition(Number(e.target.value))}>
                  <option value={7}>Abajo a la izquierda</option>
                  <option value={8}>Abajo en el centro</option>
                  <option value={9}>Abajo a la derecha</option>
                  <option value={1}>Arriba a la izquierda</option>
                  <option value={2}>Arriba en el centro</option>
                  <option value={3}>Arriba a la derecha</option>
                </select>
              </Field>
              <Field id="opt-start" label="Primer número">
                <input id="opt-start" type="number" min={1} value={start} onChange={(e) => setStart(Math.max(1, Number(e.target.value)))} />
              </Field>
            </>
          )}
          {tool.id === "redact" && (
            <>
              <fieldset className="checks">
                <legend>Qué censurar</legend>
                <label>
                  <input type="radio" name="redact" checked={redactMode === "words"} onChange={() => setRedactMode("words")} />
                  Palabras o frases
                </label>
                <label>
                  <input type="radio" name="redact" checked={redactMode === "areas"} onChange={() => setRedactMode("areas")} />
                  Zonas dibujadas
                </label>
              </fieldset>
              {redactMode === "words" ? (
                <Field id="opt-words" label="Palabras o frases, una por línea">
                  <textarea id="opt-words" rows={4} value={words} onChange={(e) => setWords(e.target.value)} />
                </Field>
              ) : (
                <PageCanvas doc={doc} page={page} setPage={setPage} view={view} boxes={boxes} setBoxes={setBoxes} single={false} />
              )}
              <p className="muted">El texto censurado se elimina del archivo; no solo se tapa. Con zonas, las páginas se convierten en imagen.</p>
            </>
          )}
          {(tool.id === "protect" || tool.id === "unprotect" || (tool.id === "sign" && signMode === "cert")) && (
            <Field id="opt-pw" label={tool.id === "sign" ? "Contraseña del certificado" : "Contraseña"}>
              <input id="opt-pw" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          )}
          {tool.id === "protect" && (
            <Field id="opt-pw2" label="Repite la contraseña">
              <input id="opt-pw2" type="password" autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} />
            </Field>
          )}
          {tool.id === "sign" && (
            <>
              <fieldset className="checks">
                <legend>Tipo de firma</legend>
                <label>
                  <input type="radio" name="sign" checked={signMode === "image"} onChange={() => setSignMode("image")} />
                  Imagen de mi firma
                </label>
                <label>
                  <input type="radio" name="sign" checked={signMode === "cert"} onChange={() => setSignMode("cert")} />
                  Certificado digital (.p12 / .pfx)
                </label>
              </fieldset>
              {signMode === "image" ? (
                <>
                  <div className="row">
                    <button
                      type="button"
                      className="secondary"
                      onClick={async () => setSigImage((await api.pickFilesOf("Imágenes", ["png", "jpg", "jpeg"], false))[0] ?? sigImage)}
                    >
                      {sigImage ? `Firma: ${baseName(sigImage)}` : "Elegir imagen de la firma"}
                    </button>
                  </div>
                  <PageCanvas doc={doc} page={page} setPage={setPage} view={view} boxes={boxes} setBoxes={setBoxes} single />
                </>
              ) : (
                <>
                  <div className="row">
                    <button
                      type="button"
                      className="secondary"
                      onClick={async () => setP12((await api.pickFilesOf("Certificados", ["p12", "pfx"], false))[0] ?? p12)}
                    >
                      {p12 ? `Certificado: ${baseName(p12)}` : "Elegir certificado"}
                    </button>
                  </div>
                  <Field id="opt-reason" label="Motivo (opcional)">
                    <input id="opt-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
                  </Field>
                </>
              )}
            </>
          )}
          {tool.id === "toImages" && (
            <>
              <Field id="opt-fmt" label="Formato">
                <select id="opt-fmt" value={imgFormat} onChange={(e) => setImgFormat(e.target.value as "png" | "jpg")}>
                  <option value="png">PNG</option>
                  <option value="jpg">JPG</option>
                </select>
              </Field>
              <Field id="opt-dpi" label="Resolución">
                <select id="opt-dpi" value={dpi} onChange={(e) => setDpi(Number(e.target.value))}>
                  <option value={72}>Pantalla (72 ppp)</option>
                  <option value={150}>Normal (150 ppp)</option>
                  <option value={300}>Impresión (300 ppp)</option>
                </select>
              </Field>
            </>
          )}
          <OutputPicker dir={outDir} onChange={setOutDir} />
          <button type="button" className="primary" onClick={run}>
            {ACTION[tool.id]}
          </button>
          {error && (
            <p className="job-error" role="alert">
              {error}
            </p>
          )}
          {sent && !error && <p role="status">En marcha. El resultado aparece abajo.</p>}
        </div>
      )}
    </div>
  );
}

function PageCanvas(props: {
  doc: Doc | null;
  page: number;
  setPage: (n: number) => void;
  view: { url: string; scale: number; info: PageInfo } | null;
  boxes: Rect[];
  setBoxes: (b: Rect[]) => void;
  single: boolean;
}) {
  const { doc, page, setPage, view, boxes, setBoxes, single } = props;
  if (!doc) return <p className="muted">Cargando el PDF…</p>;
  const w = view ? Math.round(view.info.rotation % 180 ? view.info.height * view.scale : view.info.width * view.scale) : 0;
  const h = view ? Math.round(view.info.rotation % 180 ? view.info.width * view.scale : view.info.height * view.scale) : 0;
  return (
    <>
      <Field id="opt-page" label={`Página (1 a ${doc.numPages})`}>
        <input
          id="opt-page"
          type="number"
          min={1}
          max={doc.numPages}
          value={page}
          onChange={(e) => setPage(Math.min(doc.numPages, Math.max(1, Number(e.target.value))))}
        />
      </Field>
      <p className="muted">{single ? "Dibuja un recuadro donde quieras la firma." : "Dibuja recuadros sobre lo que quieras censurar."}</p>
      {view ? (
        <BoxCanvas
          src={view.url}
          width={w}
          height={h}
          boxes={boxes}
          onChange={setBoxes}
          single={single}
          label={`Página ${page}`}
        />
      ) : (
        <p className="muted">Cargando la página…</p>
      )}
    </>
  );
}

function Compare({ onOcr }: { onOcr: () => void }) {
  const [a, setA] = useState<string | null>(null);
  const [b, setB] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PageDiff[] | null>(null);
  const [scanned, setScanned] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function pick(set: (p: string) => void) {
    const [p] = await api.pickFilesOf("PDF", ["pdf"], false);
    if (p) {
      set(p);
      setResult(null);
      setScanned(null);
    }
  }

  async function run() {
    if (!a || !b) return setError("Elige los dos PDF.");
    setBusy(true);
    setError(null);
    setScanned(null);
    try {
      const ta = await pageTexts(await openPdf(await api.readPdf(a)));
      const tb = await pageTexts(await openPdf(await api.readPdf(b)));
      const empty = (t: string[]) => t.every((x) => !x.trim());
      if (empty(ta) || empty(tb)) {
        setScanned(baseName(empty(ta) ? a : b));
        setResult(null);
      } else setResult(compare(ta, tb));
    } catch (e) {
      setError(`No se ha podido leer el PDF: ${String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tool-panel">
      <div className="row">
        <button type="button" className="secondary" onClick={() => pick(setA)} aria-label="Elegir el PDF original">
          {a ? `Original: ${baseName(a)}` : "Elegir el PDF original"}
        </button>
        <button type="button" className="secondary" onClick={() => pick(setB)} aria-label="Elegir el PDF nuevo">
          {b ? `Nuevo: ${baseName(b)}` : "Elegir el PDF nuevo"}
        </button>
      </div>
      <button type="button" className="primary" disabled={busy} onClick={run}>
        {busy ? "Comparando…" : "Comparar PDF"}
      </button>
      {error && <p className="job-error">{error}</p>}
      {scanned && (
        <p className="notice">
          {scanned} no tiene texto: parece un escaneado. Pásalo antes por OCR y compara el resultado.{" "}
          <button type="button" className="secondary" onClick={onOcr}>
            Hacer OCR primero
          </button>
        </p>
      )}
      {result && !hasChanges(result) && <p role="status">Los dos PDF tienen el mismo texto.</p>}
      {result && hasChanges(result) && (
        <div className="diff">
          {result
            .filter((p) => p.parts.some((x) => x.kind !== "same"))
            .map((p) => (
              <section key={p.page} className="diff-page" aria-label={`Página ${p.page}`}>
                <h3>Página {p.page}</h3>
                <div className="diff-cols">
                  <div>
                    <p className="diff-head">Original</p>
                    <p>
                      {p.parts
                        .filter((x) => x.kind !== "added")
                        .map((x, i) => (
                          <span key={i} className={x.kind === "removed" ? "diff-removed" : undefined}>
                            {x.text}{" "}
                          </span>
                        ))}
                    </p>
                  </div>
                  <div>
                    <p className="diff-head">Nuevo</p>
                    <p>
                      {p.parts
                        .filter((x) => x.kind !== "removed")
                        .map((x, i) => (
                          <span key={i} className={x.kind === "added" ? "diff-added" : undefined}>
                            {x.text}{" "}
                          </span>
                        ))}
                    </p>
                  </div>
                </div>
              </section>
            ))}
        </div>
      )}
    </div>
  );
}
