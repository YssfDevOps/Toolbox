#![allow(dead_code)]
use local_toolbox_lib::jobs::{JobId, JobQueue, JobState, JobView};
use local_toolbox_lib::paths::AppPaths;
use local_toolbox_lib::services::Services;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

pub fn services() -> Services {
    Services::new(AppPaths::from_env(), JobQueue::new(2, |_| {}))
}

pub fn wait(svc: &Services, id: JobId) -> JobView {
    let start = Instant::now();
    loop {
        let v = svc.queue.get(id).unwrap();
        if !matches!(v.state, JobState::Queued | JobState::Running) {
            return v;
        }
        assert!(start.elapsed() < Duration::from_secs(240), "el trabajo no termina");
        std::thread::sleep(Duration::from_millis(50));
    }
}

pub fn tool(svc: &Services, name: &str) -> PathBuf {
    svc.engines.resolve(name).expect("motor instalado: npm run engines")
}

pub fn run(exe: &Path, args: &[&str], cwd: &Path) {
    let out = Command::new(exe).args(args).current_dir(cwd).output().unwrap();
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
}

pub fn sha(p: &Path) -> String {
    local_toolbox_lib::manifest::sha256_file(p).unwrap()
}
pub mod pdf;
