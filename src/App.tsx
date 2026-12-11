import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Convert from "./tabs/Convert";

const TABS = [
  { id: "convert", label: "Convertir" },
  { id: "download", label: "Descargar" },
  { id: "pdf", label: "PDF" },
  { id: "send", label: "Enviar" },
  { id: "settings", label: "Ajustes" },
] as const;

type TabId = (typeof TABS)[number]["id"];

const PANELS: Partial<Record<TabId, () => ReactNode>> = {
  convert: () => <Convert />,
};

function Pending({ title }: { title: string }) {
  return (
    <>
      <h1>{title}</h1>
      <p>Disponible en un hito posterior</p>
    </>
  );
}

export default function App() {
  const [active, setActive] = useState<TabId>("convert");
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const index = TABS.findIndex((t) => t.id === active);

  function onKeyDown(e: KeyboardEvent) {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (index + step + TABS.length) % TABS.length;
    setActive(TABS[next].id);
    buttons.current[next]?.focus();
  }

  return (
    <div className="shell">
      <nav className="drawers" aria-label="Herramientas">
        <div role="tablist" aria-orientation="vertical" onKeyDown={onKeyDown}>
          {TABS.map((tab, i) => (
            <button
              key={tab.id}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              id={`tab-${tab.id}`}
              className="drawer"
              role="tab"
              type="button"
              aria-selected={tab.id === active}
              aria-controls="panel"
              tabIndex={tab.id === active ? 0 : -1}
              onClick={() => setActive(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </nav>
      <main id="panel" className="bench" role="tabpanel" aria-labelledby={`tab-${active}`}>
        {PANELS[active]?.() ?? <Pending title={TABS[index].label} />}
      </main>
    </div>
  );
}
