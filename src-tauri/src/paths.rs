use std::path::{Path, PathBuf};

/// Nombre de la carpeta de datos: el identificador de la app, como la que crea Tauri para WebView2.
pub const DATA_DIR: &str = "io.github.yssfdevops.toolbox";
/// Carpeta de las versiones anteriores (Local Toolbox). Se traslada sola al arrancar.
pub const LEGACY_DIR: &str = "LocalToolbox";

/// Carpetas privadas de la app, dentro de `%LOCALAPPDATA%\io.github.yssfdevops.toolbox`.
#[derive(Debug, Clone)]
pub struct AppPaths {
    pub root: PathBuf,
    pub engines: PathBuf,
    pub temp: PathBuf,
    pub logs: PathBuf,
}

impl AppPaths {
    pub fn new(local_app_data: &Path) -> AppPaths {
        AppPaths::at(local_app_data.join(DATA_DIR))
    }

    pub fn at(root: PathBuf) -> AppPaths {
        AppPaths {
            engines: root.join("engines"),
            temp: root.join("temp"),
            logs: root.join("logs"),
            root,
        }
    }

    /// Usa `%LOCALAPPDATA%` (o `TOOLBOX_DATA` si está definida); si no existe, la carpeta temporal del sistema.
    pub fn from_env() -> AppPaths {
        if let Some(dir) = std::env::var_os("TOOLBOX_DATA") {
            return AppPaths::at(PathBuf::from(dir));
        }
        let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
        let paths = AppPaths::new(&base);
        migrate_legacy(&base.join(LEGACY_DIR), &paths.root);
        paths
    }

    pub fn settings_file(&self) -> PathBuf {
        self.root.join("settings.json")
    }
}

/// Mueve los datos de Local Toolbox (motores, ajustes, identidad de Enviar) a la carpeta nueva.
/// Solo si la nueva no tiene motores todavía; si el traslado falla, se queda todo donde estaba.
pub fn migrate_legacy(old: &Path, new: &Path) {
    if !old.join("engines").is_dir() || new.join("engines").exists() {
        return;
    }
    let _ = std::fs::create_dir_all(new);
    if let Ok(entries) = std::fs::read_dir(old) {
        for e in entries.flatten() {
            let target = new.join(e.file_name());
            if !target.exists() {
                let _ = std::fs::rename(e.path(), &target);
            }
        }
    }
    let _ = std::fs::remove_dir(old);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn everything_lives_under_one_private_root() {
        let p = AppPaths::new(Path::new(r"C:\Users\x\AppData\Local"));
        assert_eq!(p.root, Path::new(r"C:\Users\x\AppData\Local").join(DATA_DIR));
        assert_eq!(p.engines, p.root.join("engines"));
        assert_eq!(p.temp, p.root.join("temp"));
        assert_eq!(p.logs, p.root.join("logs"));
    }

    #[test]
    fn legacy_data_moves_once() {
        let d = tempfile::tempdir().unwrap();
        let old = d.path().join(LEGACY_DIR);
        let new = d.path().join(DATA_DIR);
        std::fs::create_dir_all(old.join("engines").join("ffmpeg")).unwrap();
        std::fs::write(old.join("settings.json"), "{}").unwrap();
        migrate_legacy(&old, &new);
        assert!(new.join("engines").join("ffmpeg").is_dir());
        assert!(new.join("settings.json").is_file());
        assert!(!old.exists());
        // Una segunda vez no hace nada.
        migrate_legacy(&old, &new);
        assert!(new.join("engines").is_dir());
    }

    #[test]
    fn legacy_data_never_overwrites_new_engines() {
        let d = tempfile::tempdir().unwrap();
        let old = d.path().join(LEGACY_DIR);
        let new = d.path().join(DATA_DIR);
        std::fs::create_dir_all(old.join("engines")).unwrap();
        std::fs::create_dir_all(new.join("engines")).unwrap();
        migrate_legacy(&old, &new);
        assert!(old.join("engines").is_dir());
    }
}
