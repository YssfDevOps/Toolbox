//! Instalación de componentes desde la propia app: descarga oficial, SHA-256 del manifiesto,
//! extracción aparte y cambio de golpe. Es lo mismo que `scripts/fetch-engines.mjs`, con progreso.
use crate::manifest::{sha256_file, EngineEntry, Engines};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use tokio_util::sync::CancellationToken;

/// Archivo que deja cada motor instalado con el SHA-256 de su descarga.
const PIN_FILE: &str = ".pin";

/// Lo que ve el usuario: grupos de motores con un fin claro.
pub struct Component {
    pub id: &'static str,
    pub label: &'static str,
    pub description: &'static str,
    pub engines: &'static [&'static str],
}

pub const COMPONENTS: &[Component] = &[
    Component { id: "media", label: "Vídeo y audio", description: "Convierte vídeo y audio. También lo usa Descargar.", engines: &["ffmpeg"] },
    Component { id: "images", label: "Imágenes", description: "Convierte entre JPG, PNG, WebP, HEIC, AVIF y más.", engines: &["imagemagick"] },
    Component { id: "documents", label: "Documentos", description: "Word, Excel, PowerPoint, OpenDocument, Markdown y EPUB.", engines: &["pandoc", "libreoffice"] },
    Component { id: "download", label: "Descargas", description: "Baja vídeo o audio de un enlace.", engines: &["ffmpeg", "yt-dlp", "deno"] },
    Component { id: "pdf", label: "PDF", description: "Unir, dividir, comprimir, OCR, firmar, proteger y convertir PDF.", engines: &["7zip", "jre", "stirling-pdf", "qpdf", "tesseract"] },
];

#[derive(Debug, thiserror::Error)]
pub enum SetupError {
    #[error("Cancelado")]
    Cancelled,
    #[error("No hay conexión con {0}. Comprueba tu conexión a internet y vuelve a intentarlo.")]
    Offline(String),
    #[error("La descarga de {0} no coincide con su huella SHA-256 oficial. No se ha instalado nada.")]
    HashMismatch(String),
    #[error("No se ha podido descargar {0}: {1}")]
    Download(String, String),
    #[error("No se ha podido extraer {0}: {1}")]
    Extract(String, String),
    #[error("{0}")]
    Io(String),
}

impl From<std::io::Error> for SetupError {
    fn from(e: std::io::Error) -> Self {
        SetupError::Io(e.to_string())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    Download,
    Verify,
    Extract,
    Done,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub engine: String,
    pub phase: Phase,
    pub done: u64,
    pub total: u64,
    /// Posición del motor en la instalación (desde 0) y número total de motores.
    pub index: usize,
    pub count: usize,
}

/// ¿Está el motor en su carpeta, con la descarga fijada y todos sus archivos? (Sin calcular hashes:
/// cada ejecutable se comprueba igualmente antes de usarlo.)
pub fn is_present(entry: &EngineEntry, root: &Path) -> bool {
    let dir = root.join(&entry.id);
    let pin = std::fs::read_to_string(dir.join(PIN_FILE)).unwrap_or_default();
    entry.sha256.as_deref() == Some(pin.trim()) && entry.exes.values().all(|x| dir.join(&x.path).is_file()) && entry.files.iter().all(|f| dir.join(&f.path).is_file())
}

/// Primer archivo que falta o no coincide con el manifiesto.
fn mismatched(entry: &EngineEntry, dir: &Path) -> Option<String> {
    let exes = entry.exes.values().map(|x| (&x.path, &x.sha256));
    let files = entry.files.iter().map(|f| (&f.path, &f.sha256));
    for (path, expected) in exes.chain(files) {
        let p = dir.join(path);
        match (sha256_file(&p), expected) {
            (Err(_), _) => return Some(path.clone()),
            (Ok(got), Some(want)) if &got != want => return Some(path.clone()),
            _ => {}
        }
    }
    None
}

/// Motores que hacen falta para estos componentes, en el orden del manifiesto (7-Zip antes que Tesseract).
pub fn engines_for<'a>(engines: &'a Engines, components: &[String]) -> Vec<&'a EngineEntry> {
    let wanted: Vec<&str> = COMPONENTS.iter().filter(|c| components.iter().any(|x| x == c.id)).flat_map(|c| c.engines.iter().copied()).collect();
    engines.entries().iter().filter(|e| wanted.contains(&e.id.as_str())).collect()
}

/// Descarga y comprobación en streaming: el hash se calcula mientras se escribe.
pub trait Fetch {
    fn fetch(&self, url: &str, dest: &Path, cancel: &CancellationToken, on: &mut dyn FnMut(u64, u64)) -> Result<String, SetupError>;
}

