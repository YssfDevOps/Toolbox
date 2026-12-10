use std::path::{Path, PathBuf};

/// Carpetas privadas de la app, dentro de `%LOCALAPPDATA%\LocalToolbox`.
#[derive(Debug, Clone)]
pub struct AppPaths {
    pub root: PathBuf,
    pub engines: PathBuf,
    pub temp: PathBuf,
    pub logs: PathBuf,
}

impl AppPaths {
    pub fn new(_local_app_data: &Path) -> AppPaths {
        todo!()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn everything_lives_under_one_private_root() {
        let p = AppPaths::new(Path::new(r"C:\Users\x\AppData\Local"));
        assert_eq!(p.root, Path::new(r"C:\Users\x\AppData\Local\LocalToolbox"));
        assert_eq!(p.engines, p.root.join("engines"));
        assert_eq!(p.temp, p.root.join("temp"));
        assert_eq!(p.logs, p.root.join("logs"));
    }
}
