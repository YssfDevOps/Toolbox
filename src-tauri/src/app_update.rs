//! Actualizar Toolbox desde la propia app, sin desinstalar nada.
//!
//! Se consulta la última Release pública del repositorio, se descarga su instalador y solo se
//! ejecuta si su SHA-256 coincide con el `SHA256SUMS.txt` de esa misma Release. El instalador se
//! lanza en modo actualización (`/P /UPDATE /R`): sin preguntas, sin la página de «desinstalar
//! antes», conservando accesos directos, y vuelve a abrir Toolbox al terminar. Los ajustes y los
//! componentes (LibreOffice, FFmpeg…) viven en `%LOCALAPPDATA%\io.github.yssfdevops.toolbox`, que
//! el instalador no toca.
use crate::download::update::newer;
use crate::setup::{Fetch, SetupError};
use std::path::{Path, PathBuf};
use tokio_util::sync::CancellationToken;

pub const LATEST_API: &str = "https://api.github.com/repos/YssfDevOps/Toolbox/releases/latest";
/// Las descargas solo pueden venir de las Releases de este repositorio.
const DOWNLOAD_PREFIX: &str = "https://github.com/YssfDevOps/Toolbox/releases/download/";
pub const PAGE: &str = "https://github.com/YssfDevOps/Toolbox/releases/latest";

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Release {
    pub version: String,
    pub installer_name: String,
    pub installer_url: String,
    pub sums_url: String,
    pub size: u64,
    /// Notas de la versión (texto plano, recortado).
    pub notes: String,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(tag = "result", rename_all = "camelCase")]
pub enum Check {
    UpToDate { version: String },
    Available { current: String, release: Release },
    Offline,
    Error { message: String },
}

fn valid_version(v: &str) -> bool {
    !v.is_empty() && v.len() < 24 && v.chars().all(|c| c.is_ascii_digit() || c == '.') && !v.starts_with('.') && !v.ends_with('.')
}

/// Lee la respuesta de `releases/latest`.
pub fn parse_release(json: &str) -> Result<Release, String> {
    let v: serde_json::Value = serde_json::from_str(json).map_err(|e| format!("Respuesta inesperada de GitHub: {e}"))?;
    let tag = v["tag_name"].as_str().unwrap_or_default();
    let version = tag.trim_start_matches('v').to_string();
    if !valid_version(&version) {
        return Err(format!("La última versión publicada tiene un nombre inesperado: «{tag}»."));
    }
    let assets = v["assets"].as_array().cloned().unwrap_or_default();
    let find = |pred: &dyn Fn(&str) -> bool| {
        assets.iter().find(|a| a["name"].as_str().is_some_and(pred)).and_then(|a| {
            let url = a["browser_download_url"].as_str()?;
            url.starts_with(DOWNLOAD_PREFIX).then(|| (a["name"].as_str().unwrap_or_default().to_string(), url.to_string(), a["size"].as_u64().unwrap_or(0)))
        })
    };
    let (installer_name, installer_url, size) =
        find(&|n: &str| n.starts_with("Toolbox-") && n.ends_with("-Windows-x64-setup.exe")).ok_or("La versión nueva todavía no tiene instalador para Windows.")?;
    let (_, sums_url, _) = find(&|n: &str| n == "SHA256SUMS.txt").ok_or("La versión nueva no publica su huella SHA-256: no se instala.")?;
    let mut notes: String = v["body"].as_str().unwrap_or_default().trim().chars().take(1500).collect();
    if notes.len() >= 1500 {
        notes.push('…');
    }
    Ok(Release { version, installer_name, installer_url, sums_url, size, notes })
}

/// Busca la huella de `name` en un archivo con el formato de `sha256sum`.
pub fn sha_for(sums: &str, name: &str) -> Option<String> {
    sums.lines().find_map(|l| {
        let (hash, file) = l.trim().split_once(char::is_whitespace)?;
        let file = file.trim().trim_start_matches('*');
        (file == name && hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit())).then(|| hash.to_ascii_lowercase())
    })
}

pub fn compare(current: &str, release: Release) -> Check {
    if newer(&release.version, current) {
        Check::Available { current: current.to_string(), release }
    } else {
        Check::UpToDate { version: current.to_string() }
    }
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(std::time::Duration::from_secs(30)))
        .user_agent("toolbox-app-update")
        .build()
        .into()
}

