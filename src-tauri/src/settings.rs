use serde::{Deserialize, Serialize};
use std::io;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    /// `None`: el resultado se guarda junto al original.
    pub output_dir: Option<PathBuf>,
    pub ytdlp_auto_update: bool,
    pub device_alias: String,
    /// Carpeta donde se guarda lo recibido. `None`: Descargas.
    pub receive_dir: Option<PathBuf>,
    /// Recibir aunque la pestaña Enviar esté cerrada.
    pub always_receive: bool,
    /// "system", "light" o "dark".
    pub theme: String,
    /// Ya se ha mostrado la bienvenida (la primera vez se ofrece instalar los componentes).
    pub welcomed: bool,
    /// Avisar cuando haya una versión nueva de Toolbox (se consulta GitHub al abrir la app).
    pub app_update_check: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            output_dir: None,
            ytdlp_auto_update: true,
            device_alias: default_alias(),
            receive_dir: None,
            always_receive: false,
            theme: "system".into(),
            welcomed: false,
            app_update_check: true,
        }
    }
}

impl Settings {
    /// Un archivo que falta o está dañado se trata como ajustes por defecto.
    pub fn load(file: &Path) -> Settings {
        std::fs::read(file)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    /// Escribe en un archivo aparte y lo renombra, para no dejar nunca uno a medias.
    pub fn save(&self, file: &Path) -> io::Result<()> {
        if let Some(dir) = file.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let tmp = file.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_vec_pretty(self)?)?;
        std::fs::rename(&tmp, file)
    }
}

fn default_alias() -> String {
    std::env::var("COMPUTERNAME")
        .ok()
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| "PC con Windows".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_default_enables_ytdlp_update() {
        let dir = tempfile::tempdir().unwrap();
        let s = Settings::load(&dir.path().join("settings.json"));
        assert!(s.ytdlp_auto_update);
        assert_eq!(s.output_dir, None);
        assert!(!s.device_alias.is_empty());
    }

    #[test]
    fn settings_roundtrip() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("nueva").join("settings.json");
        let s = Settings {
            output_dir: Some(PathBuf::from(r"D:\Señal")),
            ytdlp_auto_update: false,
            device_alias: "Mi PC".into(),
            receive_dir: Some(PathBuf::from(r"E:\Recibidos")),
            always_receive: true,
            theme: "dark".into(),
            welcomed: true,
            app_update_check: false,
        };
        s.save(&file).unwrap();
        assert_eq!(Settings::load(&file), s);
    }

    #[test]
    fn corrupt_settings_fall_back_to_default() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("settings.json");
        std::fs::write(&file, "{ roto").unwrap();
        assert_eq!(Settings::load(&file), Settings::default());
    }

    #[test]
    fn missing_fields_take_their_default() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("settings.json");
        std::fs::write(&file, r#"{"ytdlpAutoUpdate":false}"#).unwrap();
        let s = Settings::load(&file);
        assert!(!s.ytdlp_auto_update);
        assert_eq!(s.device_alias, Settings::default().device_alias);
    }
}
