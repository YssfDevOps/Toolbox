import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, type Device, type SendStatus } from "../api";
import DropZone, { baseName } from "../components/DropZone";
import { formatFingerprint } from "../components/Incoming";
import JobList from "../components/JobList";

function DeviceCard({ d, selected, onSelect }: { d: Device; selected: boolean; onSelect: () => void }) {
  return (
    <li>
      <label className={`device${selected ? " selected" : ""}`}>
        <input type="radio" name="device" checked={selected} onChange={onSelect} />
        <span className="device-name">{d.alias}</span>
        <span className="muted">
          {[d.deviceModel, d.ip].filter(Boolean).join(" · ")}
          {d.verified ? " · huella comprobada" : " · huella sin comprobar"}
        </span>
        {d.fingerprintChanged && (
          <span className="warn" role="alert">
            La huella de este dispositivo ha cambiado desde la última vez. Si no has reinstalado LocalSend en él, no envíes nada.
          </span>
        )}
      </label>
    </li>
  );
}

export default function Send() {
  const [status, setStatus] = useState<SendStatus | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [ip, setIp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [received, setReceived] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    const stops: (() => void)[] = [];
    const keep = (u: () => void) => (alive ? stops.push(u) : u());
    api
      .sendActivate(true)
      .then(() => api.sendStatus())
      .then((s) => {
        if (!alive) return;
        setStatus(s);
        setDevices(s.devices);
      })
      .catch((e) => alive && setError(String(e)));
    api.onSendDevices((d) => setDevices(d)).then(keep).catch(() => {});
    api.onSendReceived((p) => setReceived((r) => [p, ...r])).then(keep).catch(() => {});
    return () => {
      alive = false;
      stops.forEach((s) => s());
      api.sendActivate(false).catch(() => {});
    };
  }, []);

  const onFiles = useCallback((p: string[]) => setFiles(p), []);

  async function scan() {
    setBusy(true);
    setError(null);
    try {
      await api.sendScan();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function addIp(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const d = await api.sendAddIp(ip.trim());
      setChosen(d.fingerprint);
      setIp("");
    } catch (err) {
      setError(String(err));
    }
  }

  async function send() {
    if (!chosen || files.length === 0) return;
    setError(null);
    try {
      await api.sendFiles(chosen, files);
      setFiles([]);
    } catch (e) {
      setError(String(e));
    }
  }

  const target = devices.find((d) => d.fingerprint === chosen);

  return (
    <>
      <h1>Enviar</h1>
      <p className="lede">Al iPhone y a otros dispositivos con la app LocalSend, por la red de casa. Nada pasa por internet.</p>
      {status && (
        <p className="muted">
          Este PC aparece como <strong>{status.alias}</strong>. Huella: <code>{formatFingerprint(status.fingerprint).slice(0, 19)}…</code>
        </p>
      )}
      {status?.receiveError && <p className="notice">{status.receiveError}</p>}
      {status && !status.multicast && (
        <p className="notice">La búsqueda automática no está disponible en esta red. Usa «Buscar en la red» o escribe la IP.</p>
      )}

      <section aria-labelledby="devices-h">
        <h2 id="devices-h">Dispositivos</h2>
        {devices.length === 0 ? (
          <p className="muted">Abre LocalSend en el iPhone, con la misma wifi que este PC. Aparecerá aquí.</p>
        ) : (
          <ul className="devices" aria-label="Dispositivos encontrados">
            {devices.map((d) => (
              <DeviceCard key={d.fingerprint} d={d} selected={d.fingerprint === chosen} onSelect={() => setChosen(d.fingerprint)} />
            ))}
          </ul>
        )}
        <div className="row">
          <button type="button" className="secondary" onClick={scan} disabled={busy}>
            {busy ? "Buscando…" : "Buscar en la red"}
          </button>
          <form className="row" onSubmit={addIp}>
            <label htmlFor="send-ip" className="muted">
              O escribe su IP
            </label>
            <input id="send-ip" inputMode="decimal" spellCheck={false} autoComplete="off" placeholder="192.168.1.40" value={ip} onChange={(e) => setIp(e.target.value)} />
            <button type="submit" className="ghost" disabled={!ip.trim()}>
              Añadir
            </button>
          </form>
        </div>
      </section>

      <section aria-labelledby="files-h">
        <h2 id="files-h">Archivos</h2>
        <DropZone files={files} onFiles={onFiles} hint="Suelta aquí lo que quieras enviar." />
        <button type="button" className="primary" disabled={!target || files.length === 0} onClick={send}>
          {target ? `Enviar a ${target.alias}` : "Elige un dispositivo"}
        </button>
      </section>

      {error && (
        <p className="job-error" role="alert">
          {error}
        </p>
      )}

      <JobList kind="send" />

      {received.length > 0 && (
        <section aria-labelledby="received-h" className="jobs">
          <h2 id="received-h">Recibido</h2>
          <ul className="received">
            {received.map((p) => (
              <li key={p}>
                <span title={p}>{baseName(p)}</span>
                <button type="button" className="ghost" onClick={() => api.sendReveal(p).catch((e) => setError(String(e)))}>
                  Mostrar en la carpeta
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
