import { api, type JobView } from "../api";
import { useJobs } from "../useJobs";

const STATE_TEXT: Record<JobView["state"], string> = {
  queued: "En espera",
  running: "Trabajando",
  done: "Terminado",
  failed: "Error",
  cancelled: "Cancelado",
};

/** Barra de progreso con marcas de cinta métrica: una cada 10 %. */
function Tape({ job }: { job: JobView }) {
  const pct = job.progress === null ? null : Math.round(job.progress * 100);
  return (
    <div
      className="tape"
      role="progressbar"
      aria-label={job.title}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct ?? undefined}
      data-indeterminate={pct === null && job.state === "running"}
    >
      <div className="tape-fill" style={{ width: `${pct ?? 0}%` }} />
    </div>
  );
}

export default function JobList({ kind }: { kind: JobView["kind"] }) {
  const jobs = useJobs().filter((j) => j.kind === kind);
  if (jobs.length === 0) return null;
  return (
    <section className="jobs" aria-label="Trabajos">
      <h2>Trabajos</h2>
      <ul>
        {jobs
          .slice()
          .reverse()
          .map((job) => (
            <li key={job.id} className="job" data-state={job.state}>
              <div className="job-head">
                <span className="job-title">{job.title}</span>
                <span className="job-state">{STATE_TEXT[job.state]}</span>
              </div>
              {(job.state === "running" || job.state === "queued") && <Tape job={job} />}
              {job.error && <p className="job-error">{job.error}</p>}
              <div className="job-actions">
                {(job.state === "running" || job.state === "queued") && (
                  <button type="button" onClick={() => api.jobCancel(job.id)} aria-label={`Cancelar ${job.title}`}>
                    Cancelar
                  </button>
                )}
                {job.state === "done" && job.outputs.length > 0 && (
                  <button type="button" onClick={() => api.openFolder(job.id)} aria-label={`Abrir carpeta de ${job.title}`}>
                    Abrir carpeta
                  </button>
                )}
              </div>
            </li>
          ))}
      </ul>
    </section>
  );
}