fn is_offline(e: &ureq::Error) -> bool {
    matches!(e, ureq::Error::Io(_) | ureq::Error::HostNotFound | ureq::Error::ConnectionFailed | ureq::Error::Timeout(_))
}

fn get_text(url: &str) -> Result<String, ureq::Error> {
    agent().get(url).header("Accept", "application/vnd.github+json").call()?.body_mut().with_config().limit(2 * 1024 * 1024).read_to_string()
}

/// Consulta GitHub. Nunca descarga el instalador.
pub fn check(current: &str) -> Check {
    match get_text(LATEST_API) {
        Ok(body) => match parse_release(&body) {
            Ok(r) => compare(current, r),
            Err(message) => Check::Error { message },
        },
        Err(e) if is_offline(&e) => Check::Offline,
        Err(ureq::Error::StatusCode(404)) => Check::UpToDate { version: current.to_string() },
        Err(e) => Check::Error { message: e.to_string() },
    }
}

#[derive(Debug, thiserror::Error, PartialEq)]
pub enum InstallError {
    #[error("Sin conexión. Vuelve a intentarlo cuando tengas internet.")]
    Offline,
    #[error("El instalador descargado no coincide con su huella SHA-256 oficial. Se ha borrado y no se ha ejecutado.")]
    HashMismatch,
    #[error("La versión nueva no publica la huella de su instalador: no se instala.")]
    NoHash,
    #[error("No se ha podido descargar: {0}")]
    Download(String),
    #[error("Cancelado.")]
    Cancelled,
}

impl From<SetupError> for InstallError {
    fn from(e: SetupError) -> Self {
        match e {
            SetupError::Offline(_) => InstallError::Offline,
            SetupError::Cancelled => InstallError::Cancelled,
            other => InstallError::Download(other.to_string()),
        }
    }
}

/// Descarga el instalador en `dir` y lo comprueba. Devuelve su ruta solo si la huella coincide.
pub fn download(release: &Release, sums: &str, dir: &Path, fetch: &dyn Fetch, cancel: &CancellationToken, on: &mut dyn FnMut(u64, u64)) -> Result<PathBuf, InstallError> {
    let expected = sha_for(sums, &release.installer_name).ok_or(InstallError::NoHash)?;
    std::fs::create_dir_all(dir).map_err(|e| InstallError::Download(e.to_string()))?;
    let dest = dir.join(&release.installer_name);
    let got = fetch.fetch(&release.installer_url, &dest, cancel, on);
    match got {
        Ok(sha) if sha.eq_ignore_ascii_case(&expected) => Ok(dest),
        Ok(_) => {
            let _ = std::fs::remove_file(&dest);
            Err(InstallError::HashMismatch)
        }
        Err(e) => {
            let _ = std::fs::remove_file(&dest);
            Err(e.into())
        }
    }
}

pub fn fetch_sums(release: &Release) -> Result<String, InstallError> {
    get_text(&release.sums_url).map_err(|e| if is_offline(&e) { InstallError::Offline } else { InstallError::Download(e.to_string()) })
}

/// Argumentos del instalador NSIS de Tauri: pasivo, en modo actualización y reabriendo la app.
pub const INSTALLER_ARGS: [&str; 3] = ["/P", "/UPDATE", "/R"];

