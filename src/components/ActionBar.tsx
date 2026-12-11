import { FolderOpen, LoaderCircle, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { api } from "../api";
import { useStore } from "../store";
import { dirName } from "./files";

interface Props {
  /** Carpeta elegida solo para esta vez (`null`: la de siempre). */
  outDir: string | null;
  onOutDir: (d: string | null) => void;
  /** Primer archivo de entrada: si no hay carpeta fija, el resultado va a su lado. */
  source?: string | null;
  /** Para Descargar: sin archivo de origen, va a Descargas. */
  useDownloads?: boolean;
  name?: { value: string; onChange: (v: string) => void; placeholder: string; ext: string };
  label: string;
  icon?: ReactNode;
  onRun: () => void;
  disabled?: boolean;
  busy?: boolean;
  error?: string | null;
  note?: ReactNode;
}

/** Dónde se guarda, con qué nombre y el botón que lo hace. */
export default function ActionBar({ outDir, onOutDir, source, useDownloads, name, label, icon, onRun, disabled, busy, error, note }: Props) {
  const { settings, info } = useStore();
  const fixed = settings?.outputDir ?? null;
  const dest = outDir ?? fixed ?? (source && !useDownloads ? dirName(source) : (info?.downloadsDir ?? null));
  const why = outDir ? "Guardar en" : fixed ? "Guardar en tu carpeta de resultados" : source && !useDownloads ? "Guardar junto al original" : "Guardar en Descargas";

  return (
    <div className="actionbar">
      {name && (
        <div className="name-field">
          <label htmlFor="out-name">Nombre del archivo</label>
          <div className="input-suffix">
            <input
              id="out-name"
              className="input"
              value={name.value}
              placeholder={name.placeholder}
              onChange={(e) => name.onChange(e.target.value)}
              spellCheck={false}
              maxLength={150}
            />
            <span>.{name.ext}</span>
          </div>
        </div>
      )}
      <div className="dest">
        <FolderOpen size={20} />
        <div className="dest-text">
          <span>{why}</span>
          <span className="dest-path" title={dest ?? ""}>
            <bdi>{dest ?? "Elige una carpeta"}</bdi>
          </span>
        </div>
        <button
          type="button"
          className="btn small"
          onClick={async () => {
            const d = await api.pickFolder();
            if (d) onOutDir(d);
          }}
        >
          Cambiar
        </button>
        {outDir && (
          <button type="button" className="btn small quiet icon" onClick={() => onOutDir(null)} aria-label="Volver a la carpeta de siempre" title="Volver a la carpeta de siempre">
            <RotateCcw size={15} />
          </button>
        )}
      </div>
      <button type="button" className="btn primary big" onClick={onRun} disabled={disabled || busy}>
        {busy ? <LoaderCircle size={18} className="spin" /> : icon}
        {label}
      </button>
      {note && <div className="muted small" style={{ gridColumn: "1 / -1" }}>{note}</div>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
