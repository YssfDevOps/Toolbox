//! Nombres de salida: nunca se sobrescribe un archivo existente.
use std::fs::OpenOptions;
use std::io;
use std::path::{Path, PathBuf};

/// Crea `dir/stem-suffix.ext` (o ` (2)`, ` (3)`…) de forma atómica y devuelve su ruta.
/// El archivo queda vacío: el trabajo lo reemplaza al terminar.
pub fn reserve(dir: &Path, stem: &str, suffix: &str, ext: &str) -> io::Result<PathBuf> {
    let base = if suffix.is_empty() { stem.to_string() } else { format!("{stem}-{suffix}") };
    for n in 1..10_000 {
        let name = match n {
            1 => format!("{base}.{ext}"),
            _ => format!("{base} ({n}).{ext}"),
        };
        let path = dir.join(name);
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(_) => return Ok(path),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(io::Error::new(io::ErrorKind::AlreadyExists, "demasiados archivos con el mismo nombre"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reserve_never_overwrites() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("vídeo-convertido.mp3"), b"original").unwrap();
        let p = reserve(dir.path(), "vídeo", "convertido", "mp3").unwrap();
        assert_eq!(p, dir.path().join("vídeo-convertido (2).mp3"));
        assert_eq!(std::fs::read(dir.path().join("vídeo-convertido.mp3")).unwrap(), b"original");
    }

    #[test]
    fn reserve_keeps_odd_names_literal() {
        let dir = tempfile::tempdir().unwrap();
        let p = reserve(dir.path(), "-ñ 100% [0] 🎵", "convertido", "mp3").unwrap();
        assert_eq!(p.file_name().unwrap(), "-ñ 100% [0] 🎵-convertido.mp3");
    }

    #[test]
    fn parallel_reserve_returns_distinct_paths() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_path_buf();
        let handles: Vec<_> = (0..20)
            .map(|_| {
                let root = root.clone();
                std::thread::spawn(move || reserve(&root, "a", "b", "txt").unwrap())
            })
            .collect();
        let mut paths: Vec<_> = handles.into_iter().map(|h| h.join().unwrap()).collect();
        paths.sort();
        paths.dedup();
        assert_eq!(paths.len(), 20);
    }
}
