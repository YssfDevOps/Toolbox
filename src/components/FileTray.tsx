import { ArrowDown, ArrowUp, FilePlus2, GripVertical, Plus, Trash2, Upload, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../api";
import { useSectionVisible } from "../visibility";
import { addPaths, baseName, extOf, formatSize, kindOf, move, plural } from "./files";

export interface Accept {
  /** Nombre del tipo, en plural y en minúscula: «PDF», «imágenes». */
  name: string;
  extensions: string[];
}

interface Props {
  files: string[];
  onChange: (files: string[]) => void;
  /** Si falta, se admite cualquier archivo. */
  accept?: Accept;
  multiple?: boolean;
  /** Muestra el orden y deja cambiarlo (Unir, Imágenes a PDF). */
  ordered?: boolean;
  title: string;
  hint: string;
  icon?: ReactNode;
}

/** Bandeja de archivos: se suelta o se elige, y cada vez se AÑADE a lo que ya había. */
export default function FileTray({ files, onChange, accept, multiple = true, ordered = false, title, hint, icon }: Props) {
  const [over, setOver] = useState(false);
  const [ignored, setIgnored] = useState<{ count: number; why: string } | null>(null);
  const [sizes, setSizes] = useState<Record<string, number | null>>({});
  const [dragging, setDragging] = useState<number | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const latest = useRef(files);
  latest.current = files;

  function add(paths: string[]) {
    const ok = accept ? paths.filter((p) => accept.extensions.includes(extOf(p))) : paths;
    const rejected = paths.length - ok.length;
    setIgnored(rejected > 0 ? { count: rejected, why: accept ? `no son ${accept.name}` : "" } : null);
    if (!ok.length) return;
    onChange(multiple ? addPaths(latest.current, ok) : [ok[0]]);
  }
  const addRef = useRef(add);
  addRef.current = add;
  const visible = useSectionVisible();

  // Solo la bandeja de la sección a la vista recibe lo que se suelta en la ventana.
  useEffect(() => {
    if (!visible) return;
    let stop: (() => void) | undefined;
    let alive = true;
    api
      .onFileDrop((p) => p.length && addRef.current(p), setOver)
      .then((u) => (alive ? (stop = u) : u()))
      .catch(() => {});
    return () => {
      alive = false;
      stop?.();
      setOver(false);
    };
  }, [visible]);

  // Tamaños de los archivos nuevos.
  useEffect(() => {
    const missing = files.filter((f) => !(f in sizes));
    if (!missing.length) return;
    let alive = true;
    api
      .fileInfo(missing)
      .then((info) => alive && setSizes((s) => ({ ...s, ...Object.fromEntries(info.map((i) => [i.path, i.size])) })))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [files, sizes]);

  async function pick() {
    const filters = accept ? [{ name: accept.name, extensions: accept.extensions }] : undefined;
    const picked = await api.pickFiles(filters, multiple);
    if (picked.length) add(picked);
  }

  const total = files.reduce((n, f) => n + (sizes[f] ?? 0), 0);
  const remove = (f: string) => onChange(files.filter((x) => x !== f));

  return (
    <div className="tray" data-over={over}>
      {files.length === 0 ? (
        <button type="button" className="tray-empty" onClick={pick}>
          <span className="tray-icon">{icon ?? <Upload size={24} />}</span>
          <strong>{title}</strong>
          <span>{hint}</span>
        </button>
      ) : (
        <>
          <ol className="tray-list" aria-label={ordered ? "Archivos, en orden" : "Archivos elegidos"}>
            {files.map((f, i) => (
              <li
                key={f}
                className="file"
                data-dragging={dragging === i}
                data-drop={dropAt === i && dragging !== null && dragging !== i}
                draggable={ordered}
                onDragStart={(e) => {
                  setDragging(i);
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", String(i));
                }}
                onDragOver={(e) => {
                  if (dragging === null) return;
                  e.preventDefault();
                  setDropAt(i);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragging !== null && dragging !== i) onChange(move(files, dragging, i));
                  setDragging(null);
                  setDropAt(null);
                }}
                onDragEnd={() => {
                  setDragging(null);
                  setDropAt(null);
                }}
              >
                {ordered ? (
                  <span className="file-pos" aria-hidden="true">
                    <GripVertical size={14} className="grip" />
                  </span>
                ) : (
                  <span />
                )}
                <span className="ext" data-kind={kindOf(f)}>
                  {(extOf(f) || "?").toUpperCase().slice(0, 5)}
                </span>
                <span className="file-name" title={f}>
                  {ordered && <span className="muted">{i + 1}. </span>}
                  {baseName(f)}
                </span>
                <span className="file-size">{formatSize(sizes[f])}</span>
                <span className="file-actions">
                  {ordered && (
                    <>
                      <button type="button" className="btn quiet icon" disabled={i === 0} onClick={() => onChange(move(files, i, i - 1))} aria-label={`Subir ${baseName(f)}`} title="Subir">
                        <ArrowUp size={15} />
                      </button>
                      <button
                        type="button"
                        className="btn quiet icon"
                        disabled={i === files.length - 1}
                        onClick={() => onChange(move(files, i, i + 1))}
                        aria-label={`Bajar ${baseName(f)}`}
                        title="Bajar"
                      >
                        <ArrowDown size={15} />
                      </button>
                    </>
                  )}
                  <button type="button" className="btn quiet icon" onClick={() => remove(f)} aria-label={`Quitar ${baseName(f)}`} title="Quitar de la lista">
                    <X size={15} />
                  </button>
                </span>
              </li>
            ))}
          </ol>
          <div className="tray-foot">
            <span className="muted">
              {plural(files.length, "archivo", "archivos")}
              {total > 0 ? `, ${formatSize(total)}` : ""}
              {ordered && files.length > 1 ? ". Arrastra para cambiar el orden." : ""}
            </span>
            <button type="button" className="btn small" onClick={pick}>
              {multiple ? <Plus size={15} /> : <FilePlus2 size={15} />}
              {multiple ? "Añadir más" : "Cambiar archivo"}
            </button>
            {files.length > 1 && (
              <button type="button" className="btn small quiet" onClick={() => onChange([])}>
                <Trash2 size={15} />
                Vaciar
              </button>
            )}
          </div>
        </>
      )}
      {ignored && ignored.count > 0 && (
        <p className="tray-note" role="status">
          {ignored.count === 1 ? "Se ha ignorado 1 archivo" : `Se han ignorado ${ignored.count} archivos`} que {ignored.why || "no se pueden usar aquí"}.
        </p>
      )}
    </div>
  );
}
