import { useRef, useState, type KeyboardEvent } from "react";

interface Props {
  /** Páginas (numeradas desde 1) en el orden actual. */
  order: number[];
  onOrder: (order: number[]) => void;
  /** Si se pasa, la cuadrícula selecciona páginas en vez de solo ordenarlas. */
  selected?: number[];
  onSelect?: (pages: number[]) => void;
  thumbs: Record<number, string>;
}

function move<T>(list: T[], from: number, to: number) {
  const copy = list.slice();
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

/** Miniaturas de páginas: se reordenan arrastrando o con Alt+flechas; se seleccionan pulsando. */
export default function PageGrid({ order, onOrder, selected, onSelect, thumbs }: Props) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [announce, setAnnounce] = useState("");
  const refs = useRef(new Map<number, HTMLButtonElement>());

  function focusPage(page: number) {
    requestAnimationFrame(() => refs.current.get(page)?.focus());
    refs.current.get(page)?.focus();
  }

  function onKey(e: KeyboardEvent, index: number) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const target = index + step;
    if (target < 0 || target >= order.length) return;
    if (e.altKey) {
      const page = order[index];
      onOrder(move(order, index, target));
      setAnnounce(`Página ${page} en la posición ${target + 1}`);
      focusPage(page);
    } else {
      focusPage(order[target]);
    }
  }

  function toggle(page: number) {
    if (!selected || !onSelect) return;
    onSelect(selected.includes(page) ? selected.filter((p) => p !== page) : [...selected, page].sort((a, b) => a - b));
  }

  return (
    <div className="page-grid-wrap">
      <p className="muted">
        {selected ? "Pulsa las páginas para marcarlas." : "Arrastra las páginas, o usa Alt + flechas, para cambiar el orden."}
      </p>
      <ol className="page-grid">
        {order.map((page, i) => (
          <li key={page}>
            <button
              type="button"
              ref={(el) => {
                if (el) refs.current.set(page, el);
                else refs.current.delete(page);
              }}
              className="page-tile"
              aria-label={`Página ${page}${selected ? "" : `, posición ${i + 1}`}`}
              aria-pressed={selected ? selected.includes(page) : undefined}
              data-dragging={dragging === page}
              draggable={!selected}
              tabIndex={i === 0 ? 0 : -1}
              onClick={() => toggle(page)}
              onKeyDown={(e) => onKey(e, i)}
              onFocus={(e) => {
                for (const el of refs.current.values()) el.tabIndex = el === e.currentTarget ? 0 : -1;
              }}
              onDragStart={(e) => {
                setDragging(page);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", String(page));
              }}
              onDragEnd={() => setDragging(null)}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragging === null) return;
                onOrder(move(order, order.indexOf(dragging), i));
                setAnnounce(`Página ${dragging} en la posición ${i + 1}`);
                setDragging(null);
              }}
            >
              {thumbs[page] ? <img src={thumbs[page]} alt="" draggable={false} /> : <span className="page-blank" />}
              <span className="page-num">{page}</span>
            </button>
          </li>
        ))}
      </ol>
      <p role="status" className="sr-only">
        {announce}
      </p>
    </div>
  );
}
