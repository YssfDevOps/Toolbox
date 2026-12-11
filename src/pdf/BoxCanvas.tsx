import { useRef, useState, type PointerEvent } from "react";
import type { Rect } from "./coords";

interface Props {
  src: string;
  /** Tamaño en píxeles con que se muestra la página. */
  width: number;
  height: number;
  boxes: Rect[];
  onChange: (boxes: Rect[]) => void;
  /** Solo un recuadro (para colocar la firma). */
  single?: boolean;
  label: string;
}

/** Imagen de una página sobre la que se dibujan recuadros con el ratón o el dedo. */
export default function BoxCanvas({ src, width, height, boxes, onChange, single, label }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Rect | null>(null);
  const start = useRef<[number, number] | null>(null);

  function point(e: PointerEvent): [number, number] {
    const r = ref.current!.getBoundingClientRect();
    return [Math.min(Math.max(e.clientX - r.left, 0), width), Math.min(Math.max(e.clientY - r.top, 0), height)];
  }

  return (
    <div className="box-canvas-wrap">
      <div
        ref={ref}
        className="box-canvas"
        style={{ width, height }}
        role="img"
        aria-label={label}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = point(e);
          setDraft({ x: start.current[0], y: start.current[1], width: 0, height: 0 });
        }}
        onPointerMove={(e) => {
          if (!start.current) return;
          const [x, y] = point(e);
          const [sx, sy] = start.current;
          setDraft({ x: Math.min(x, sx), y: Math.min(y, sy), width: Math.abs(x - sx), height: Math.abs(y - sy) });
        }}
        onPointerUp={() => {
          if (draft && draft.width > 4 && draft.height > 4) onChange(single ? [draft] : [...boxes, draft]);
          start.current = null;
          setDraft(null);
        }}
      >
        <img src={src} alt="" draggable={false} width={width} height={height} />
        {[...boxes, ...(draft ? [draft] : [])].map((b, i) => (
          <span key={i} className="box" style={{ left: b.x, top: b.y, width: b.width, height: b.height }} />
        ))}
      </div>
      {boxes.length > 0 && (
        <ul className="box-list">
          {boxes.map((_, i) => (
            <li key={i}>
              Zona {i + 1}
              <button type="button" className="ghost" onClick={() => onChange(boxes.filter((_, j) => j !== i))}>
                Quitar
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
