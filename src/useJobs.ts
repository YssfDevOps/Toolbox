import { useEffect, useState } from "react";
import { api, type JobView } from "./api";

/** Lista de trabajos al día: la carga una vez y aplica cada evento `job-changed`. */
export function useJobs(): JobView[] {
  const [jobs, setJobs] = useState<JobView[]>([]);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let alive = true;
    const upsert = (j: JobView) =>
      setJobs((list) => {
        const i = list.findIndex((x) => x.id === j.id);
        if (i < 0) return [...list, j];
        const copy = list.slice();
        copy[i] = j;
        return copy;
      });
    api.onJobChanged(upsert).then((u) => (alive ? (stop = u) : u())).catch(() => {});
    api.jobList().then((list) => alive && list.forEach(upsert)).catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, []);
  return jobs;
}