/// Lanza el instalador por su cuenta, fuera de cualquier grupo de procesos de la app.
pub fn launch(installer: &Path) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
        let spawn = |flags: u32| std::process::Command::new(installer).args(INSTALLER_ARGS).creation_flags(flags).spawn();
        spawn(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_BREAKAWAY_FROM_JOB)
            .or_else(|_| spawn(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP))
            .map(|_| ())
    }
    #[cfg(not(windows))]
    {
        std::process::Command::new(installer).args(INSTALLER_ARGS).spawn().map(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};

    fn release_json(tag: &str, url_prefix: &str) -> String {
        serde_json::json!({
            "tag_name": tag,
            "body": "Novedades",
            "assets": [
                { "name": format!("Toolbox-{}-Windows-x64-setup.exe", tag.trim_start_matches('v')), "size": 1234, "browser_download_url": format!("{url_prefix}{tag}/Toolbox-{}-Windows-x64-setup.exe", tag.trim_start_matches('v')) },
                { "name": "SHA256SUMS.txt", "size": 100, "browser_download_url": format!("{url_prefix}{tag}/SHA256SUMS.txt") }
            ]
        })
        .to_string()
    }

    #[test]
    fn reads_the_latest_release() {
        let r = parse_release(&release_json("v0.4.0", DOWNLOAD_PREFIX)).unwrap();
        assert_eq!(r.version, "0.4.0");
        assert_eq!(r.installer_name, "Toolbox-0.4.0-Windows-x64-setup.exe");
        assert!(r.installer_url.starts_with(DOWNLOAD_PREFIX));
        assert!(r.sums_url.ends_with("/SHA256SUMS.txt"));
        assert_eq!(r.size, 1234);
        assert_eq!(r.notes, "Novedades");
    }

    #[test]
    fn downloads_only_from_this_repository() {
        assert!(parse_release(&release_json("v0.4.0", "https://example.com/")).is_err());
        assert!(parse_release(&release_json("v0.4.0", "https://github.com/otro/Toolbox/releases/download/")).is_err());
    }

    #[test]
    fn odd_versions_are_rejected() {
        assert!(parse_release(&release_json("v0.4.0-beta", DOWNLOAD_PREFIX)).is_err());
        assert!(parse_release(&release_json("latest", DOWNLOAD_PREFIX)).is_err());
    }

    #[test]
    fn only_a_newer_version_is_offered() {
        let r = parse_release(&release_json("v0.4.0", DOWNLOAD_PREFIX)).unwrap();
        assert!(matches!(compare("0.3.0", r.clone()), Check::Available { .. }));
        assert_eq!(compare("0.4.0", r.clone()), Check::UpToDate { version: "0.4.0".into() });
        assert_eq!(compare("0.10.0", r), Check::UpToDate { version: "0.10.0".into() });
    }

    #[test]
    fn finds_the_hash_in_sha256sum_output() {
        let h = "a".repeat(64);
        let sums = format!("{h}  Toolbox-0.4.0-Windows-x64-setup.exe\n{}  *otro.exe\n", "b".repeat(64));
        assert_eq!(sha_for(&sums, "Toolbox-0.4.0-Windows-x64-setup.exe"), Some(h));
        assert_eq!(sha_for(&sums, "otro.exe"), Some("b".repeat(64)));
        assert_eq!(sha_for(&sums, "falta.exe"), None);
        assert_eq!(sha_for("zz  x.exe", "x.exe"), None);
    }

    struct Fake(Vec<u8>);
    impl Fetch for Fake {
        fn fetch(&self, _url: &str, dest: &Path, _c: &CancellationToken, on: &mut dyn FnMut(u64, u64)) -> Result<String, SetupError> {
            std::fs::write(dest, &self.0).unwrap();
            on(self.0.len() as u64, self.0.len() as u64);
            Ok(hex::encode(Sha256::digest(&self.0)))
        }
    }

    #[test]
    fn a_tampered_installer_is_deleted_and_never_returned() {
        let dir = tempfile::tempdir().unwrap();
        let r = parse_release(&release_json("v0.4.0", DOWNLOAD_PREFIX)).unwrap();
        let good = b"instalador".to_vec();
        let sums = format!("{}  {}\n", hex::encode(Sha256::digest(&good)), r.installer_name);
        let ok = download(&r, &sums, dir.path(), &Fake(good), &CancellationToken::new(), &mut |_, _| {}).unwrap();
        assert!(ok.is_file());

        let bad = download(&r, &sums, dir.path(), &Fake(b"otra cosa".to_vec()), &CancellationToken::new(), &mut |_, _| {});
        assert_eq!(bad, Err(InstallError::HashMismatch));
        assert!(!dir.path().join(&r.installer_name).exists());

        let none = download(&r, "", dir.path(), &Fake(vec![]), &CancellationToken::new(), &mut |_, _| {});
        assert_eq!(none, Err(InstallError::NoHash));
    }

    #[test]
    fn the_installer_updates_in_place() {
        assert_eq!(INSTALLER_ARGS, ["/P", "/UPDATE", "/R"]);
    }
}
