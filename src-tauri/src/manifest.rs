//! Motores fijados: rutas y SHA-256 sacados de `engines/manifest.json`.
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const BUNDLED: &str = include_str!("../../engines/manifest.json");

#[derive(Debug, thiserror::Error, PartialEq)]
pub enum EngineError {
    #[error("Falta el componente {0}. Instálalo desde Ajustes → Componentes.")]
    Missing(String),
    #[error("El componente {0} no coincide con su huella SHA-256 y no se ejecutará.")]
    HashMismatch(String),
    #[error("Componente desconocido: {0}")]
    Unknown(String),
}

#[derive(Debug, Deserialize)]
struct Manifest {
    engines: Vec<EngineEntry>,
}

#[derive(Debug, Deserialize)]
pub struct EngineEntry {
    pub id: String,
    pub version: String,
    pub license: String,
    pub network: bool,
    pub exes: HashMap<String, ExeEntry>,
    /// Descarga oficial y su SHA-256.
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub sha256: Option<String>,
    /// zip, 7z, msi, nsis o none.
    #[serde(default)]
    pub archive: String,
    #[serde(default)]
    pub strip: u32,
    /// Archivos sueltos que se añaden tras extraer (p. ej. idiomas de Tesseract).
    #[serde(default)]
    pub files: Vec<FileEntry>,
    /// Tamaño aproximado de la descarga, en bytes (para mostrarlo antes de instalar).
    #[serde(default)]
    pub size: u64,
}

#[derive(Debug, Deserialize)]
pub struct FileEntry {
    pub path: String,
    pub url: String,
    pub sha256: Option<String>,
}

impl EngineEntry {
    /// Nombres de las herramientas que aporta este motor.
    pub fn tools(&self) -> impl Iterator<Item = &str> {
        self.exes.keys().map(String::as_str)
    }
}

#[derive(Debug, Deserialize)]
pub struct ExeEntry {
    pub path: String,
    pub sha256: Option<String>,
}

pub struct Engines {
    root: PathBuf,
    entries: Vec<EngineEntry>,
    verified: Mutex<HashSet<String>>,
}

impl Engines {
    pub fn bundled(root: PathBuf) -> Engines {
        Engines::from_manifest(BUNDLED, root).expect("el manifiesto incluido es válido")
    }

    pub fn from_manifest(json: &str, root: PathBuf) -> Result<Engines, serde_json::Error> {
        let manifest: Manifest = serde_json::from_str(json)?;
        Ok(Engines { root, entries: manifest.engines, verified: Mutex::new(HashSet::new()) })
    }

    /// Ruta del ejecutable `tool`, tras comprobar su hash (una vez por sesión).
    pub fn resolve(&self, tool: &str) -> Result<PathBuf, EngineError> {
        let (entry, exe) = self
            .entries
            .iter()
            .find_map(|e| e.exes.get(tool).map(|x| (e, x)))
            .ok_or_else(|| EngineError::Unknown(tool.into()))?;
        let path = self.root.join(&entry.id).join(&exe.path);
        if self.verified.lock().unwrap().contains(tool) {
            return Ok(path);
        }
        let actual = sha256_file(&path).map_err(|_| EngineError::Missing(tool.into()))?;
        if exe.sha256.as_deref() != Some(actual.as_str()) {
            return Err(EngineError::HashMismatch(tool.into()));
        }
        self.verified.lock().unwrap().insert(tool.into());
        Ok(path)
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Olvida las comprobaciones hechas: tras instalar o reinstalar un motor.
    pub fn forget_verified(&self) {
        self.verified.lock().unwrap().clear();
    }

    pub fn engine_dir(&self, id: &str) -> PathBuf {
        self.root.join(id)
    }

    pub fn entries(&self) -> &[EngineEntry] {
        &self.entries
    }
}

pub fn sha256_file(path: &Path) -> std::io::Result<String> {
    let mut file = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    std::io::copy(&mut file, &mut hasher)?;
    Ok(hex::encode(hasher.finalize()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup(content: &[u8]) -> (tempfile::TempDir, Engines) {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("demo/bin")).unwrap();
        std::fs::write(dir.path().join("demo/bin/demo.exe"), content).unwrap();
        let hash = hex::encode(Sha256::digest(b"programa"));
        let json = format!(
            r#"{{"engines":[{{"id":"demo","version":"1","license":"MIT","network":false,
            "exes":{{"demo":{{"path":"bin/demo.exe","sha256":"{hash}"}}}}}}]}}"#
        );
        let engines = Engines::from_manifest(&json, dir.path().to_path_buf()).unwrap();
        (dir, engines)
    }

    #[test]
    fn resolve_returns_verified_path() {
        let (dir, engines) = setup(b"programa");
        assert_eq!(engines.resolve("demo").unwrap(), dir.path().join("demo/bin/demo.exe"));
    }

    #[test]
    fn altered_exe_is_hash_mismatch() {
        let (_dir, engines) = setup(b"alterado");
        assert_eq!(engines.resolve("demo"), Err(EngineError::HashMismatch("demo".into())));
    }

    #[test]
    fn missing_exe_is_missing() {
        let (dir, engines) = setup(b"programa");
        std::fs::remove_file(dir.path().join("demo/bin/demo.exe")).unwrap();
        assert_eq!(engines.resolve("demo"), Err(EngineError::Missing("demo".into())));
    }

    #[test]
    fn unknown_tool_is_unknown() {
        let (_dir, engines) = setup(b"programa");
        assert_eq!(engines.resolve("otro"), Err(EngineError::Unknown("otro".into())));
    }

    #[test]
    fn unpinned_exe_never_runs() {
        let dir = tempfile::tempdir().unwrap();
        let json = r#"{"engines":[{"id":"d","version":"1","license":"MIT","network":false,
            "exes":{"d":{"path":"d.exe"}}}]}"#;
        std::fs::create_dir_all(dir.path().join("d")).unwrap();
        std::fs::write(dir.path().join("d/d.exe"), b"x").unwrap();
        let engines = Engines::from_manifest(json, dir.path().to_path_buf()).unwrap();
        assert_eq!(engines.resolve("d"), Err(EngineError::HashMismatch("d".into())));
    }

    #[test]
    fn bundled_manifest_pins_every_exe() {
        let engines = Engines::bundled(PathBuf::from("x"));
        for e in engines.entries() {
            for (name, exe) in &e.exes {
                assert!(exe.sha256.as_deref().is_some_and(|h| h.len() == 64), "{name} sin fijar");
            }
        }
    }
}