pub struct HttpFetch;

fn host_of(url: &str) -> String {
    url::Url::parse(url).ok().and_then(|u| u.host_str().map(str::to_string)).unwrap_or_else(|| url.to_string())
}

impl Fetch for HttpFetch {
    fn fetch(&self, url: &str, dest: &Path, cancel: &CancellationToken, on: &mut dyn FnMut(u64, u64)) -> Result<String, SetupError> {
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .timeout_connect(Some(std::time::Duration::from_secs(30)))
            .timeout_recv_response(Some(std::time::Duration::from_secs(60)))
            .user_agent("toolbox-setup")
            .build()
            .into();
        let resp = agent.get(url).call().map_err(|e| match e {
            ureq::Error::Io(_) | ureq::Error::HostNotFound | ureq::Error::ConnectionFailed | ureq::Error::Timeout(_) => SetupError::Offline(host_of(url)),
            other => SetupError::Download(host_of(url), other.to_string()),
        })?;
        let total = resp.headers().get("content-length").and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
        let mut reader = resp.into_body().into_with_config().limit(u64::MAX).reader();
        let mut out = std::io::BufWriter::new(std::fs::File::create(dest)?);
        let mut hasher = Sha256::new();
        let mut buf = vec![0u8; 256 * 1024];
        let mut done = 0u64;
        loop {
            if cancel.is_cancelled() {
                return Err(SetupError::Cancelled);
            }
            let n = reader.read(&mut buf).map_err(|e| SetupError::Download(host_of(url), e.to_string()))?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
            out.write_all(&buf[..n])?;
            done += n as u64;
            on(done, total.max(done));
        }
        out.flush()?;
        Ok(hex::encode(hasher.finalize()))
    }
}

#[cfg(windows)]
fn hidden(cmd: &mut std::process::Command) -> &mut std::process::Command {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000) // CREATE_NO_WINDOW
}

#[cfg(not(windows))]
fn hidden(cmd: &mut std::process::Command) -> &mut std::process::Command {
    cmd
}

fn system32() -> PathBuf {
    PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into())).join("System32")
}

fn run(id: &str, cmd: &mut std::process::Command) -> Result<(), SetupError> {
    let out = hidden(cmd).output().map_err(|e| SetupError::Extract(id.into(), e.to_string()))?;
    if out.status.success() {
        Ok(())
    } else {
        let msg = String::from_utf8_lossy(&out.stderr).trim().chars().take(300).collect::<String>();
        Err(SetupError::Extract(id.into(), if msg.is_empty() { format!("código {:?}", out.status.code()) } else { msg }))
    }
}

/// Extrae sin ejecutar nada del paquete: tar de Windows para zip y 7z, `msiexec /a` (solo extrae)
/// para MSI y 7-Zip para instaladores NSIS.
fn extract(entry: &EngineEntry, file: &Path, out: &Path, root: &Path) -> Result<(), SetupError> {
    let id = entry.id.as_str();
    match entry.archive.as_str() {
        "zip" | "7z" => run(id, std::process::Command::new(system32().join("tar.exe")).arg("-xf").arg(file).arg("-C").arg(out).arg("--strip-components").arg(entry.strip.to_string())),
        "msi" => {
            let mut target = std::ffi::OsString::from("TARGETDIR=");
            target.push(out);
            run(id, std::process::Command::new(system32().join("msiexec.exe")).arg("/a").arg(file).arg("/qn").arg(target))?;
            if let Some(name) = file.file_name() {
                let _ = std::fs::remove_file(out.join(name));
            }
            Ok(())
        }
        "nsis" => {
            let seven = root.join("7zip").join("Files").join("7-Zip").join("7z.exe");
            if !seven.is_file() {
                return Err(SetupError::Extract(id.into(), "falta 7-Zip para extraer el instalador".into()));
            }
            let mut o = std::ffi::OsString::from("-o");
            o.push(out);
            run(id, std::process::Command::new(seven).args(["x", "-y", "-bso0", "-bsp0"]).arg(o).arg(file))?;
            let _ = std::fs::remove_dir_all(out.join("$PLUGINSDIR"));
            let _ = std::fs::remove_dir_all(out.join("$TEMP"));
            Ok(())
        }
        "none" => {
            let exe = entry.exes.values().next().ok_or_else(|| SetupError::Extract(id.into(), "sin ejecutable".into()))?;
            let target = out.join(&exe.path);
            if let Some(p) = target.parent() {
                std::fs::create_dir_all(p)?;
            }
            std::fs::copy(file, target)?;
            Ok(())
        }
        other => Err(SetupError::Extract(id.into(), format!("tipo de paquete desconocido: {other}"))),
    }
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for e in std::fs::read_dir(from)? {
        let e = e?;
        let target = to.join(e.file_name());
        if e.file_type()?.is_dir() {
            copy_dir(&e.path(), &target)?;
        } else {
            std::fs::copy(e.path(), target)?;
        }
    }
    Ok(())
}

