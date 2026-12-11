import { api } from "../api";
import { baseName } from "./DropZone";

/** Dónde se guarda el resultado: junto al original o en otra carpeta. */
export default function OutputPicker({ dir, onChange }: { dir: string | null; onChange: (d: string | null) => void }) {
  return (
    <div className="output-picker">
      <span>Guardar en: {dir ? <strong title={dir}>{baseName(dir)}</strong> : <strong>la misma carpeta que el original</strong>}</span>
      <button
        type="button"
        className="ghost"
        onClick={async () => {
          const d = await api.pickFolder();
          if (d) onChange(d);
        }}
      >
        Cambiar carpeta
      </button>
      {dir && (
        <button type="button" className="ghost" onClick={() => onChange(null)}>
          Junto al original
        </button>
      )}
    </div>
  );
}
