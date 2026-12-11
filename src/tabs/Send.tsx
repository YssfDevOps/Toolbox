import { FolderOpen, Laptop, LoaderCircle, Monitor, Radar, Send as SendIcon, Smartphone } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { api, type Device, type SendStatus } from "../api";
import FileTray from "../components/FileTray";
import { baseName } from "../components/files";
import { formatFingerprint } from "../components/Incoming";
import { SectionResults } from "../components/Results";
import { useStore } from "../store";
import { useSectionVisible } from "../visibility";

function deviceIcon(d: Device) {
  const t = (d.deviceType ?? "").toLowerCase();
  if (t === "mobile") return <Smartphone size={19} />;
  if (t === "desktop" || t === "web") return <Monitor size={19} />;
  return <Laptop size={19} />;
}

function DeviceCard({ d, selected, onSelect }: { d: Device; selected: boolean; onSelect: () => void }) {
  return (
    <li>
      <label className="device">
        <input type="radio" name="device" checked={selected} onChange={onSelect} />
        <span className="device-icon">{deviceIcon(d)}</span>
        <span className="device-name">{d.alias}</span>
        <span className="device-meta">
          {[d.deviceModel, d.ip].filter(Boolean).join(", ")}
          {d.verified ? "" : ". Huella sin comprobar"}
        </span>
        {d.fingerprintChanged && (
          <span className="device-warn" role="alert">
            Su huella ha cambiado desde la última vez. Si no has reinstalado LocalSend en él, no le envíes nada.
          </span>
        )}
      </label>
    </li>
  );
}

export default function Send() {
  const visible = useSectionVisible();
  const { settings } = useStore();
  const [status, setStatus] = useState<SendStatus | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [ip, setIp] = useState("");
  const [scanning, setScanning] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [received, setReceived] = useState<string[]>([]);

  // El PC solo es visible mientras esta sección está a la vista (salvo que se pida en Ajustes).
  useEffect(() => {
    if (!visible) return;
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
  }, [visible]);

  async function scan() {
    setScanning(true);
    setError(null);
    try {
      await api.sendScan();
    } catch (e) {
      setError(String(e));
    } finally {
      setScanning(false);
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
    setSending(true);
    try {
      await api.sendFiles(chosen, files);
      setFiles([]);
    } catch (e) {
      setError(String(e));
    } finally {
      setSending(false);
    }
  }

  const target = devices.find((d) => d.fingerprint === chosen);

  return (
    <div className="page">
      {status && (
        <div className="identity">
          <span className="scan-dot" aria-hidden="true" />
          <span>
            Este PC aparece como <strong>{status.alias}</strong>. Huella <span className="fp">{formatFingerprint(status.fingerprint).slice(0, 19)}…</span>
          </span>
        </div>
      )}
      {status?.receiveError && <p className="callout warn">{status.receiveError}</p>}
      {status && !status.multicast && <p className="callout warn">En esta red no funciona la búsqueda automática. Pulsa Buscar o escribe la IP del móvil.</p>}

      <section className="block" aria-labelledby="devices-h">
        <div className="block-head">
          <h2 id="devices-h">1. Elige el dispositivo</h2>
          <button type="button" className="btn small" onClick={scan} disabled={scanning}>
            {scanning ? <LoaderCircle size={14} className="spin" /> : <Radar size={14} />}
            {scanning ? "Buscando…" : "Buscar"}
          </button>
        </div>
        {devices.length === 0 ? (
          <div className="callout">
            <Smartphone size={18} />
            <div className="callout-body">
              <span>
                <strong>Abre LocalSend en el móvil</strong>, conectado a la misma wifi que este PC, y aparecerá aquí. LocalSend es gratis en la App Store y en
                Google Play.
              </span>
            </div>
          </div>
        ) : (
          <ul className="devices" aria-label="Dispositivos encontrados">
            {devices.map((d) => (
              <DeviceCard key={d.fingerprint} d={d} selected={d.fingerprint === chosen} onSelect={() => setChosen(d.fingerprint)} />
            ))}
          </ul>
        )}
        <form className="row" onSubmit={addIp}>
          <label htmlFor="send-ip" className="muted small">
            ¿No aparece? Escribe su IP:
          </label>
          <input
            id="send-ip"
            className="input"
            style={{ width: 180, minHeight: 32 }}
            inputMode="decimal"
            spellCheck={false}
            autoComplete="off"
            placeholder="192.168.1.40"
            value={ip}
            onChange={(e) => setIp(e.target.value)}
          />
          <button type="submit" className="btn small" disabled={!ip.trim()}>
            Añadir
          </button>
        </form>
      </section>

      <section className="block" aria-labelledby="files-h">
        <div className="block-head">
          <h2 id="files-h">2. Añade lo que quieras enviar</h2>
        </div>
        <FileTray files={files} onChange={setFiles} title="Suelta aquí fotos, vídeos o documentos" hint="O pulsa para elegirlos. Puedes enviar varios a la vez." icon={<SendIcon size={24} />} />
      </section>

      <div className="actionbar">
        <span className="muted small">El otro dispositivo tiene que aceptar el envío. Nada pasa por internet.</span>
        <button type="button" className="btn primary big" disabled={!target || files.length === 0 || sending} onClick={send}>
          {sending ? <LoaderCircle size={18} className="spin" /> : <SendIcon size={18} />}
          {target ? `Enviar a ${target.alias}` : "Elige un dispositivo"}
        </button>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>

      <SectionResults kind="send" title="Envíos" />

      <section className="block" aria-labelledby="received-h">
        <div className="block-head">
          <h2 id="received-h">Recibido</h2>
          <button type="button" className="btn small" onClick={() => api.openDir("receive").catch((e) => setError(String(e)))}>
            <FolderOpen size={14} />
            Abrir la carpeta
          </button>
        </div>
        {received.length === 0 ? (
          <p className="muted small">
            Lo que te envíen desde el móvil se guarda en {settings?.receiveDir ?? "Descargas"}. Siempre se te pregunta antes.
            {!settings?.alwaysReceive && " Solo se recibe con esta sección abierta: puedes cambiarlo en Ajustes."}
          </p>
        ) : (
          <ul className="results">
            {received.map((p) => (
              <li key={p} className="result" data-state="done">
                <span className="result-icon">
                  <SendIcon size={16} />
                </span>
                <div className="result-main">
                  <span className="result-title" title={p}>
                    {baseName(p)}
                  </span>
                </div>
                <div className="result-actions">
                  <button type="button" className="btn small" onClick={() => api.sendReveal(p).catch((e) => setError(String(e)))}>
                    <FolderOpen size={14} />
                    Mostrar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