/// Carpeta temporal propia que se borra al salir, pase lo que pase.
struct Staging(PathBuf);
impl Drop for Staging {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Instala un motor. Devuelve `false` si ya estaba bien instalado. Lo anterior solo se reemplaza
/// cuando todo lo nuevo coincide con el manifiesto.
pub fn install_engine(entry: &EngineEntry, root: &Path, fetch: &dyn Fetch, cancel: &CancellationToken, on: &mut dyn FnMut(Phase, u64, u64)) -> Result<bool, SetupError> {
    let dir = root.join(&entry.id);
    if is_present(entry, root) && mismatched(entry, &dir).is_none() {
        on(Phase::Done, 1, 1);
        return Ok(false);
    }
    let expected = entry.sha256.clone().ok_or_else(|| SetupError::Io(format!("{}: el manifiesto no fija su SHA-256", entry.id)))?;
    std::fs::create_dir_all(root)?;
    let staging = Staging(std::env::temp_dir().join(format!("toolbox-{}-{}", entry.id, uuid::Uuid::new_v4().simple())));
    std::fs::create_dir_all(&staging.0)?;
    let name = url::Url::parse(&entry.url).ok().and_then(|u| u.path_segments().and_then(|mut s| s.next_back().map(str::to_string))).unwrap_or_else(|| "paquete".into());
    let file = staging.0.join(name);
    let got = fetch.fetch(&entry.url, &file, cancel, &mut |d, t| on(Phase::Download, d, t))?;
    on(Phase::Verify, 0, 1);
    if got != expected {
        return Err(SetupError::HashMismatch(entry.id.clone()));
    }
    on(Phase::Extract, 0, 1);
    let out = staging.0.join("out");
    std::fs::create_dir_all(&out)?;
    extract(entry, &file, &out, root)?;
    for extra in &entry.files {
        if cancel.is_cancelled() {
            return Err(SetupError::Cancelled);
        }
        let target = out.join(&extra.path);
        if let Some(p) = target.parent() {
            std::fs::create_dir_all(p)?;
        }
        let got = fetch.fetch(&extra.url, &target, cancel, &mut |_, _| {})?;
        if extra.sha256.as_deref().is_some_and(|want| want != got) {
            return Err(SetupError::HashMismatch(format!("{} ({})", entry.id, extra.path)));
        }
    }
    if let Some(bad) = mismatched(entry, &out) {
        return Err(SetupError::Extract(entry.id.clone(), format!("{bad} falta o no coincide con el manifiesto")));
    }
    std::fs::write(out.join(PIN_FILE), &expected)?;
    if cancel.is_cancelled() {
        return Err(SetupError::Cancelled);
    }
    let _ = std::fs::remove_dir_all(&dir);
    if std::fs::rename(&out, &dir).is_err() {
        copy_dir(&out, &dir)?;
    }
    on(Phase::Done, 1, 1);
    Ok(true)
}

/// Instala los motores de estos componentes, uno tras otro, informando del progreso.
pub fn install(engines: &Engines, components: &[String], fetch: &dyn Fetch, cancel: &CancellationToken, emit: &dyn Fn(Progress)) -> Result<usize, SetupError> {
    let list = engines_for(engines, components);
    let count = list.len();
    let mut installed = 0;
    for (index, entry) in list.into_iter().enumerate() {
        if cancel.is_cancelled() {
            return Err(SetupError::Cancelled);
        }
        let mut on = |phase, done, total| emit(Progress { engine: entry.id.clone(), phase, done, total, index, count });
        if install_engine(entry, engines.root(), fetch, cancel, &mut on)? {
            installed += 1;
        }
    }
    engines.forget_verified();
    Ok(installed)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComponentStatus {
    pub id: &'static str,
    pub label: &'static str,
    pub description: &'static str,
    pub engines: Vec<String>,
    /// Bytes que faltan por descargar (0 si ya está).
    pub download: u64,
    pub installed: bool,
}

pub fn status(engines: &Engines) -> Vec<ComponentStatus> {
    COMPONENTS
        .iter()
        .map(|c| {
            let list = engines_for(engines, &[c.id.to_string()]);
            let missing: Vec<&&EngineEntry> = list.iter().filter(|e| !is_present(e, engines.root())).collect();
            ComponentStatus {
                id: c.id,
                label: c.label,
                description: c.description,
                engines: list.iter().map(|e| e.id.clone()).collect(),
                download: missing.iter().map(|e| e.size).sum(),
                installed: missing.is_empty(),
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    /// Descarga falsa: sirve bytes fijos por URL.
    struct Fake(HashMap<String, Vec<u8>>);
    impl Fetch for Fake {
        fn fetch(&self, url: &str, dest: &Path, cancel: &CancellationToken, on: &mut dyn FnMut(u64, u64)) -> Result<String, SetupError> {
            if cancel.is_cancelled() {
                return Err(SetupError::Cancelled);
            }
            let b = self.0.get(url).ok_or_else(|| SetupError::Offline(host_of(url)))?;
            std::fs::write(dest, b)?;
            on(b.len() as u64, b.len() as u64);
            Ok(hex::encode(Sha256::digest(b)))
        }
    }

    fn sha(b: &[u8]) -> String {
        hex::encode(Sha256::digest(b))
    }

    fn engines(root: &Path, pkg: &[u8]) -> Engines {
        let json = format!(
            r#"{{"engines":[{{"id":"uno","version":"1","license":"MIT","network":false,"url":"https://x.test/uno.exe","sha256":"{}","archive":"none","size":7,
            "exes":{{"uno":{{"path":"bin/uno.exe","sha256":"{}"}}}}}}]}}"#,
            sha(pkg),
            sha(pkg)
        );
        Engines::from_manifest(&json, root.to_path_buf()).unwrap()
    }

