import { useEffect } from "react";
import { api } from "../api";

export function baseName(path: string) {
  return path.split(/[\\/]/).pop() ?? path;
}

/** Zona para soltar archivos: escucha el arrastre nativo de la ventana y ofrece un botón. */
export default function DropZone({ files, onFiles, hint }: { files: string[]; onFiles: (paths: string[]) => void; hint: string }) {
  useEffect(() => {
    let stop: (() => void) | undefined;
    let alive = true;
    api.onFileDrop((p) => p.length && onFiles(p)).then((u) => (alive ? (stop = u) : u())).catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, [onFiles]);

  return (
    <div className="pegboard">
      {files.length === 0 ? (
        <p className="pegboard-hint">{hint}</p>
      ) : (
        <ul className="file-list" aria-label="Archivos elegidos">
          {files.map((f) => (
            <li key={f} title={f}>
              {baseName(f)}
            </li>
          ))}
        </ul>
      )}
      <div className="row">
        <button
          type="button"
          className="secondary"
          onClick={async () => {
            const picked = await api.pickFiles();
            if (picked.length) onFiles(picked);
          }}
        >
          Elegir archivos
        </button>
        {files.length > 0 && (
          <button type="button" className="ghost" onClick={() => onFiles([])}>
            Quitar archivos
          </button>
        )}
      </div>
    </div>
  );
}
