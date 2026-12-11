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
    pub fn new(local_app_data: &Path) -> AppPaths {
        let root = local_app_data.join("LocalToolbox");
        AppPaths {
            engines: root.join("engines"),
            temp: root.join("temp"),
            logs: root.join("logs"),
            root,
        }
    }

    /// Usa `%LOCALAPPDATA%`; si no existe, la carpeta temporal del sistema.
    pub fn from_env() -> AppPaths {
        let base = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir);
        AppPaths::new(&base)
    }

    pub fn settings_file(&self) -> PathBuf {
        self.root.join("settings.json")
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
