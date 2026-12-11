import { CircleCheck, Download, FolderOpen, LoaderCircle, Monitor, Moon, RefreshCw, RotateCcw, ShieldAlert, ShieldCheck, Sun } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { api, type ComponentId, type EngineInfo, type UpdateOutcome, type YtdlpStatus } from "../api";
import { formatSize } from "../components/files";
import { COMPONENT_LOOK, engineName, InstallProgress } from "../components/Setup";
import { useStore } from "../store";
import { useSectionVisible } from "../visibility";

export function describeUpdate(o: UpdateOutcome): string {
  switch (o.result) {
    case "upToDate":
      return `Ya tienes la última versión (${o.version}).`;
    case "installed":
      return `Actualizado de ${o.from} a ${o.to}.`;
    case "hashMismatch":
      return `La versión ${o.version} no coincide con su huella SHA-256 oficial. No se ha instalado y se sigue usando la anterior.`;
    case "offline":
      return "Sin conexión. Se sigue usando la versión instalada.";
    case "disabled":
      return "La actualización automática está apagada.";
    case "error":
      return `No se ha podido comprobar: ${o.message}`;
  }
}

function Setting({ title, text, children, wide }: { title: string; text?: ReactNode; children?: ReactNode; wide?: ReactNode }) {
  return (
    <div className="setting">
      <div className="setting-text">
        <strong>{title}</strong>
        {text && <span>{text}</span>}
      </div>
      <div className="row">{children}</div>
      {wide && <div className="setting-wide">{wide}</div>}
    </div>
  );
}

