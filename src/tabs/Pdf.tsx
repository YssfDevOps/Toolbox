import {
  ArrowDownUp, Check, ChevronRight, Combine, Contrast, Crop, Droplet, EyeOff, FileInput, FileText, FileMinus, FileOutput, FileType, FormInput, GitCompare, Globe, Hash,
  ImagePlus, Images, Layers, LayoutGrid, Lock, LockOpen, Minimize2, PencilRuler, PenLine, Presentation, RotateCw, ScanText, Scissors, Search, Sheet,
  ShieldCheck, SunMoon, Tags, Wrench,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api, type PdfOp } from "../api";
import ActionBar from "../components/ActionBar";
import FileTray, { type Accept } from "../components/FileTray";
import { baseName, stemOf } from "../components/files";
import { SideCard, Split } from "../components/Layout";
import { SectionResults } from "../components/Results";
import { Gate } from "../components/Setup";
import BoxCanvas from "../pdf/BoxCanvas";
import { compare, hasChanges, type PageDiff } from "../pdf/compare";
import { toPdfArea, type Rect } from "../pdf/coords";
import PageGrid from "../pdf/PageGrid";
import { openPdf, pageInfo, pageTexts, pdfError, renderPage, type Doc, type PageInfo } from "../pdf/pdfjs";

type AcceptKind = "pdf" | "pdfs" | "images" | "office" | "html" | "two";

interface Tool {
  id: string;
  label: string;
  hint: string;
  accept: AcceptKind;
  icon: ReactNode;
  /** Sufijo del nombre automático (como en el motor); `null`: varios archivos de salida. */
  suffix: string | null;
  ext: string;
  action: string;
}

const T = (id: string, label: string, hint: string, accept: AcceptKind, icon: ReactNode, suffix: string | null, action: string, ext = "pdf"): Tool => ({
  id, label, hint, accept, icon, suffix, action, ext,
});

const GROUPS: { name: string; tools: Tool[] }[] = [
  {
    name: "Organizar",
    tools: [
      T("merge", "Unir", "Junta varios PDF en uno, en el orden que elijas", "pdfs", <Combine size={18} />, "", "Unir PDF"),
      T("split", "Dividir", "Corta un PDF en varios archivos", "pdf", <Scissors size={18} />, null, "Dividir PDF"),
      T("extract", "Extraer páginas", "Guarda solo las páginas que marques", "pdf", <FileOutput size={18} />, "extraido", "Extraer páginas"),
      T("reorder", "Ordenar páginas", "Arrastra las páginas a su sitio", "pdf", <ArrowDownUp size={18} />, "reordenado", "Guardar en este orden"),
      T("remove", "Quitar páginas", "Borra las páginas que marques", "pdf", <FileMinus size={18} />, "sin-paginas", "Quitar páginas"),
      T("rotate", "Girar", "Gira todas las páginas", "pdf", <RotateCw size={18} />, "girado", "Girar PDF"),
    ],
  },
  {
    name: "Optimizar",
    tools: [
      T("compress", "Comprimir", "Reduce el tamaño del archivo", "pdf", <Minimize2 size={18} />, "comprimido", "Comprimir PDF"),
      T("repair", "Reparar", "Intenta recuperar un PDF dañado", "pdf", <Wrench size={18} />, "reparado", "Reparar PDF"),
      T("ocr", "Reconocer texto (OCR)", "Hace que un escaneado se pueda buscar y copiar", "pdf", <ScanText size={18} />, "ocr", "Reconocer texto"),
    ],
  },
  {
    name: "Editar",
    tools: [
      T("watermark", "Marca de agua", "Añade un texto en diagonal en cada página", "pdf", <Droplet size={18} />, "marca-de-agua", "Añadir marca de agua"),
      T("pageNumbers", "Numerar páginas", "Añade el número en cada página", "pdf", <Hash size={18} />, "numerado", "Numerar páginas"),
      T("redact", "Censurar", "Elimina de verdad texto o zonas", "pdf", <EyeOff size={18} />, "censurado", "Censurar PDF"),
    ],
  },
  {
    name: "Seguridad",
    tools: [
      T("protect", "Proteger con contraseña", "Pide una contraseña para abrirlo", "pdf", <Lock size={18} />, "protegido", "Proteger PDF"),
      T("unprotect", "Quitar contraseña", "Si conoces la contraseña", "pdf", <LockOpen size={18} />, "sin-contrasena", "Quitar contraseña"),
      T("sign", "Firmar", "Con la imagen de tu firma o un certificado", "pdf", <PenLine size={18} />, "firmado", "Firmar PDF"),
    ],
  },
  {
    name: "Convertir",
    tools: [
      T("toImages", "PDF a imágenes", "Una imagen por página", "pdf", <Images size={18} />, null, "Convertir a imágenes", "png"),
      T("fromImages", "Imágenes a PDF", "Una página por imagen", "images", <ImagePlus size={18} />, "", "Crear PDF"),
      T("toWord", "PDF a Word", "Documento DOCX editable", "pdf", <FileType size={18} />, "", "Convertir a Word", "docx"),
      T("toPowerPoint", "PDF a PowerPoint", "Presentación PPTX", "pdf", <Presentation size={18} />, "", "Convertir a PowerPoint", "pptx"),
      T("toExcel", "PDF a Excel", "Las tablas, a una hoja XLSX", "pdf", <Sheet size={18} />, "", "Convertir a Excel", "xlsx"),
      T("fromOffice", "Office a PDF", "Word, Excel, PowerPoint u OpenDocument", "office", <FileInput size={18} />, "", "Convertir a PDF"),
      T("fromHtml", "HTML a PDF", "Una página web guardada", "html", <Globe size={18} />, "", "Convertir a PDF"),
    ],
  },
  {
    name: "Comparar",
    tools: [T("compare", "Comparar textos", "Qué ha cambiado entre dos versiones", "two", <GitCompare size={18} />, null, "Comparar")],
  },
];

