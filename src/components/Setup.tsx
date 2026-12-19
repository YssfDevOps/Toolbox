import Logo from "./Logo";
import { CircleCheck, Download, FileText, Film, Image, LoaderCircle, Package, ShieldCheck } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { api, type ComponentId, type ComponentStatus } from "../api";
import { useComponent, useStore } from "../store";
import { formatSize } from "./files";

export const COMPONENT_LOOK: Record<ComponentId, { icon: ReactNode; color: string }> = {
  media: { icon: <Film size={18} />, color: "#7c3aed" },
  images: { icon: <Image size={18} />, color: "#0891b2" },
  documents: { icon: <FileText size={18} />, color: "#2563eb" },
  download: { icon: <Download size={18} />, color: "#c26a00" },
  pdf: { icon: <Package size={18} />, color: "#d03649" },
};

const ENGINE_NAMES: Record<string, string> = {
  ffmpeg: "FFmpeg",
  imagemagick: "ImageMagick",
  pandoc: "Pandoc",
  libreoffice: "LibreOffice",
  "yt-dlp": "yt-dlp",
  deno: "Deno",
  "7zip": "7-Zip",
  jre: "Java",
  "stirling-pdf": "Stirling-PDF",
  qpdf: "qpdf",
  tesseract: "Tesseract OCR",
};

export const engineName = (id: string) => ENGINE_NAMES[id] ?? id;

/** «a», «a y b», «a, b y c». */
export const listJoin = (items: string[]) =>
  items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;

/** Barra de progreso de la instalación en curso. */
export function InstallProgress() {
  const { install, cancelInstall } = useStore();
  if (!install.running) return null;
  const p = install.progress;
  const step = p ? (p.phase === "download" ? (p.total ? p.done / p.total : 0) : p.phase === "done" ? 1 : 0.95) : 0;
  const overall = p ? (p.index + step) / Math.max(p.count, 1) : 0;
  const text = !p
    ? "Preparando…"
    : p.phase === "download"
      ? `Descargando ${engineName(p.engine)}: ${formatSize(p.done)}${p.total ? ` de ${formatSize(p.total)}` : ""}`
      : p.phase === "verify"
        ? `Comprobando ${engineName(p.engine)}`
        : p.phase === "extract"
          ? `Instalando ${engineName(p.engine)}`
          : `${engineName(p.engine)} listo`;
  return (
    <div className="progress-box" role="status">
      <div className="spread">
        <strong>{text}</strong>
        <button type="button" className="btn small quiet" onClick={cancelInstall}>
          Cancelar
        </button>
      </div>
      <div className="bar" role="progressbar" aria-label="Instalación" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(overall * 100)}>
        <div className="bar-fill" style={{ width: `${Math.round(overall * 100)}%` }} />
      </div>
      {p && <span className="muted small">Paso {p.index + 1} de {p.count}. Cada descarga se comprueba con su huella oficial antes de instalarla.</span>}
    </div>
  );
}

/** Si falta el componente, en lugar de la herramienta se ofrece instalarlo aquí mismo. */
export function Gate({ need, what, children }: { need: ComponentId; what: string; children: ReactNode }) {
  const comp = useComponent(need);
  const { install, startInstall } = useStore();
  if (!comp || comp.installed) return <>{children}</>;
  const busy = install.running && install.ids.includes(need);
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="gate">
        <span className="gate-icon">{COMPONENT_LOOK[need].icon}</span>
        <div className="gate-body">
          <h2>Falta un componente: {comp.label}</h2>
          <p>
            Para {what}, Toolbox usa {listJoin(comp.engines.map(engineName))}. Se descarga una sola vez de su web oficial
            ({formatSize(comp.download)}) y después todo funciona sin conexión.
          </p>
          {busy ? (
            <InstallProgress />
          ) : (
            <div className="row">
              <button type="button" className="btn primary" disabled={install.running} onClick={() => startInstall([need])}>
                <Download size={16} />
                Instalar ahora
              </button>
              {install.running && <span className="muted small">Espera a que termine la instalación en curso.</span>}
            </div>
          )}
          {install.error && !install.running && <p className="callout error">{install.error}</p>}
        </div>
      </div>
    </div>
  );
}

export function ComponentRow({ c, checked, onToggle }: { c: ComponentStatus; checked: boolean; onToggle: (v: boolean) => void }) {
  const look = COMPONENT_LOOK[c.id];
  return (
    <label className="comp" data-installed={c.installed}>
      <input type="checkbox" checked={c.installed || checked} disabled={c.installed} onChange={(e) => onToggle(e.target.checked)} />
      <span className="comp-icon" style={{ background: look.color }}>
        {look.icon}
      </span>
      <span className="comp-text">
        <strong>{c.label}</strong>
        <span>{c.description}</span>
      </span>
      {c.installed ? (
        <span className="comp-size ok">
          <CircleCheck size={15} /> Instalado
        </span>
      ) : (
        <span className="comp-size">{formatSize(c.download)}</span>
      )}
    </label>
  );
}

