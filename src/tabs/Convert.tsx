import { ArrowLeftRight, Check, Layers, ShieldCheck, Shuffle } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api, type ComponentId, type Target } from "../api";
import ActionBar from "../components/ActionBar";
import FileTray from "../components/FileTray";
import { addPaths, kindOf, plural } from "../components/files";
import { SideCard, Split } from "../components/Layout";
import { SectionResults } from "../components/Results";
import { Gate } from "../components/Setup";

const ENGINE_COMPONENT: Record<Target["engine"], ComponentId> = { ffmpeg: "media", magick: "images", pandoc: "documents", libreoffice: "documents" };

const GROUPS: { name: string; test: (t: Target) => boolean }[] = [
  { name: "Vídeo", test: (t) => t.engine === "ffmpeg" && ["mp4", "mkv", "webm", "mov", "avi", "gif"].includes(t.ext) },
  { name: "Audio", test: (t) => t.engine === "ffmpeg" && !["mp4", "mkv", "webm", "mov", "avi", "gif"].includes(t.ext) },
  { name: "Imagen", test: (t) => t.engine === "magick" },
  { name: "Documento", test: (t) => t.engine === "pandoc" || t.engine === "libreoffice" },
];

const WHAT: Record<ComponentId, string> = {
  media: "convertir vídeo y audio",
  images: "convertir imágenes",
  documents: "convertir documentos",
  download: "descargar",
  pdf: "trabajar con PDF",
};

/** Ejemplos para quien llega por primera vez. */
const IDEAS: [string, string, string][] = [
  ["mov", "mp4", "Vídeos del iPhone"],
  ["heic", "jpg", "Fotos del iPhone"],
  ["mp4", "mp3", "Quedarte con el audio"],
  ["docx", "pdf", "Word a PDF"],
  ["png", "webp", "Imágenes más ligeras"],
  ["xlsx", "csv", "Hojas de cálculo a texto"],
];

/** Qué entra, de un vistazo. */
const FORMATS: [string, string[]][] = [
  ["Vídeo", ["mp4", "mov", "mkv", "webm", "avi", "gif"]],
  ["Audio", ["mp3", "m4a", "wav", "flac", "ogg"]],
  ["Imagen", ["jpg", "png", "heic", "webp", "avif"]],
  ["Documento", ["docx", "xlsx", "pptx", "odt", "md"]],
];