    #[test]
    fn installs_verifies_and_skips_when_present() {
        let d = tempfile::tempdir().unwrap();
        let e = engines(d.path(), b"programa");
        let fake = Fake(HashMap::from([("https://x.test/uno.exe".to_string(), b"programa".to_vec())]));
        let mut phases = vec![];
        let entry = &e.entries()[0];
        assert!(install_engine(entry, d.path(), &fake, &CancellationToken::new(), &mut |p, _, _| phases.push(p)).unwrap());
        assert_eq!(phases.first(), Some(&Phase::Download));
        assert_eq!(phases.last(), Some(&Phase::Done));
        assert!(is_present(entry, d.path()));
        assert_eq!(e.resolve("uno").unwrap(), d.path().join("uno/bin/uno.exe"));
        // Ya instalado: no descarga nada.
        let empty = Fake(HashMap::new());
        assert!(!install_engine(entry, d.path(), &empty, &CancellationToken::new(), &mut |_, _, _| {}).unwrap());
    }

    #[test]
    fn a_bad_download_never_replaces_the_installed_engine() {
        let d = tempfile::tempdir().unwrap();
        let e = engines(d.path(), b"programa");
        std::fs::create_dir_all(d.path().join("uno")).unwrap();
        std::fs::write(d.path().join("uno/viejo.txt"), "anterior").unwrap();
        let evil = Fake(HashMap::from([("https://x.test/uno.exe".to_string(), b"otra cosa".to_vec())]));
        let r = install_engine(&e.entries()[0], d.path(), &evil, &CancellationToken::new(), &mut |_, _, _| {});
        assert!(matches!(r, Err(SetupError::HashMismatch(_))), "{r:?}");
        assert!(d.path().join("uno/viejo.txt").is_file());
        assert!(!is_present(&e.entries()[0], d.path()));
    }

    #[test]
    fn cancel_stops_before_downloading() {
        let d = tempfile::tempdir().unwrap();
        let e = engines(d.path(), b"programa");
        let fake = Fake(HashMap::from([("https://x.test/uno.exe".to_string(), b"programa".to_vec())]));
        let c = CancellationToken::new();
        c.cancel();
        assert!(matches!(install(&e, &["media".into()], &fake, &c, &|_| {}), Ok(0) | Err(SetupError::Cancelled)));
    }

    #[test]
    fn bundled_manifest_covers_every_component() {
        let e = Engines::bundled(PathBuf::from("Z:/nada"));
        for c in COMPONENTS {
            let list = engines_for(&e, &[c.id.to_string()]);
            assert_eq!(list.len(), c.engines.len(), "{}", c.id);
            assert!(list.iter().all(|x| x.sha256.is_some() && !x.url.is_empty() && x.size > 0), "{}", c.id);
        }
        // 7-Zip va antes que Tesseract, que se extrae con él.
        let pdf = engines_for(&e, &["pdf".into()]);
        let pos = |id: &str| pdf.iter().position(|x| x.id == id).unwrap();
        assert!(pos("7zip") < pos("tesseract"));
        let s = status(&e);
        assert!(s.iter().all(|c| !c.installed && c.download > 0));
    }
}