const ALL = GROUPS.flatMap((g) => g.tools);

/** Lo que el motor no hace y sí está en Utilidades (se abre en su ventana). */
const IN_UTILITIES = [
  { path: "/pdf/pdf-editor/", label: "Editor", hint: "Texto, formas y notas sobre el PDF", icon: <PencilRuler size={18} /> },
  { path: "/pdf/fill-pdf-form/", label: "Rellenar formulario", hint: "Escribe en los campos de un PDF", icon: <FormInput size={18} /> },
  { path: "/pdf/crop-pdf/", label: "Recortar", hint: "Quita márgenes de las páginas", icon: <Crop size={18} /> },
  { path: "/pdf/grayscale-pdf/", label: "Blanco y negro", hint: "Quita el color", icon: <Contrast size={18} /> },
  { path: "/pdf/invert-pdf-colors/", label: "Invertir colores", hint: "Fondo oscuro para leer", icon: <SunMoon size={18} /> },
  { path: "/pdf/pdf-metadata-editor/", label: "Metadatos", hint: "Título, autor y fechas", icon: <Tags size={18} /> },
  { path: "/pdf/pdf-n-up/", label: "Varias por hoja", hint: "2, 4 o más páginas en una", icon: <LayoutGrid size={18} /> },
  { path: "/pdf/compare-pdfs/", label: "Diferencias visuales", hint: "Superpone dos PDF y marca lo que cambia", icon: <Layers size={18} /> },
];

