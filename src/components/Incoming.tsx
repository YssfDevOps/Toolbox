import { ShieldAlert, Smartphone } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, type IncomingRequest } from "../api";
import { formatSize } from "./files";

export { formatSize };

/** Huella en grupos de cuatro, para compararla a ojo con la que muestra el otro dispositivo. */
export function formatFingerprint(fp: string) {
  return (fp.toUpperCase().match(/.{1,4}/g) ?? []).join(" ");
}

/** Pregunta qué hacer con un envío entrante. El foco empieza en Rechazar. */
export default function Incoming() {
  const [queue, setQueue] = useState<IncomingRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState(60);
  const reject = useRef<HTMLButtonElement>(null);
  const req = queue[0];

  useEffect(() => {
    let stop: (() => void) | undefined;
    let alive = true;
    api
      .onSendIncoming((r) => setQueue((q) => [...q, r]))
      .then((u) => (alive ? (stop = u) : u()))
      .catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, []);

  useEffect(() => {
    if (!req) return;
    setLeft(60);
    setError(null);
    reject.current?.focus();
    const t = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(t);
  }, [req]);

  useEffect(() => {
    // El servidor rechaza solo a los 60 s: el aviso desaparece a la vez.
    if (req && left <= 0) setQueue((q) => q.slice(1));
  }, [left, req]);

  if (!req) return null;

  async function answer(accept: boolean) {
    try {
      await api.sendAnswer(req.id, accept, accept ? req.files.map((f) => f.id) : []);
      setQueue((q) => q.slice(1));
    } catch (e) {
      setError(String(e));
      setTimeout(() => setQueue((q) => q.slice(1)), 2500);
    }
  }

  const title = `${req.alias} quiere enviarte ${req.files.length === 1 ? "un archivo" : `${req.files.length} archivos`}`;
  return (
    <div className="modal-wrap" data-section="send">
      <div
        className="modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="incoming-title"
        aria-describedby="incoming-desc"
        onKeyDown={(e) => {
          if (e.key === "Escape") answer(false);
        }}
      >
        <div className="row" style={{ gap: 12 }}>
          <span className="device-icon">
            <Smartphone size={20} />
          </span>
          <div className="stack" style={{ gap: 2 }}>
            <h2 id="incoming-title">{title}</h2>
            <span className="muted small">
              {[req.deviceModel, req.ip, `${formatSize(req.total)} en total`].filter(Boolean).join(", ")}
            </span>
          </div>
        </div>
        <div id="incoming-desc" className="stack">
          {req.fingerprintChanged && (
            <p className="callout error" role="alert">
              <ShieldAlert size={16} />
              La huella de «{req.alias}» no es la de la última vez. Si no has reinstalado LocalSend en ese dispositivo, rechaza el envío.
            </p>
          )}
          <ul className="incoming-files" aria-label="Archivos">
            {req.files.map((f) => (
              <li key={f.id}>
                <span>{f.name}</span> <span className="muted">{formatSize(f.size)}</span>
              </li>
            ))}
          </ul>
          <p className="muted small">
            Huella {req.verified ? "comprobada" : "sin verificar"}: <span className="fp">{formatFingerprint(req.fingerprint)}</span>
          </p>
        </div>
        {error && <p className="callout error">{error}</p>}
        <div className="modal-actions">
          <span className="muted small" style={{ marginRight: "auto", alignSelf: "center" }} aria-live="off">
            Se rechaza solo en {Math.max(left, 0)} s
          </span>
          <button ref={reject} type="button" className="btn" onClick={() => answer(false)}>
            Rechazar
          </button>
          <button type="button" className="btn primary" onClick={() => answer(true)}>
            Aceptar y guardar
          </button>
        </div>
      </div>
    </div>
  );
}
