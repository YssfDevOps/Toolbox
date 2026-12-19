import { CircleCheck, Download, LoaderCircle, RefreshCw, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api";
import { useStore } from "../store";
import { formatSize } from "./files";

/** Versión de Toolbox, búsqueda de versiones nuevas y actualización en un clic (sin desinstalar). */
export default function AppUpdate() {
  const { info, appUpdate, checkAppUpdate, settings, saveSettings } = useStore();
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let alive = true;
    api
      .onAppUpdateProgress(setProgress)
      .then((u) => (alive ? (stop = u) : u()))
      .catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, []);

  async function check() {
    setChecking(true);
    setError(null);
    try {
      await checkAppUpdate();
      setChecked(true);
    } finally {
      setChecking(false);
    }
  }

  async function install() {
    setInstalling(true);
    setError(null);
    setProgress(null);
    try {
      await api.appUpdateInstall();
    } catch (e) {
      setError(String(e));
      setInstalling(false);
    }
  }

  const available = appUpdate?.result === "available" ? appUpdate.release : null;
  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : null;
  const downloaded = progress && progress.total > 0 && progress.done >= progress.total;

  return (
    <div className="app-update">
      <div className="setting">
        <div className="setting-text">
          <strong>Toolbox {info?.version ?? ""}</strong>
          <span>
            {appUpdate?.result === "upToDate" && checked ? (
              <span className="status-ok">
                <CircleCheck size={14} style={{ verticalAlign: -2 }} /> Tienes la última versión.
              </span>
            ) : appUpdate?.result === "offline" && checked ? (
              "Sin conexión: no se ha podido comprobar."
            ) : appUpdate?.result === "error" && checked ? (
              `No se ha podido comprobar: ${appUpdate.message}`
            ) : (
              "Las versiones nuevas se instalan encima, sin desinstalar nada."
            )}
          </span>
        </div>
        <div className="row">
          <button type="button" className="btn small" onClick={check} disabled={checking || installing}>
            {checking ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}
            {checking ? "Buscando…" : "Buscar actualizaciones"}
          </button>
        </div>
      </div>

      {available && (
        <div className="update-card" role="region" aria-label="Versión nueva disponible">
          <span className="update-icon">
            <Sparkles size={20} />
          </span>
          <div className="update-body">
            <strong>Toolbox {available.version} está disponible</strong>
            <span>
              Se instala encima en un momento. Tus ajustes y tus componentes (LibreOffice, FFmpeg…) se conservan: no hay que volver a descargarlos. Toolbox se
              cerrará y volverá a abrirse sola.
            </span>
            {available.notes && (
              <details className="log">
                <summary>Novedades</summary>
                <p className="notes">{available.notes}</p>
              </details>
            )}
            {installing && (
              <div className="stack" style={{ gap: 6 }}>
                <div className="bar" role="progressbar" aria-label="Descargando la versión nueva" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined} data-indeterminate={pct === null}>
                  <div className="bar-fill" style={{ width: `${pct ?? 0}%` }} />
                </div>
                <span className="muted small" role="status">
                  {downloaded
                    ? "Instalando… Toolbox se cerrará y volverá a abrirse."
                    : progress
                      ? `Descargando… ${formatSize(progress.done)} de ${formatSize(progress.total)}`
                      : "Preparando la descarga…"}
                </span>
              </div>
            )}
            {error && (
              <p className="callout error" role="alert">
                {error}
              </p>
            )}
          </div>
          {!installing && (
            <button type="button" className="btn primary" onClick={install}>
              <Download size={16} />
              Actualizar ahora{available.size ? ` (${formatSize(available.size)})` : ""}
            </button>
          )}
        </div>
      )}

      {settings && (
        <div className="setting">
          <div className="setting-text">
            <strong>Avisar de versiones nuevas</strong>
            <span>Al abrir la app se consulta GitHub. No se envía nada tuyo.</span>
          </div>
          <div className="row">
            <label className="switch">
              <input
                type="checkbox"
                aria-label="Avisar de versiones nuevas de Toolbox"
                checked={settings.appUpdateCheck}
                onChange={(e) => saveSettings({ appUpdateCheck: e.target.checked })}
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