export default function Settings() {
  const visible = useSectionVisible();
  const { settings, saveSettings, setup, refreshSetup, install, startInstall, info, pushToast } = useStore();
  const [status, setStatus] = useState<YtdlpStatus | null>(null);
  const [engines, setEngines] = useState<EngineInfo[]>([]);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [fwBusy, setFwBusy] = useState(false);
  const [fwError, setFwError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    api.ytdlpStatus().then(setStatus).catch(() => {});
    api.engineVersions().then(setEngines).catch(() => {});
    refreshSetup();
  }, [visible, refreshSetup, install.running]);

  async function checkNow() {
    setChecking(true);
    try {
      setResult(describeUpdate(await api.ytdlpCheckNow()));
      setStatus(await api.ytdlpStatus());
    } finally {
      setChecking(false);
    }
  }

  async function firewall() {
    setFwBusy(true);
    setFwError(null);
    try {
      await api.firewallApply();
      await refreshSetup();
      pushToast({ kind: "done", title: "Protección activada", text: "Los componentes ya no pueden conectarse a internet." });
    } catch (e) {
      setFwError(String(e));
    } finally {
      setFwBusy(false);
    }
  }

  const fail = (e: unknown) => pushToast({ kind: "failed", title: "No se ha podido abrir", text: String(e) });

  if (!settings) return <div className="page" />;
  const missing = setup?.components.filter((c) => !c.installed) ?? [];

  return (
    <div className="page">
      <section className="settings-section">
        <h2>Apariencia</h2>
        <Setting title="Tema" text="Por defecto sigue al de Windows.">
          <div className="seg" role="group" aria-label="Tema">
            {(
              [
                ["system", "Sistema", <Monitor size={14} key="s" />],
                ["light", "Claro", <Sun size={14} key="l" />],
                ["dark", "Oscuro", <Moon size={14} key="d" />],
              ] as const
            ).map(([v, label, icon]) => (
              <button key={v} type="button" aria-pressed={settings.theme === v} onClick={() => saveSettings({ theme: v })}>
                <span className="row" style={{ gap: 6 }}>
                  {icon}
                  {label}
                </span>
              </button>
            ))}
          </div>
        </Setting>
      </section>

      <section className="settings-section">
        <h2>Carpetas</h2>
        <Setting
          title="Dónde se guardan los resultados"
          text={settings.outputDir ? <bdi title={settings.outputDir}>{settings.outputDir}</bdi> : "Junto al archivo original. Las descargas van a Descargas."}
        >
          <button
            type="button"
            className="btn small"
            onClick={async () => {
              const d = await api.pickFolder();
              if (d) saveSettings({ outputDir: d });
            }}
          >
            Elegir carpeta
          </button>
          {settings.outputDir && (
            <>
              <button type="button" className="btn small" onClick={() => api.openDir("output").catch(fail)}>
                <FolderOpen size={14} />
                Abrir
              </button>
              <button type="button" className="btn small quiet" onClick={() => saveSettings({ outputDir: null })} title="Volver a guardar junto al original">
                <RotateCcw size={14} />
                Junto al original
              </button>
            </>
          )}
        </Setting>
        <Setting title="Lo que recibes desde el móvil" text={settings.receiveDir ? <bdi title={settings.receiveDir}>{settings.receiveDir}</bdi> : "En Descargas."}>
          <button
            type="button"
            className="btn small"
            onClick={async () => {
              const d = await api.pickFolder();
              if (d) saveSettings({ receiveDir: d });
            }}
          >
            Elegir carpeta
          </button>
          <button type="button" className="btn small" onClick={() => api.openDir("receive").catch(fail)}>
            <FolderOpen size={14} />
            Abrir
          </button>
          {settings.receiveDir && (
            <button type="button" className="btn small quiet" onClick={() => saveSettings({ receiveDir: null })}>
              <RotateCcw size={14} />
              Descargas
            </button>
          )}
        </Setting>
        <Setting title="Datos de la app" text={info ? <bdi title={info.dataDir}>{info.dataDir}</bdi> : undefined}>
          <button type="button" className="btn small" onClick={() => api.openDir("data").catch(fail)}>
            <FolderOpen size={14} />
            Abrir
          </button>
        </Setting>
      </section>

      <section className="settings-section">
        <h2>Componentes</h2>
        <Setting
          title={missing.length ? missing.length === 1 ? "Falta 1 componente" : `Faltan ${missing.length} componentes` : "Todo instalado"}
          text={
            missing.length
              ? `Descarga: ${formatSize(missing.reduce((n, c) => n + c.download, 0))}. Cada archivo se comprueba con su huella oficial.`
              : "Las herramientas funcionan sin conexión."
          }
        >
          {missing.length > 0 && (
            <button type="button" className="btn primary small" disabled={install.running} onClick={() => startInstall(missing.map((c) => c.id) as ComponentId[])}>
              <Download size={14} />
              Instalar lo que falta
            </button>
          )}
        </Setting>
        {install.running && <InstallProgress />}
        {install.error && !install.running && <p className="callout error">{install.error}</p>}
        <div className="comp-list" style={{ marginTop: 8 }}>
          {setup?.components.map((c) => (
            <div key={c.id} className="comp" data-installed="true" style={{ gridTemplateColumns: "auto minmax(0, 1fr) auto" }}>
              <span className="comp-icon" style={{ background: COMPONENT_LOOK[c.id].color }}>
                {COMPONENT_LOOK[c.id].icon}
              </span>
              <span className="comp-text">
                <strong>{c.label}</strong>
                <span>{c.engines.map(engineName).join(", ")}</span>
              </span>
              {c.installed ? (
                <span className="comp-size ok">
                  <CircleCheck size={15} /> Instalado
                </span>
              ) : (
                <button type="button" className="btn small" disabled={install.running} onClick={() => startInstall([c.id])}>
                  Instalar ({formatSize(c.download)})
                </button>
              )}
            </div>
          ))}
        </div>
        {engines.length > 0 && (
          <details className="log" style={{ marginTop: 10 }}>
            <summary>Versiones y licencias</summary>
            <table className="table" style={{ marginTop: 8 }}>
              <thead>
                <tr>
                  <th scope="col">Programa</th>
                  <th scope="col">Versión</th>
                  <th scope="col">Licencia</th>
                  <th scope="col">Estado</th>
                </tr>
              </thead>
              <tbody>
                {engines.map((e) => (
                  <tr key={e.id}>
                    <td>{engineName(e.id)}</td>
                    <td>{e.version}</td>
                    <td>{e.license}</td>
                    <td className={e.installed ? "status-ok" : "status-missing"}>{e.installed ? "Comprobado" : "No instalado"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
      </section>

      <section className="settings-section">
        <h2>Privacidad</h2>
        <Setting
          title={setup?.firewall ? "Componentes sin acceso a internet" : "Bloquear internet a los componentes"}
          text={
            setup?.firewall
              ? "El cortafuegos de Windows impide que se conecten. Solo Descargar y su actualizador usan la red, y el móvil puede enviarte archivos en redes privadas."
              : "Pide a Windows que impida que los componentes se conecten a internet. Hay que repetirlo al instalar componentes nuevos. Windows te pedirá permiso de administrador."
          }
        >
          {setup?.firewall ? (
            <span className="comp-size ok">
              <ShieldCheck size={15} /> Activado
            </span>
          ) : (
            <button type="button" className="btn primary small" onClick={firewall} disabled={fwBusy}>
              {fwBusy ? <LoaderCircle size={14} className="spin" /> : <ShieldAlert size={14} />}
              Activar
            </button>
          )}
        </Setting>
        {fwError && <p className="callout error">{fwError}</p>}
      </section>

      <section className="settings-section">
        <h2>Enviar</h2>
        <Setting title="Nombre de este PC" text="Así lo verás en LocalSend, en el móvil.">
          <input
            className="input"
            style={{ width: 220 }}
            aria-label="Nombre de este PC"
            key={settings.deviceAlias}
            defaultValue={settings.deviceAlias}
            maxLength={60}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== settings.deviceAlias) saveSettings({ deviceAlias: v });
            }}
          />
        </Setting>
        <Setting title="Recibir siempre" text="Con esto apagado, el PC solo es visible mientras la sección Enviar está abierta. Siempre se te pregunta antes de guardar nada.">
          <label className="switch">
            <input type="checkbox" aria-label="Recibir aunque Enviar esté cerrada" checked={settings.alwaysReceive} onChange={(e) => saveSettings({ alwaysReceive: e.target.checked })} />
          </label>
        </Setting>
      </section>

      <section className="settings-section">
        <h2>Descargar</h2>
        <Setting title="Actualizar yt-dlp al abrir la app" text="Las webs cambian a menudo y yt-dlp se adapta. Solo se instalan versiones oficiales cuya huella SHA-256 coincide.">
          <label className="switch">
            <input type="checkbox" aria-label="Actualizar yt-dlp automáticamente" checked={settings.ytdlpAutoUpdate} onChange={(e) => saveSettings({ ytdlpAutoUpdate: e.target.checked })} />
          </label>
        </Setting>
        <Setting title="Versión de yt-dlp" text={result ?? status?.version ?? "No instalado"}>
          <button type="button" className="btn small" disabled={checking} onClick={checkNow}>
            {checking ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}
            {checking ? "Buscando…" : "Buscar actualización"}
          </button>
        </Setting>
        {status && status.log.length > 0 && (
          <details className="log">
            <summary>Registro de actualizaciones</summary>
            <ul>
              {status.log.map((e, i) => (
                <li key={i}>
                  <time>{e.date.replace("T", " ").replace("Z", " UTC")}</time>: {describeUpdate(e.outcome)}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="settings-section">
        <h2>Acerca de</h2>
        <Setting title={`Toolbox ${info?.version ?? ""}`} text="Software libre. Usa FFmpeg, ImageMagick, Pandoc, LibreOffice, yt-dlp, Stirling-PDF, Tesseract y OpenJellyKit, cada uno con su licencia." />
      </section>
    </div>
  );
}