/** Primera vez: qué instalar (todo marcado) y, después, el cortafuegos. */
export function Welcome({ onClose }: { onClose: () => void }) {
  const { setup, install, startInstall, saveSettings, refreshSetup } = useStore();
  const [chosen, setChosen] = useState<ComponentId[]>(["media", "images", "documents", "download", "pdf"]);
  const [step, setStep] = useState<"pick" | "firewall">("pick");
  const [fwError, setFwError] = useState<string | null>(null);
  const [fwBusy, setFwBusy] = useState(false);

  useEffect(() => {
    if (!setup && !install.running) refreshSetup();
  }, [setup, install.running, refreshSetup]);

  const missing = setup?.components.filter((c) => !c.installed) ?? [];
  const todo = missing.filter((c) => chosen.includes(c.id));
  const bytes = todo.reduce((n, c) => n + c.download, 0);

  async function finish() {
    await saveSettings({ welcomed: true });
    onClose();
  }

  async function installChosen() {
    const ok = await startInstall(todo.map((c) => c.id));
    if (ok) await next();
  }

  /** Tras los componentes, la protección de red; si ya está activa, se termina. */
  async function next() {
    const s = await refreshSetup();
    if (s?.firewall) await finish();
    else setStep("firewall");
  }

  async function firewall() {
    setFwBusy(true);
    setFwError(null);
    try {
      await api.firewallApply();
      await refreshSetup();
      await finish();
    } catch (e) {
      setFwError(String(e));
    } finally {
      setFwBusy(false);
    }
  }

  return (
    <div className="welcome" data-section="convert">
      <div className="welcome-card" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
        {step === "pick" ? (
          <>
            <div className="welcome-head">
              <Logo size={56} className="welcome-logo" />
              <h1 id="welcome-title">Bienvenido a Toolbox</h1>
              <p>
                Convierte, descarga, trabaja con PDF y envía archivos al móvil. Todo ocurre en este PC: tus archivos no se suben a ningún sitio.
                Antes de empezar, elige qué herramientas quieres tener listas. Se descargan una sola vez de sus webs oficiales.
              </p>
            </div>
            {!setup ? (
              <p className="muted">Comprobando lo que ya está instalado…</p>
            ) : (
              <div className="comp-list">
                {setup.components.map((c) => (
                  <ComponentRow key={c.id} c={c} checked={chosen.includes(c.id)} onToggle={(v) => setChosen((l) => (v ? [...l, c.id] : l.filter((x) => x !== c.id)))} />
                ))}
              </div>
            )}
            {install.running ? <InstallProgress /> : install.error && <p className="callout error">{install.error}</p>}
            <div className="welcome-foot">
              <button type="button" className="btn quiet" onClick={finish} disabled={install.running}>
                Ahora no
              </button>
              <span className="muted small">{todo.length ? `Descarga total: ${formatSize(bytes)}` : missing.length ? "No has marcado nada" : "Todo está instalado"}</span>
              {missing.length === 0 ? (
                <button type="button" className="btn primary big" onClick={next}>
                  Continuar
                </button>
              ) : (
                <button type="button" className="btn primary big" onClick={installChosen} disabled={install.running || !todo.length}>
                  {install.running ? <LoaderCircle size={18} className="spin" /> : <Download size={18} />}
                  {install.running ? "Instalando…" : "Instalar"}
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="welcome-head">
              <h1 id="welcome-title">Un último paso: privacidad</h1>
              <p>
                Toolbox puede pedirle a Windows que impida que sus herramientas se conecten a internet. Así, aunque un programa lo intentara, nada
                de lo que conviertas saldría de tu PC. Solo Descargar y su actualizador usan la red. También se permite que el móvil te envíe archivos
                en redes privadas.
              </p>
              <p className="muted small">Windows te pedirá permiso de administrador una vez.</p>
            </div>
            {fwError && <p className="callout error">{fwError}</p>}
            <div className="welcome-foot">
              <button type="button" className="btn quiet" onClick={finish} disabled={fwBusy}>
                Saltar
              </button>
              <button type="button" className="btn primary big" onClick={firewall} disabled={fwBusy}>
                {fwBusy ? <LoaderCircle size={18} className="spin" /> : <ShieldCheck size={18} />}
                Proteger y empezar
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
