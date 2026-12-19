import { Activity, ArrowLeftRight, Download, FileText, LayoutGrid, Send as SendIcon, Settings as SettingsIcon, ShieldCheck, Sparkles } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { api } from "./api";
import Incoming from "./components/Incoming";
import Logo from "./components/Logo";
import { ActivityDrawer, Toasts } from "./components/Results";
import { Welcome } from "./components/Setup";
import { StoreProvider, useStore, type Section } from "./store";
import { VisibleCtx } from "./visibility";
import Convert from "./tabs/Convert";
import { describeUpdate } from "./tabs/describeUpdate";

// Convertir se abre al arrancar; las demás secciones se cargan la primera vez que se visitan.
const DownloadTab = lazy(() => import("./tabs/Download"));
const Pdf = lazy(() => import("./tabs/Pdf"));
const Send = lazy(() => import("./tabs/Send"));
const Settings = lazy(() => import("./tabs/Settings"));
const Utilities = lazy(() => import("./tabs/Utilities"));

interface SectionDef {
  id: Section;
  label: string;
  title: string;
  lede: string;
  icon: ReactNode;
  render: () => ReactNode;
}

const SECTIONS: SectionDef[] = [
  { id: "convert", label: "Convertir", title: "Convertir", lede: "Cambia el formato de vídeos, audios, imágenes y documentos. El original no se toca.", icon: <ArrowLeftRight size={17} />, render: () => <Convert /> },
  { id: "download", label: "Descargar", title: "Descargar", lede: "Guarda el vídeo o el audio de un enlace.", icon: <Download size={17} />, render: () => <DownloadTab /> },
  { id: "pdf", label: "PDF", title: "PDF", lede: "Une, divide, comprime, firma y convierte PDF sin subirlos a ninguna web.", icon: <FileText size={17} />, render: () => <Pdf /> },
  { id: "send", label: "Enviar", title: "Enviar al móvil", lede: "Pasa archivos al iPhone o a otro PC por tu wifi, con la app LocalSend.", icon: <SendIcon size={17} />, render: () => <Send /> },
  { id: "utilities", label: "Utilidades", title: "Utilidades", lede: "Más de 800 herramientas pequeñas que funcionan sin conexión.", icon: <LayoutGrid size={17} />, render: () => <Utilities /> },
];
const SETTINGS: SectionDef = { id: "settings", label: "Ajustes", title: "Ajustes", lede: "Carpetas, componentes, privacidad y apariencia.", icon: <SettingsIcon size={17} />, render: () => <Settings /> };
const ALL = [...SECTIONS, SETTINGS];


function Shell() {
  const { section, go, settings, jobs, setActivityOpen, appUpdate } = useStore();
  const [visited, setVisited] = useState<Set<Section>>(new Set([section]));
  const [warning, setWarning] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [welcome, setWelcome] = useState(false);
  const buttons = useRef(new Map<Section, HTMLButtonElement>());
  const content = useRef<HTMLDivElement>(null);
  const current = ALL.find((s) => s.id === section)!;
  const running = jobs.filter((j) => j.state === "running" || j.state === "queued").length;

  useEffect(() => {
    setVisited((v) => (v.has(section) ? v : new Set(v).add(section)));
    content.current?.scrollTo({ top: 0 });
    setScrolled(false);
  }, [section]);

  useEffect(() => {
    if (settings && !settings.welcomed) setWelcome(true);
  }, [settings]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let alive = true;
    api
      .onYtdlpUpdate((o) => {
        if (o.result === "hashMismatch") setWarning(describeUpdate(o));
      })
      .then((u) => (alive ? (stop = u) : u()))
      .catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, []);

  function onKeyDown(e: KeyboardEvent) {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = ALL.findIndex((s) => s.id === section);
    const next = ALL[(i + step + ALL.length) % ALL.length];
    go(next.id);
    buttons.current.get(next.id)?.focus();
  }

  const navButton = (s: SectionDef) => (
    <button
      key={s.id}
      ref={(el) => {
        if (el) buttons.current.set(s.id, el);
      }}
      id={`tab-${s.id}`}
      className="nav-item"
      data-section={s.id}
      role="tab"
      type="button"
      aria-selected={s.id === section}
      aria-controls={`panel-${s.id}`}
      tabIndex={s.id === section ? 0 : -1}
      onClick={() => go(s.id)}
      title={s.label}
    >
      <span className="nav-icon">{s.icon}</span>
      <span className="nav-label">{s.label}</span>
    </button>
  );

  return (
    <div className="shell" data-section={section}>
      <nav className="sidebar" aria-label="Secciones">
        <div className="brand">
          <Logo size={32} className="brand-mark" />
          <span className="brand-name">Toolbox</span>
        </div>
        <div role="tablist" aria-orientation="vertical" className="nav" onKeyDown={onKeyDown}>
          {SECTIONS.map(navButton)}
          <div className="nav-spacer" />
        </div>
        <div className="nav-spacer" />
        {appUpdate?.result === "available" && (
          <button type="button" className="update-pill" onClick={() => go("settings")} title={`Toolbox ${appUpdate.release.version} está disponible`}>
            <Sparkles size={16} />
            <span>
              <strong>Versión {appUpdate.release.version}</strong>
              <small>Actualizar en un clic</small>
            </span>
          </button>
        )}
        <div className="sidebar-foot" role="tablist" aria-orientation="vertical" onKeyDown={onKeyDown}>
          {navButton(SETTINGS)}
          <p className="privacy-pill" title="Tus archivos se procesan en este PC. Solo Descargar usa internet.">
            <ShieldCheck size={16} />
            <span>Todo se procesa en este PC</span>
          </p>
        </div>
      </nav>

      <main className="main">
        <header className="topbar" data-scrolled={scrolled}>
          <span className="topbar-icon" aria-hidden="true">
            {current.icon}
          </span>
          <div className="topbar-titles">
            <h1>{current.title}</h1>
            <p className="lede">{current.lede}</p>
          </div>
          <div className="topbar-actions">
            <button type="button" className="btn" onClick={() => setActivityOpen(true)} aria-label={running ? `Actividad, ${running} en curso` : "Actividad"}>
              <Activity size={16} />
              Actividad
              {running > 0 && <span className="nav-badge" style={{ marginLeft: 2 }}>{running}</span>}
            </button>
          </div>
        </header>
        {warning && (
          <div className="banner" role="alert">
            <strong>Aviso de seguridad.</strong> {warning}
            <button type="button" className="btn small" onClick={() => setWarning(null)}>
              Entendido
            </button>
          </div>
        )}
        <div className="content" ref={content} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 4)}>
          {ALL.filter((s) => visited.has(s.id)).map((s) => (
            <div key={s.id} id={`panel-${s.id}`} role="tabpanel" aria-labelledby={`tab-${s.id}`} hidden={s.id !== section}>
              <VisibleCtx.Provider value={s.id === section}>
                <Suspense fallback={<div className="page" aria-busy="true" />}>{s.render()}</Suspense>
              </VisibleCtx.Provider>
            </div>
          ))}
        </div>
      </main>
      <ActivityDrawer />
      <Toasts />
      <Incoming />
      {welcome && <Welcome onClose={() => setWelcome(false)} />}
    </div>
  );
}

export default function App({ initialSection }: { initialSection?: Section }) {
  return (
    <StoreProvider initialSection={initialSection}>
      <Shell />
    </StoreProvider>
  );
}