const ACCEPT: Record<Exclude<AcceptKind, "two">, Accept> = {
  pdf: { name: "PDF", extensions: ["pdf"] },
  pdfs: { name: "PDF", extensions: ["pdf"] },
  images: { name: "imágenes", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff"] },
  office: { name: "documentos de Office", extensions: ["docx", "doc", "odt", "rtf", "txt", "xlsx", "xls", "ods", "csv", "pptx", "ppt", "odp"] },
  html: { name: "páginas HTML", extensions: ["html", "htm"] },
};

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Nombre automático del resultado, igual que lo calcula el motor. */
export function autoName(tool: Tool, files: string[]) {
  if (!files.length) return "";
  if (tool.id === "merge") {
    const stems = files.map(stemOf);
    const shown = stems.slice(0, 3).join(" + ");
    return stems.length > 3 ? `${shown} y ${stems.length - 3} más` : shown;
  }
  const stem = stemOf(files[0]);
  return tool.suffix ? `${stem}-${tool.suffix}` : stem;
}

export default function Pdf() {
  const [toolId, setToolId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const tool = ALL.find((t) => t.id === toolId);

  const groups = useMemo(() => {
    const q = norm(query.trim());
    if (!q) return GROUPS;
    return GROUPS.map((g) => ({ ...g, tools: g.tools.filter((t) => norm(`${t.label} ${t.hint} ${g.name}`).includes(q)) })).filter((g) => g.tools.length);
  }, [query]);
  const utilities = IN_UTILITIES.filter((t) => !query.trim() || norm(`${t.label} ${t.hint}`).includes(norm(query.trim())));

  return (
    <Split
      side={
        <>
          <SectionResults kind="pdf" empty="Los PDF que crees aparecerán aquí, listos para abrir." />
          <SideCard title="Tus PDF no salen de aquí" icon={<ShieldCheck size={16} />} wideOnly>
            <ul className="checklist plain">
              <li>
                <Check size={15} /> Nada se sube a ninguna web
              </li>
              <li>
                <Check size={15} /> El original no se modifica
              </li>
              <li>
                <Check size={15} /> Funciona sin conexión
              </li>
            </ul>
          </SideCard>
        </>
      }
    >
      <Gate need="pdf" what="trabajar con PDF">
        {!tool ? (
          <>
            <div className="search">
              <Search size={18} />
              <input
                className="input"
                type="search"
                placeholder="Buscar herramienta: unir, comprimir, firmar…"
                aria-label="Buscar herramienta de PDF"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {groups.map((g) => (
              <section key={g.name} className="tool-group" aria-labelledby={`grp-${g.name}`}>
                <h2 id={`grp-${g.name}`}>{g.name}</h2>
                <div className="tool-grid">
                  {g.tools.map((t) => (
                    <button key={t.id} type="button" className="tool" onClick={() => setToolId(t.id)}>
                      <span className="tool-icon">{t.icon}</span>
                      <span className="tool-name">{t.label}</span>
                      <span className="tool-hint">{t.hint}</span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
            {utilities.length > 0 && (
              <section className="tool-group" aria-labelledby="grp-utilidades">
                <h2 id="grp-utilidades">Más herramientas, en Utilidades</h2>
                <div className="tool-grid">
                  {utilities.map((t) => (
                    <button key={t.path} type="button" className="tool" onClick={() => api.utilitiesOpen(t.path).catch(() => {})}>
                      <span className="tool-icon">{t.icon}</span>
                      <span className="tool-name">{t.label}</span>
                      <span className="tool-hint">{t.hint}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
            {groups.length === 0 && utilities.length === 0 && <p className="muted">Ninguna herramienta coincide con «{query}».</p>}
          </>
        ) : (
          <>
            <nav className="crumbs" aria-label="Ruta">
              <button type="button" onClick={() => setToolId(null)}>
                Herramientas de PDF
              </button>
              <ChevronRight size={14} />
              <span aria-current="page">{tool.label}</span>
            </nav>
            {tool.accept === "two" ? <Compare tool={tool} onOcr={() => setToolId("ocr")} /> : <ToolPanel key={tool.id} tool={tool} />}
          </>
        )}
      </Gate>
    </Split>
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
        if (alive) setError(pdfError(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [path, thumbWidth]);
  return { doc, thumbs, error };
}

function Field({ id, label, help, children }: { id: string; label: string; help?: string; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {help && <span className="help">{help}</span>}
    </div>
  );
}

function Choices<V extends string | number>({ value, onChange, options, label }: { value: V; onChange: (v: V) => void; options: [V, string][]; label: string }) {
  return (
    <div className="field">
      <span className="label">{label}</span>
      <div className="choices" role="group" aria-label={label}>
        {options.map(([v, text]) => (
          <button key={String(v)} type="button" className="choice" aria-pressed={value === v} onClick={() => onChange(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function ToolHeader({ tool }: { tool: Tool }) {
  return (
    <div className="tool-head">
      <span className="tool-icon">{tool.icon}</span>
      <div>
        <h2>{tool.label}</h2>
        <p>{tool.hint}.</p>
      </div>
    </div>
  );
}

function ToolPanel({ tool }: { tool: Tool }) {
  const accept = ACCEPT[tool.accept as Exclude<AcceptKind, "two">];
  const multiple = tool.accept === "pdfs" || tool.accept === "images";
  const [files, setFiles] = useState<string[]>([]);
  const [outDir, setOutDir] = useState<string | null>(null);
  // Mientras no lo toques, el nombre sigue a los archivos elegidos.
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
  const { doc, thumbs, error: docError } = usePdfDoc(needsGrid || needsCanvas ? (files[0] ?? null) : null, needsGrid ? 140 : 64);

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
      const r = await renderPage(doc, page, 620);
      if (alive) setView({ ...r, info });
    })();
    return () => {
      alive = false;
    };
  }, [doc, page, needsCanvas]);

  function build(): PdfOp | string {
    const areas = () => (view ? boxes.map((b) => ({ page, ...toPdfArea(b, view.info, view.info.rotation, view.scale) })) : []);
    switch (tool.id) {
      case "merge":
        return files.length < 2 ? "Añade al menos dos PDF para unirlos." : { op: "merge" };
      case "split":
        return afterPages.trim() ? { op: "split", afterPages: afterPages.trim() } : "Indica después de qué páginas cortar, por ejemplo 2,5.";
      case "extract":
        return selected.length ? { op: "extract", pages: selected.join(",") } : "Marca las páginas que quieres guardar.";
      case "remove":
        if (!selected.length) return "Marca las páginas que quieres quitar.";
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
        return wmText.trim() ? { op: "watermark", text: wmText.trim(), opacity: opacity / 100 } : "Escribe el texto de la marca de agua.";
      case "pageNumbers":
        return { op: "pageNumbers", position, start };
      case "redact": {
        if (redactMode === "words") {
          const list = words.split("\n").map((w) => w.trim()).filter(Boolean);
          return list.length ? { op: "redactText", words: list } : "Escribe al menos una palabra o frase.";
        }
        const a = areas();
        return a.length ? { op: "redactAreas", areas: a } : "Dibuja al menos una zona sobre la página.";
      }
      case "protect":
        if (!password) return "Escribe una contraseña.";
        return password === password2 ? { op: "protect", password } : "Las dos contraseñas no coinciden.";
      case "unprotect":
        return { op: "unprotect", password };
      case "sign": {
        if (signMode === "cert") {
          if (!p12) return "Elige tu certificado (.p12 o .pfx).";
          return { op: "signCert", p12, password, reason: reason.trim() };
        }
        if (!sigImage) return "Elige la imagen de tu firma.";
        const [a] = areas();
        if (!a || !view) return "Dibuja en la página el recuadro donde va la firma.";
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
    setBusy(true);
    try {
      await api.pdfStart(files, op, outDir, tool.suffix !== null && name?.trim() ? name.trim() : null);
      setError(null);
      setPassword("");
      setPassword2("");
      setFiles([]);
      setName(null);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  const ext = tool.id === "toImages" ? imgFormat : tool.ext;
  const auto = autoName(tool, files);

  return (
    <>
      <ToolHeader tool={tool} />

      <FileTray
        files={files}
        onChange={(f) => {
          setFiles(f);
          setError(null);
        }}
        accept={accept}
        multiple={multiple}
        ordered={multiple}
        title={multiple ? `Suelta aquí los archivos (${accept.name})` : `Suelta aquí el archivo (${accept.name})`}
        hint={multiple ? "O pulsa para elegirlos. Puedes añadir más en cualquier momento y cambiar el orden." : "O pulsa para elegirlo."}
        icon={tool.icon}
      />

      {files.length > 0 && (
        <>
          {docError && (needsGrid || needsCanvas) ? (
            <p className="callout error" role="alert">
              {docError}
            </p>
          ) : (
            options()
          )}
          <ActionBar
            outDir={outDir}
            onOutDir={setOutDir}
            source={files[0]}
            name={tool.suffix !== null && files.length ? { value: name ?? auto, onChange: setName, placeholder: auto, ext } : undefined}
            label={tool.action}
            icon={tool.icon}
            onRun={run}
            disabled={!!docError && (needsGrid || needsCanvas)}
            busy={busy}
            error={error}
            note={tool.suffix === null ? "Se crean varios archivos, numerados, en la carpeta elegida." : undefined}
          />
        </>
      )}
    </>
  );

  function options() {
    switch (tool.id) {
      case "split":
        return (
          <div className="fields">
            <Field id="opt-split" label="Cortar después de las páginas" help="Por ejemplo 2,5: crea tres archivos (1-2, 3-5 y del 6 al final).">
              <input id="opt-split" className="input" value={afterPages} onChange={(e) => setAfterPages(e.target.value)} inputMode="numeric" placeholder="2,5" />
            </Field>
          </div>
        );
      case "extract":
      case "remove":
      case "reorder":
        return order.length ? (
          <section className="block">
            <div className="block-head">
              <h2>{tool.id === "reorder" ? "Páginas" : tool.id === "extract" ? "Páginas que quieres guardar" : "Páginas que quieres quitar"}</h2>
              {tool.id !== "reorder" && (
                <span className="hint">
                  {selected.length ? `${selected.length} de ${order.length} marcadas` : `${order.length} páginas`}
                </span>
              )}
              {tool.id !== "reorder" && order.length > 1 && (
                <button type="button" className="btn small quiet" onClick={() => setSelected(selected.length === order.length ? [] : order.slice().sort((a, b) => a - b))}>
                  {selected.length === order.length ? "Desmarcar todas" : "Marcar todas"}
                </button>
              )}
            </div>
            <PageGrid order={order} onOrder={setOrder} selected={tool.id === "reorder" ? undefined : selected} onSelect={setSelected} thumbs={thumbs} />
          </section>
        ) : (
          <p className="muted">Cargando páginas…</p>
        );
      case "rotate":
        return <Choices label="Giro" value={angle} onChange={setAngle} options={[[90, "90° a la derecha"], [180, "180°"], [270, "90° a la izquierda"]]} />;
      case "compress":
        return <Choices label="Compresión" value={level} onChange={setLevel} options={[[2, "Ligera, mejor calidad"], [5, "Equilibrada"], [8, "Fuerte, archivo más pequeño"]]} />;
      case "ocr":
        return (
          <fieldset className="checks">
            <legend>Idiomas del documento</legend>
            {[
              ["spa", "Español"],
              ["eng", "Inglés"],
            ].map(([code, label]) => (
              <label key={code} className="choice">
                <input type="checkbox" checked={langs.includes(code)} onChange={(e) => setLangs(e.target.checked ? [...langs, code] : langs.filter((l) => l !== code))} />
                {label}
              </label>
            ))}
          </fieldset>
        );
      case "watermark":
        return (
          <div className="fields">
            <Field id="opt-wm" label="Texto">
              <input id="opt-wm" className="input" value={wmText} onChange={(e) => setWmText(e.target.value)} placeholder="BORRADOR" />
            </Field>
            <Field id="opt-op" label={`Opacidad: ${opacity} %`}>
              <input id="opt-op" type="range" min={5} max={100} step={5} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} />
            </Field>
          </div>
        );
      case "pageNumbers":
        return (
          <div className="fields">
            <Field id="opt-pos" label="Posición">
              <select id="opt-pos" className="select input" value={position} onChange={(e) => setPosition(Number(e.target.value))}>
                <option value={8}>Abajo en el centro</option>
                <option value={9}>Abajo a la derecha</option>
                <option value={7}>Abajo a la izquierda</option>
                <option value={2}>Arriba en el centro</option>
                <option value={3}>Arriba a la derecha</option>
                <option value={1}>Arriba a la izquierda</option>
              </select>
            </Field>
            <Field id="opt-start" label="Primer número">
              <input id="opt-start" className="input" type="number" min={1} value={start} onChange={(e) => setStart(Math.max(1, Number(e.target.value) || 1))} />
            </Field>
          </div>
        );
      case "redact":
        return (
          <>
            <Choices label="Qué censurar" value={redactMode} onChange={setRedactMode} options={[["words", "Palabras o frases"], ["areas", "Zonas que dibujo"]]} />
            {redactMode === "words" ? (
              <Field id="opt-words" label="Palabras o frases, una por línea" help="Se busca en todo el documento, sin distinguir mayúsculas.">
                <textarea id="opt-words" className="input" rows={4} value={words} onChange={(e) => setWords(e.target.value)} />
              </Field>
            ) : (
              <PageCanvas doc={doc} page={page} setPage={setPage} view={view} boxes={boxes} setBoxes={setBoxes} single={false} />
            )}
            <p className="callout">
              {redactMode === "words"
                ? "El texto censurado se elimina del archivo: no solo se tapa."
                : "Con zonas, las páginas se convierten en imagen para que no quede nada debajo del recuadro."}
            </p>
          </>
        );
      case "protect":
        return (
          <div className="fields">
            <Field id="opt-pw" label="Contraseña">
              <input id="opt-pw" className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <Field id="opt-pw2" label="Repite la contraseña">
              <input
                id="opt-pw2"
                className="input"
                type="password"
                autoComplete="new-password"
                value={password2}
                aria-invalid={password2.length > 0 && password2 !== password}
                onChange={(e) => setPassword2(e.target.value)}
              />
            </Field>
          </div>
        );
      case "unprotect":
        return (
          <div className="fields">
            <Field id="opt-pw" label="Contraseña actual del PDF">
              <input id="opt-pw" className="input" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          </div>
        );
      case "sign":
        return (
          <>
            <Choices label="Tipo de firma" value={signMode} onChange={setSignMode} options={[["image", "Imagen de mi firma"], ["cert", "Certificado digital"]]} />
            {signMode === "image" ? (
              <>
                <div className="row">
                  <button type="button" className="btn" onClick={async () => setSigImage((await api.pickFilesOf("Imágenes", ["png", "jpg", "jpeg"], false))[0] ?? sigImage)}>
                    <PenLine size={16} />
                    {sigImage ? `Firma: ${baseName(sigImage)}` : "Elegir la imagen de la firma"}
                  </button>
                  <span className="muted small">Mejor un PNG con fondo transparente.</span>
                </div>
                <PageCanvas doc={doc} page={page} setPage={setPage} view={view} boxes={boxes} setBoxes={setBoxes} single />
              </>
            ) : (
              <div className="fields">
                <div className="field">
                  <span className="label">Certificado (.p12 o .pfx)</span>
                  <button type="button" className="btn" onClick={async () => setP12((await api.pickFilesOf("Certificados", ["p12", "pfx"], false))[0] ?? p12)}>
                    {p12 ? baseName(p12) : "Elegir certificado"}
                  </button>
                </div>
                <Field id="opt-pw" label="Contraseña del certificado">
                  <input id="opt-pw" className="input" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
                </Field>
                <Field id="opt-reason" label="Motivo (opcional)">
                  <input id="opt-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Conforme" />
                </Field>
              </div>
            )}
          </>
        );
      case "toImages":
        return (
          <div className="stack" style={{ gap: 16 }}>
            <Choices label="Formato" value={imgFormat} onChange={setImgFormat} options={[["png", "PNG, sin pérdida"], ["jpg", "JPG, más ligero"]]} />
            <Choices label="Resolución" value={dpi} onChange={setDpi} options={[[72, "Pantalla"], [150, "Normal"], [300, "Impresión"]]} />
          </div>
        );
      default:
        return null;
    }
  }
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
    <section className="block">
      <div className="block-head">
        <h2>{single ? "Dibuja dónde va la firma" : "Dibuja sobre lo que quieras censurar"}</h2>
        <div className="row" style={{ marginLeft: "auto" }}>
          <button type="button" className="btn small" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Página anterior">
            ‹
          </button>
          <label htmlFor="opt-page" className="muted small">
            Página
          </label>
          <input
            id="opt-page"
            className="input"
            style={{ width: 64, minHeight: 30 }}
            type="number"
            min={1}
            max={doc.numPages}
            value={page}
            onChange={(e) => setPage(Math.min(doc.numPages, Math.max(1, Number(e.target.value) || 1)))}
          />
          <span className="muted small">de {doc.numPages}</span>
          <button type="button" className="btn small" disabled={page >= doc.numPages} onClick={() => setPage(page + 1)} aria-label="Página siguiente">
            ›
          </button>
        </div>
      </div>
      {view ? (
        <BoxCanvas src={view.url} width={w} height={h} boxes={boxes} onChange={setBoxes} single={single} label={`Página ${page}`} />
      ) : (
        <p className="muted">Cargando la página…</p>
      )}
    </section>
  );
}

function Compare({ tool, onOcr }: { tool: Tool; onOcr: () => void }) {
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
      setError(pdfError(e));
    } finally {
      setBusy(false);
    }
  }

  const changed = result?.filter((p) => p.parts.some((x) => x.kind !== "same")) ?? [];

  return (
    <>
      <ToolHeader tool={tool} />
      <div className="pick-two">
        {(
          [
            ["Versión original", a, setA, "Elegir el PDF original"],
            ["Versión nueva", b, setB, "Elegir el PDF nuevo"],
          ] as const
        ).map(([label, path, set, aria]) => (
          <button key={label} type="button" className="pick-slot" data-filled={!!path} onClick={() => pick(set)} aria-label={aria}>
            <span className="pick-icon">
              <FileText size={20} />
            </span>
            <span className="pick-text">
              <span>{label}</span>
              <strong title={path ?? undefined}>{path ? baseName(path) : "Elegir PDF"}</strong>
            </span>
            {path && <span className="pick-change">Cambiar</span>}
          </button>
        ))}
      </div>
      <div className="row">
        <button type="button" className="btn primary big" disabled={busy || !a || !b} onClick={run}>
          <GitCompare size={18} />
          {busy ? "Comparando…" : "Comparar"}
        </button>
      </div>
      {error && <p className="callout error">{error}</p>}
      {scanned && (
        <div className="callout warn">
          <div className="callout-body">
            <span>{scanned} no tiene texto: parece un documento escaneado. Pásalo antes por el reconocimiento de texto y compara el resultado.</span>
            <div>
              <button type="button" className="btn small" onClick={onOcr}>
                Reconocer texto primero
              </button>
            </div>
          </div>
        </div>
      )}
      {result && !hasChanges(result) && (
        <p className="callout ok" role="status">
          Los dos PDF tienen el mismo texto.
        </p>
      )}
      {changed.length > 0 && (
        <div className="diff">
          <p className="muted">
            Cambios en {changed.length === 1 ? "1 página" : `${changed.length} páginas`}. En rojo lo que se ha quitado, en verde lo nuevo.
          </p>
          {changed.map((p) => (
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
                  <p className="diff-head">Nueva</p>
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
    </>
  );
}
