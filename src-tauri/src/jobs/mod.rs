//! Cola de trabajos: como mucho dos a la vez, con progreso, cancelación y limpieza.
pub mod process;

use serde::Serialize;
use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tokio_util::sync::CancellationToken;

pub type JobId = u64;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum JobState {
    Queued,
    Running,
    Done,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobView {
    pub id: JobId,
    /// Pestaña que lo creó: "convert", "download", "pdf" o "send".
    pub kind: String,
    pub title: String,
    pub state: JobState,
    pub progress: Option<f32>,
    pub outputs: Vec<PathBuf>,
    pub error: Option<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum JobError {
    #[error("Cancelado")]
    Cancelled,
    #[error("{0}")]
    Failed(String),
}

impl From<process::ProcessError> for JobError {
    fn from(e: process::ProcessError) -> Self {
        match e {
            process::ProcessError::Cancelled => JobError::Cancelled,
            other => JobError::Failed(other.to_string()),
        }
    }
}

impl From<std::io::Error> for JobError {
    fn from(e: std::io::Error) -> Self {
        JobError::Failed(e.to_string())
    }
}

impl From<crate::manifest::EngineError> for JobError {
    fn from(e: crate::manifest::EngineError) -> Self {
        JobError::Failed(e.to_string())
    }
}

/// Lo que ve un trabajo mientras se ejecuta.
pub struct JobCtx {
    pub id: JobId,
    cancel: CancellationToken,
    queue: Arc<Inner>,
}

impl JobCtx {
    pub fn cancel_token(&self) -> CancellationToken {
        self.cancel.clone()
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancel.is_cancelled()
    }

    pub fn set_progress(&self, fraction: f32) {
        self.queue.update(self.id, |j| j.view.progress = Some(fraction.clamp(0.0, 1.0)));
    }

    /// Función para informar del progreso desde otro hilo o tarea.
    pub fn progress_fn(&self) -> impl Fn(f32) + Send + Sync + 'static {
        let (queue, id) = (self.queue.clone(), self.id);
        move |fraction: f32| queue.update(id, |j| j.view.progress = Some(fraction.clamp(0.0, 1.0)))
    }

    /// Registra un archivo de salida: si el trabajo falla o se cancela, se borra.
    pub fn track_output(&self, path: PathBuf) {
        self.queue.update(self.id, |j| j.view.outputs.push(path));
    }
}

pub type JobFn = Box<dyn FnOnce(&JobCtx) -> Result<(), JobError> + Send>;
type Notify = Arc<dyn Fn(&JobView) + Send + Sync>;

struct Entry {
    view: JobView,
    cancel: CancellationToken,
    work: Option<JobFn>,
}

struct State {
    jobs: Vec<Entry>,
    queued: VecDeque<JobId>,
    running: usize,
    next_id: JobId,
}

struct Inner {
    state: Mutex<State>,
    notify: Notify,
    max_running: usize,
}

impl Inner {
    fn update(&self, id: JobId, f: impl FnOnce(&mut Entry)) {
        let view = {
            let mut st = self.state.lock().unwrap();
            let Some(e) = st.jobs.iter_mut().find(|e| e.view.id == id) else { return };
            f(e);
            e.view.clone()
        };
        (self.notify)(&view);
    }
}

#[derive(Clone)]
pub struct JobQueue {
    inner: Arc<Inner>,
}

impl JobQueue {
    pub fn new(max_running: usize, notify: impl Fn(&JobView) + Send + Sync + 'static) -> JobQueue {
        JobQueue {
            inner: Arc::new(Inner {
                state: Mutex::new(State { jobs: vec![], queued: VecDeque::new(), running: 0, next_id: 1 }),
                notify: Arc::new(notify),
                max_running,
            }),
        }
    }

    pub fn submit(&self, kind: &str, title: String, work: JobFn) -> JobId {
        let view = {
            let mut st = self.inner.state.lock().unwrap();
            let id = st.next_id;
            st.next_id += 1;
            let view = JobView { id, kind: kind.into(), title, state: JobState::Queued, progress: None, outputs: vec![], error: None };
            st.jobs.push(Entry { view: view.clone(), cancel: CancellationToken::new(), work: Some(work) });
            st.queued.push_back(id);
            view
        };
        (self.inner.notify)(&view);
        self.start_next();
        view.id
    }

    pub fn cancel(&self, id: JobId) {
        let was_queued = {
            let mut st = self.inner.state.lock().unwrap();
            let queued = st.queued.iter().position(|&q| q == id).map(|i| st.queued.remove(i)).is_some();
            if let Some(e) = st.jobs.iter_mut().find(|e| e.view.id == id) {
                e.cancel.cancel();
            }
            queued
        };
        if was_queued {
            self.inner.update(id, |e| {
                e.view.state = JobState::Cancelled;
                e.work = None;
            });
        }
    }

    pub fn cancel_all(&self) {
        let ids: Vec<_> = self.list().iter().map(|j| j.id).collect();
        for id in ids {
            self.cancel(id);
        }
    }

    /// Quita de la lista los trabajos terminados (no borra sus archivos). `None`: todos los terminados.
    pub fn dismiss(&self, id: Option<JobId>) {
        let mut st = self.inner.state.lock().unwrap();
        st.jobs.retain(|e| {
            let finished = matches!(e.view.state, JobState::Done | JobState::Failed | JobState::Cancelled);
            !(finished && id.is_none_or(|i| i == e.view.id))
        });
    }

    pub fn list(&self) -> Vec<JobView> {
        self.inner.state.lock().unwrap().jobs.iter().map(|e| e.view.clone()).collect()
    }

    pub fn get(&self, id: JobId) -> Option<JobView> {
        self.list().into_iter().find(|j| j.id == id)
    }

    fn start_next(&self) {
        loop {
            let next = {
                let mut st = self.inner.state.lock().unwrap();
                if st.running >= self.inner.max_running {
                    return;
                }
                let Some(id) = st.queued.pop_front() else { return };
                st.running += 1;
                let e = st.jobs.iter_mut().find(|e| e.view.id == id).unwrap();
                e.view.state = JobState::Running;
                (id, e.work.take().unwrap(), e.cancel.clone(), e.view.clone())
            };
            let (id, work, cancel, view) = next;
            (self.inner.notify)(&view);
            let queue = self.clone();
            std::thread::spawn(move || {
                let ctx = JobCtx { id, cancel, queue: queue.inner.clone() };
                let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| work(&ctx)))
                    .unwrap_or_else(|_| Err(JobError::Failed("Error interno al procesar el trabajo".into())));
                let result = match result {
                    Ok(()) if ctx.is_cancelled() => Err(JobError::Cancelled),
                    other => other,
                };
                queue.inner.update(id, |e| {
                    match &result {
                        Ok(()) => {
                            e.view.state = JobState::Done;
                            e.view.progress = Some(1.0);
                        }
                        Err(err) => {
                            for p in e.view.outputs.drain(..) {
                                let _ = std::fs::remove_file(p);
                            }
                            e.view.state = match err {
                                JobError::Cancelled => JobState::Cancelled,
                                JobError::Failed(_) => JobState::Failed,
                            };
                            if let JobError::Failed(msg) = err {
                                e.view.error = Some(msg.clone());
                            }
                        }
                    }
                });
                queue.inner.state.lock().unwrap().running -= 1;
                queue.start_next();
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    fn wait_for(q: &JobQueue, id: JobId, state: JobState) -> JobView {
        let start = Instant::now();
        loop {
            let v = q.get(id).unwrap();
            if v.state == state {
                return v;
            }
            assert!(start.elapsed() < Duration::from_secs(10), "estado {:?}", v.state);
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    #[test]
    fn job_runs_and_reports_done() {
        let q = JobQueue::new(2, |_| {});
        let id = q.submit("t", "a".into(), Box::new(|ctx| {
            ctx.set_progress(0.5);
            Ok(())
        }));
        let v = wait_for(&q, id, JobState::Done);
        assert_eq!(v.progress, Some(1.0));
    }

    #[test]
    fn dismiss_only_removes_finished_jobs() {
        let q = JobQueue::new(1, |_| {});
        let done = q.submit("t", "a".into(), Box::new(|_| Ok(())));
        wait_for(&q, done, JobState::Done);
        let (tx, rx) = std::sync::mpsc::channel::<()>();
        let rx = Mutex::new(rx);
        let busy = q.submit("t", "b".into(), Box::new(move |_| {
            let _ = rx.lock().unwrap().recv_timeout(Duration::from_secs(5));
            Ok(())
        }));
        wait_for(&q, busy, JobState::Running);
        q.dismiss(None);
        assert!(q.get(done).is_none());
        assert!(q.get(busy).is_some());
        tx.send(()).unwrap();
        wait_for(&q, busy, JobState::Done);
        q.dismiss(Some(busy));
        assert!(q.list().is_empty());
    }

    #[test]
    fn at_most_two_run_at_once() {
        let q = JobQueue::new(2, |_| {});
        let peak = Arc::new(Mutex::new((0usize, 0usize)));
        let ids: Vec<_> = (0..5)
            .map(|_| {
                let peak = peak.clone();
                q.submit("t", "x".into(), Box::new(move |_| {
                    {
                        let mut p = peak.lock().unwrap();
                        p.0 += 1;
                        p.1 = p.1.max(p.0);
                    }
                    std::thread::sleep(Duration::from_millis(60));
                    peak.lock().unwrap().0 -= 1;
                    Ok(())
                }))
            })
            .collect();
        for id in ids {
            wait_for(&q, id, JobState::Done);
        }
        assert_eq!(peak.lock().unwrap().1, 2);
    }

    #[test]
    fn failed_job_removes_partial_output() {
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("salida.mp3");
        let o2 = out.clone();
        let q = JobQueue::new(2, |_| {});
        let id = q.submit("t", "x".into(), Box::new(move |ctx| {
            std::fs::write(&o2, b"a medias").unwrap();
            ctx.track_output(o2);
            Err(JobError::Failed("ffmpeg falló".into()))
        }));
        let v = wait_for(&q, id, JobState::Failed);
        assert_eq!(v.error.as_deref(), Some("ffmpeg falló"));
        assert!(!out.exists());
    }

    #[test]
    fn cancel_running_job_stops_it_and_cleans_up() {
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("salida.mp3");
        let o2 = out.clone();
        let q = JobQueue::new(2, |_| {});
        let id = q.submit("t", "x".into(), Box::new(move |ctx| {
            std::fs::write(&o2, b"").unwrap();
            ctx.track_output(o2);
            while !ctx.is_cancelled() {
                std::thread::sleep(Duration::from_millis(5));
            }
            Err(JobError::Cancelled)
        }));
        wait_for(&q, id, JobState::Running);
        q.cancel(id);
        wait_for(&q, id, JobState::Cancelled);
        assert!(!out.exists());
    }

    #[test]
    fn cancel_queued_job_never_runs_it() {
        let q = JobQueue::new(1, |_| {});
        let blocker = q.submit("t", "b".into(), Box::new(|ctx| {
            while !ctx.is_cancelled() {
                std::thread::sleep(Duration::from_millis(5));
            }
            Err(JobError::Cancelled)
        }));
        let ran = Arc::new(Mutex::new(false));
        let r2 = ran.clone();
        let id = q.submit("t", "q".into(), Box::new(move |_| {
            *r2.lock().unwrap() = true;
            Ok(())
        }));
        q.cancel(id);
        q.cancel(blocker);
        wait_for(&q, id, JobState::Cancelled);
        wait_for(&q, blocker, JobState::Cancelled);
        std::thread::sleep(Duration::from_millis(50));
        assert!(!*ran.lock().unwrap());
    }

    #[test]
    fn panicking_job_is_failed_and_queue_keeps_going() {
        let q = JobQueue::new(1, |_| {});
        let bad = q.submit("t", "p".into(), Box::new(|_| panic!("boom")));
        let good = q.submit("t", "g".into(), Box::new(|_| Ok(())));
        wait_for(&q, bad, JobState::Failed);
        wait_for(&q, good, JobState::Done);
    }

    #[test]
    fn every_change_is_notified() {
        let seen = Arc::new(Mutex::new(vec![]));
        let s2 = seen.clone();
        let q = JobQueue::new(2, move |v| s2.lock().unwrap().push(v.state));
        let id = q.submit("t", "a".into(), Box::new(|_| Ok(())));
        wait_for(&q, id, JobState::Done);
        let seen = seen.lock().unwrap();
        assert_eq!(seen.first(), Some(&JobState::Queued));
        assert_eq!(seen.last(), Some(&JobState::Done));
    }
}
