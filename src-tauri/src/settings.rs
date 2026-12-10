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
}

impl Default for Settings {
    fn default() -> Self {
        todo!()
    }
}

impl Settings {
    pub fn load(_file: &Path) -> Settings {
        todo!()
    }

    pub fn save(&self, _file: &Path) -> io::Result<()> {
        todo!()
    }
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
