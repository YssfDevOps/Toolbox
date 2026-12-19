import { Check, CircleAlert, Clock, ExternalLink, FolderOpen, Inbox, LoaderCircle, Trash2, X } from "lucide-react";
import { useEffect } from "react";
import { api, type JobView } from "../api";
import { useStore } from "../store";
import { baseName, plural } from "./files";
import { SideCard } from "./Layout";

const STATE_TEXT: Record<JobView["state"], string> = {
  queued: "En cola",
  running: "Trabajando",
  done: "Terminado",
  failed: "Ha fallado",
  cancelled: "Cancelado",
};

const KIND_TEXT: Record<JobView["kind"], string> = { convert: "Convertir", download: "Descargar", pdf: "PDF", send: "Enviar" };

function act(p: Promise<unknown>, onError: (e: string) => void) {
  p.catch((e) => onError(String(e)));
}

export function ResultItem({ job, showKind = false }: { job: JobView; showKind?: boolean }) {
  const { pushToast, dismissJobs } = useStore();
  const fail = (text: string) => pushToast({ kind: "failed", title: "No se ha podido abrir", text });
  const pct = job.progress === null ? null : Math.round(job.progress * 100);
  const active = job.state === "running" || job.state === "queued";
  const out = job.outputs;
  const sub =
    job.state === "done" && out.length > 0
      ? out.length === 1
        ? baseName(out[0])
        : `${plural(out.length, "archivo", "archivos")}: ${baseName(out[0])}…`
      : job.state === "running"
        ? pct !== null
          ? `${pct} %`
          : "Trabajando…"
        : STATE_TEXT[job.state];

  return (
    <li className="result" data-state={job.state}>
      <span className="result-icon" aria-hidden="true">
        {job.state === "done" ? (
          <Check size={17} />
        ) : job.state === "failed" ? (
          <CircleAlert size={17} />
        ) : job.state === "running" ? (
          <LoaderCircle size={17} className="spin" />
        ) : job.state === "queued" ? (
          <Clock size={17} />
        ) : (
          <X size={17} />
        )}
      </span>
      <div className="result-main">
        <span className="result-title" title={job.title}>
          {showKind && <span className="muted">{KIND_TEXT[job.kind]}: </span>}
          {job.title}
        </span>
        {active ? (
          <>
            <div
              className="bar"
              role="progressbar"
              aria-label={job.title}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct ?? undefined}
              data-indeterminate={pct === null && job.state === "running"}
            >
              <div className="bar-fill" style={{ width: `${pct ?? 0}%` }} />
            </div>
            <span className="result-sub">{sub}</span>
          </>
        ) : job.state === "failed" ? (
          <span className="result-error">{job.error ?? "Error desconocido"}</span>
        ) : (
          <span className="result-sub" title={out[0]}>
            {sub}
          </span>
        )}
      </div>
      <div className="result-actions">
        {active && (
          <button type="button" className="btn small" onClick={() => act(api.jobCancel(job.id), fail)} aria-label={`Cancelar ${job.title}`}>
            Cancelar
          </button>
        )}
        {job.state === "done" && out.length > 0 && job.kind !== "send" && (
          <>
            {out.length === 1 && (
              <button type="button" className="btn small" onClick={() => act(api.jobOpen(job.id, 0), fail)} aria-label={`Abrir ${baseName(out[0])}`}>
                <ExternalLink size={14} />
                Abrir
              </button>
            )}
            <button type="button" className="btn small" onClick={() => act(api.jobReveal(job.id, 0), fail)} aria-label={`Mostrar en la carpeta: ${job.title}`} title="Mostrar en la carpeta">
              <FolderOpen size={14} />
              Mostrar
            </button>
          </>
        )}
        {!active && (
          <button type="button" className="btn small quiet icon" onClick={() => dismissJobs(job.id)} aria-label={`Quitar de la lista: ${job.title}`} title="Quitar de la lista">
            <X size={15} />
          </button>
        )}
      </div>
    </li>
  );
}

/** Resultados de una sección (los más recientes primero). `empty`: texto cuando aún no hay nada (solo en pantallas anchas). */
export function SectionResults({ kind, title = "Resultados", empty }: { kind: JobView["kind"]; title?: string; empty?: string }) {
  const { jobs, dismissJobs } = useStore();
  const mine = jobs.filter((j) => j.kind === kind).reverse();
  if (!mine.length) {
    if (!empty) return null;
    return (
      <SideCard title={title} icon={<Inbox size={16} />} wideOnly>
        <p className="side-empty">{empty}</p>
      </SideCard>
    );
  }
  const finished = mine.filter((j) => j.state !== "running" && j.state !== "queued").length;
  const running = mine.length - finished;
  return (
    <SideCard
      title={title}
      icon={running ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />}
      action={
        finished > 1 ? (
          <button type="button" className="btn small quiet" onClick={() => mine.forEach((j) => j.state !== "running" && j.state !== "queued" && dismissJobs(j.id))}>
            Limpiar terminados
          </button>
        ) : undefined
      }
    >
      <ul className="results">
        {mine.slice(0, 30).map((j) => (
          <ResultItem key={j.id} job={j} />
        ))}
      </ul>
    </SideCard>
  );
}

/** Panel con todo lo que se ha hecho en esta sesión. */
export function ActivityDrawer() {
  const { jobs, activityOpen, setActivityOpen, dismissJobs } = useStore();
  useEffect(() => {
    if (!activityOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setActivityOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activityOpen, setActivityOpen]);
  if (!activityOpen) return null;
  const list = jobs.slice().reverse();
  return (
    <>
      <div className="scrim" onClick={() => setActivityOpen(false)} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="activity-title">
        <div className="drawer-head">
          <h2 id="activity-title">Actividad</h2>
          {list.some((j) => j.state !== "running" && j.state !== "queued") && (
            <button type="button" className="btn small quiet" onClick={() => dismissJobs(null)}>
              <Trash2 size={14} />
              Limpiar terminados
            </button>
          )}
          <button type="button" className="btn quiet icon" onClick={() => setActivityOpen(false)} aria-label="Cerrar" autoFocus>
            <X size={18} />
          </button>
        </div>
        <div className="drawer-body">
          {list.length === 0 ? (
            <div className="empty">
              <Inbox size={40} />
              <p>Aquí verás lo que conviertas, descargues o envíes.</p>
            </div>
          ) : (
            <ul className="results">
              {list.map((j) => (
                <ResultItem key={j.id} job={j} showKind />
              ))}
            </ul>
          )}
        </div>
      </aside>
    </>
  );
}

export function Toasts() {
  const { toasts, dropToast, jobs } = useStore();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => {
        const job = t.jobId ? jobs.find((j) => j.id === t.jobId) : undefined;
        return (
          <div key={t.id} className="toast" data-kind={t.kind} role="status">
            {t.kind === "failed" ? <CircleAlert size={18} /> : <Check size={18} />}
            <span className="toast-title">{t.title}</span>
            <button type="button" className="btn quiet icon small" onClick={() => dropToast(t.id)} aria-label="Cerrar aviso">
              <X size={14} />
            </button>
            {t.text && <span className="toast-text">{t.text}</span>}
            {job && job.state === "done" && job.outputs.length > 0 && job.kind !== "send" && (
              <div className="toast-actions">
                {job.outputs.length === 1 && (
                  <button type="button" className="btn small" onClick={() => api.jobOpen(job.id, 0).catch(() => {})}>
                    Abrir
                  </button>
                )}
                <button type="button" className="btn small" onClick={() => api.jobReveal(job.id, 0).catch(() => {})}>
                  Mostrar en la carpeta
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
