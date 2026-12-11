import { useEffect, useState } from "react";
import { api, type EngineInfo, type Settings as S, type UpdateOutcome, type YtdlpStatus } from "../api";
import OutputPicker from "../components/OutputPicker";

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

export default function Settings() {
  const [settings, setSettings] = useState<S | null>(null);
  const [status, setStatus] = useState<YtdlpStatus | null>(null);
  const [engines, setEngines] = useState<EngineInfo[]>([]);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => {
    api.settingsGet().then(setSettings).catch(() => {});
    api.ytdlpStatus().then(setStatus).catch(() => {});
    api.engineVersions().then(setEngines).catch(() => {});
  }, []);

  async function save(next: S) {
    setSettings(next);
    await api.settingsSet(next);
  }

  async function checkNow() {
    setChecking(true);
    try {
      setResult(describeUpdate(await api.ytdlpCheckNow()));
      setStatus(await api.ytdlpStatus());
    } finally {
      setChecking(false);
    }
  }

  if (!settings) return <h1>Ajustes</h1>;

  return (
    <>
      <h1>Ajustes</h1>
      <section className="settings-block">
        <h2>Dónde se guardan los resultados</h2>
        <OutputPicker
          dir={settings.outputDir}
          fallback="junto al original (descargas: carpeta Descargas)"
          onChange={(d) => save({ ...settings, outputDir: d })}
        />
      </section>

      <section className="settings-block">
        <h2>Enviar</h2>
        <div className="field">
          <label htmlFor="alias">Nombre de este PC en LocalSend</label>
          <input
            id="alias"
            key={settings.deviceAlias}
            defaultValue={settings.deviceAlias}
            maxLength={60}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== settings.deviceAlias) save({ ...settings, deviceAlias: v });
            }}
          />
        </div>
        <p className="muted">Lo recibido se guarda en:</p>
        <OutputPicker dir={settings.receiveDir} fallback="la carpeta Descargas" onChange={(d) => save({ ...settings, receiveDir: d })} />
        <label className="switch field">
          <input
            type="checkbox"
            checked={settings.alwaysReceive}
            onChange={(e) => save({ ...settings, alwaysReceive: e.target.checked })}
          />
          Recibir aunque la pestaña Enviar esté cerrada
        </label>
        <p className="muted">Siempre se te pregunta antes de guardar nada. Con esto apagado, el PC solo es visible con Enviar abierta.</p>
      </section>

      <section className="settings-block">
        <h2>yt-dlp</h2>
        <label className="switch">
          <input
            type="checkbox"
            checked={settings.ytdlpAutoUpdate}
            onChange={(e) => save({ ...settings, ytdlpAutoUpdate: e.target.checked })}
          />
          Actualizar yt-dlp automáticamente al abrir la app
        </label>
        <p className="muted">
          Solo se instalan versiones oficiales cuya huella SHA-256 coincide con la publicada. Es el único motor que usa
          internet, además de para descargar.
        </p>
        <div className="row">
          <span>Versión en uso: <strong>{status?.version ?? "—"}</strong></span>
          <button type="button" className="secondary" disabled={checking} onClick={checkNow}>
            {checking ? "Buscando…" : "Buscar ahora"}
          </button>
        </div>
        {result && <p role="status">{result}</p>}
        {status && status.log.length > 0 && (
          <details className="log">
            <summary>Registro de actualizaciones</summary>
            <ul>
              {status.log.map((e, i) => (
                <li key={i}>
                  <time>{e.date.replace("T", " ").replace("Z", " UTC")}</time> · {e.from}
                  {e.to ? ` → ${e.to}` : ""} · {describeUpdate(e.outcome)}
                  {e.sha256 && <code title="SHA-256">{e.sha256.slice(0, 16)}…</code>}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="settings-block">
        <h2>Motores</h2>
        <table className="engines">
          <thead>
            <tr>
              <th scope="col">Motor</th>
              <th scope="col">Versión</th>
              <th scope="col">Licencia</th>
              <th scope="col">Estado</th>
            </tr>
          </thead>
          <tbody>
            {engines.map((e) => (
              <tr key={e.id}>
                <td>{e.id}</td>
                <td>{e.version}</td>
                <td>{e.license}</td>
                <td>{e.installed ? "Verificado" : "Falta: ejecuta npm run engines"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
