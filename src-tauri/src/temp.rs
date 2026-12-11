//! Carpeta temporal privada por trabajo, borrada siempre al terminar.
use crate::paths::AppPaths;
use std::io;
use std::path::{Path, PathBuf};

pub struct JobDir {
    path: PathBuf,
}

impl JobDir {
    pub fn new(paths: &AppPaths) -> io::Result<JobDir> {
        let path = paths.temp.join(uuid::Uuid::new_v4().simple().to_string());
        std::fs::create_dir_all(&path)?;
        Ok(JobDir { path })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for JobDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

/// Borra todo lo que quede en la carpeta temporal (al arrancar y al cerrar).
pub fn purge(paths: &AppPaths) {
    if let Ok(entries) = std::fs::read_dir(&paths.temp) {
        for entry in entries.flatten() {
            let p = entry.path();
            let _ = if p.is_dir() { std::fs::remove_dir_all(&p) } else { std::fs::remove_file(&p) };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn job_dir_is_inside_private_temp() {
        let base = tempfile::tempdir().unwrap();
        let paths = AppPaths::new(base.path());
        let d = JobDir::new(&paths).unwrap();
        assert!(d.path().starts_with(&paths.temp));
        assert!(d.path().is_dir());
    }

    #[test]
    fn job_dir_removed_after_panic() {
        let base = tempfile::tempdir().unwrap();
        let paths = AppPaths::new(base.path());
        let p2 = paths.clone();
        let seen = std::thread::spawn(move || {
            let d = JobDir::new(&p2).unwrap();
            std::fs::write(d.path().join("x"), b"1").unwrap();
            let path = d.path().to_path_buf();
            std::panic::set_hook(Box::new(|_| {}));
            let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {
                let _keep = d;
                panic!("fallo");
            }));
            let _ = std::panic::take_hook();
            path
        })
        .join()
        .unwrap();
        assert!(!seen.exists());
    }

    #[test]
    fn purge_clears_leftovers() {
        let base = tempfile::tempdir().unwrap();
        let paths = AppPaths::new(base.path());
        std::fs::create_dir_all(paths.temp.join("viejo")).unwrap();
        std::fs::write(paths.temp.join("viejo/a.bin"), b"1").unwrap();
        purge(&paths);
        assert_eq!(std::fs::read_dir(&paths.temp).unwrap().count(), 0);
    }
}