function Formats() {
  return (
    <SideCard title="Qué puedes convertir" icon={<Layers size={16} />} wideOnly>
      <dl className="formats">
        {FORMATS.map(([name, exts]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>
              {exts.map((e) => (
                <span key={e} className="ext" data-kind={kindOf(`x.${e}`)}>
                  {e.toUpperCase()}
                </span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      <ul className="checklist">
        <li>
          <Check size={15} /> El original no se toca
        </li>
        <li>
          <Check size={15} /> Nunca se sobrescribe nada
        </li>
        <li>
          <ShieldCheck size={15} /> Sin subir nada a internet
        </li>
      </ul>
    </SideCard>
  );
}

function MaybeGate({ need, children }: { need: ComponentId | null; children: ReactNode }) {
  return need ? (
    <Gate need={need} what={WHAT[need]}>
      {children}
    </Gate>
  ) : (
    <>{children}</>
  );
}

export default function Convert() {
  const [files, setFiles] = useState<string[]>([]);
  const [targets, setTargets] = useState<Target[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [outDir, setOutDir] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Formato elegido desde un ejemplo: se marca solo en cuanto se sabe que sirve. */
  const [wanted, setWanted] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    if (files.length === 0) {
      setTargets(null);
      setWanted(null);
      return;
    }
    let alive = true;
    api
      .convertTargets(files)
      .then((t) => {
        if (!alive) return;
        setTargets(t);
        setChosen((c) => (c && t.some((x) => x.ext === c) ? c : wanted && t.some((x) => x.ext === wanted) ? wanted : null));
      })
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, [files]);

  const target = targets?.find((t) => t.ext === chosen) ?? null;
  const groups = useMemo(() => GROUPS.map((g) => ({ ...g, items: (targets ?? []).filter(g.test) })).filter((g) => g.items.length), [targets]);
  const mixed = new Set(files.map(kindOf)).size > 1;

  async function fromIdea(from: string, to: string) {
    const exts = from === "jpg" ? ["jpg", "jpeg"] : [from];
    const picked = await api.pickFiles([{ name: from.toUpperCase(), extensions: exts }], true).catch(() => [] as string[]);
    if (!picked.length) return;
    setWanted(to);
    setFiles((f) => addPaths(f, picked));
  }

  async function start() {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      await api.convertStart(files, chosen, outDir);
      setFiles([]);
      setChosen(null);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Split
      side={
        <>
          <SectionResults kind="convert" title="Conversiones" empty="Aquí aparecerá lo que conviertas, con botones para abrirlo o verlo en su carpeta." />
          <Formats />
        </>
      }
    >
      <FileTray
        files={files}
        onChange={setFiles}
        title="Suelta aquí lo que quieras convertir"
        hint="Vídeo, audio, imágenes, Word, Excel, PowerPoint, Markdown… También puedes pulsar para elegir los archivos."
        icon={<Shuffle size={24} />}
      />

      {files.length === 0 && (
        <section className="ideas" aria-labelledby="ideas-h">
          <h2 id="ideas-h">Lo más habitual</h2>
          <p className="muted small">Pulsa uno para elegir los archivos con el formato ya marcado.</p>
          <div className="idea-grid">
            {IDEAS.map(([from, to, text]) => (
              <button key={from + to} type="button" className="idea" onClick={() => fromIdea(from, to)} title={`Elegir archivos ${from.toUpperCase()} para pasarlos a ${to.toUpperCase()}`}>
                <span className="ext" data-kind={kindOf(`x.${from}`)}>
                  {from.toUpperCase()}
                </span>
                <span className="arrow" aria-label="a">→</span>
                <span className="ext" data-kind={kindOf(`x.${to}`)}>
                  {to.toUpperCase()}
                </span>
                <small>{text}</small>
              </button>
            ))}
          </div>
        </section>
      )}

      {targets && targets.length === 0 && (
        <p className="callout warn">
          {files.length > 1
            ? mixed
              ? "Estos archivos no tienen ningún formato de destino en común. Conviértelos por tandas del mismo tipo."
              : "Estos archivos no tienen ningún formato de destino en común."
            : "Este tipo de archivo todavía no se puede convertir."}
        </p>
      )}

      {groups.length > 0 && (
        <section className="block" aria-labelledby="conv-to">
          <div className="block-head">
            <h2 id="conv-to">Convertir a</h2>
            {files.length > 1 && <span className="hint">Formatos que sirven para todos los archivos elegidos</span>}
          </div>
          <div className="stack" style={{ gap: 14 }}>
            {groups.map((g) => (
              <div key={g.name} className="choice-group">
                {groups.length > 1 && <h3>{g.name}</h3>}
                <div className="choices">
                  {g.items.map((t) => (
                    <button key={t.ext} type="button" className="choice" aria-pressed={chosen === t.ext} onClick={() => setChosen(t.ext)}>
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {files.length > 0 && targets && targets.length > 0 && (
        <MaybeGate need={target ? ENGINE_COMPONENT[target.engine] : null}>
          <ActionBar
            outDir={outDir}
            onOutDir={setOutDir}
            source={files[0]}
            label={chosen ? `Convertir ${files.length > 1 ? plural(files.length, "archivo", "archivos") + " " : ""}a ${chosen.toUpperCase()}` : "Elige un formato"}
            icon={<ArrowLeftRight size={18} />}
            onRun={start}
            disabled={!chosen}
            busy={busy}
            error={error}
            note={chosen ? "El resultado se guarda con el mismo nombre y la nueva extensión. Si ya existe, se añade un número: nunca se sobrescribe nada." : undefined}
          />
        </MaybeGate>
      )}
      {error && files.length === 0 && <p className="callout error">{error}</p>}
    </Split>
  );
}
