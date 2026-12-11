import { useEffect, useRef, useState } from "react";
import { api, type IncomingRequest } from "../api";

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString("es-ES", { maximumFractionDigits: v < 10 ? 1 : 0 })} ${units[i]}`;
}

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
    <div className="scrim">
      <div
        className="incoming"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="incoming-title"
        aria-describedby="incoming-desc"
        onKeyDown={(e) => {
          if (e.key === "Escape") answer(false);
        }}
      >
        <h2 id="incoming-title">{title}</h2>
        <div id="incoming-desc">
          <p className="muted">
            {req.deviceModel ? `${req.deviceModel} · ` : ""}
            {req.ip} · {formatSize(req.total)} en total
          </p>
          {req.fingerprintChanged && (
            <p className="warn" role="alert">
              La huella de «{req.alias}» no es la de la última vez. Si no has reinstalado LocalSend en ese dispositivo, rechaza el
              envío.
            </p>
          )}
          <p className="fingerprint">
            <span className="muted">Huella{req.verified ? " (comprobada)" : " (no verificada)"}:</span>{" "}
            <code>{formatFingerprint(req.fingerprint)}</code>
          </p>
          <ul className="incoming-files" aria-label="Archivos">
            {req.files.map((f) => (
              <li key={f.id}>
                <span>{f.name}</span> <span className="muted">{formatSize(f.size)}</span>
              </li>
            ))}
          </ul>
        </div>
        {error && <p className="job-error">{error}</p>}
        <div className="row">
          <button ref={reject} type="button" className="secondary" onClick={() => answer(false)}>
            Rechazar
          </button>
          <button type="button" className="primary inline" onClick={() => answer(true)}>
            Aceptar
          </button>
          <span className="muted" aria-live="off">
            Se rechaza solo en {Math.max(left, 0)} s
          </span>
        </div>
      </div>
    </div>
  );
}
