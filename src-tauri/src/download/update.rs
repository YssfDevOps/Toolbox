//! Actualización de yt-dlp: solo desde las releases oficiales y solo si el SHA-256 coincide
//! con `SHA2-256SUMS`. Cada versión vive en su archivo; `active.json` dice cuál se usa,
//! así que una descarga en curso sigue con su ejecutable aunque llegue otra versión.
use crate::manifest::{sha256_file, EngineError, Engines};
use crate::services::Services;
use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Arc;

const REPO: &str = "https://github.com/yt-dlp/yt-dlp/releases/download";

#[derive(Debug, PartialEq)]
pub enum SourceError {
    Offline,
    Other(String),
}

pub trait ReleaseSource {
    fn latest_tag(&self) -> Result<String, SourceError>;
    fn get(&self, url: &str) -> Result<Vec<u8>, SourceError>;
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(tag = "result", rename_all = "camelCase")]
pub enum UpdateOutcome {
    UpToDate { version: String },
    Installed { from: String, to: String },
    HashMismatch { version: String },
    Offline,
    Disabled,
    Error { message: String },
}

#[derive(serde::Serialize, serde::Deserialize)]
struct Active {
    version: String,
    sha256: String,
    file: String,
}

pub struct YtdlpStore {
    dir: PathBuf,
    log: PathBuf,
    engines: Arc<Engines>,
}

/// Compara versiones tipo `2026.12.06` o `2026.12.06.1`.
pub fn newer(candidate: &str, current: &str) -> bool {
    let p = |s: &str| s.split('.').map(|x| x.parse::<u64>().unwrap_or(0)).collect::<Vec<_>>();
    p(candidate) > p(current)
}

fn valid_tag(tag: &str) -> bool {
    !tag.is_empty() && tag.len() < 32 && tag.chars().all(|c| c.is_ascii_digit() || c == '.') && !tag.starts_with('.')
}

/// Fecha UTC en formato ISO 8601 sin dependencias.
pub fn utc_now() -> String {
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let (days, rem) = (secs / 86400, secs % 86400);
    let z = days as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z", rem / 3600, rem % 3600 / 60, rem % 60)
}

impl YtdlpStore {
    pub fn new(svc: &Services) -> YtdlpStore {
        YtdlpStore::at(svc.paths.root.join("ytdlp"), svc.paths.logs.join("ytdlp-updates.jsonl"), svc.engines.clone())
    }

    pub fn at(dir: PathBuf, log: PathBuf, engines: Arc<Engines>) -> YtdlpStore {
        YtdlpStore { dir, log, engines }
    }

    fn active(&self) -> Option<(Active, PathBuf)> {
        let a: Active = serde_json::from_str(&std::fs::read_to_string(self.dir.join("active.json")).ok()?).ok()?;
        let path = self.dir.join("versions").join(&a.file);
        (sha256_file(&path).ok()? == a.sha256).then_some((a, path))
    }

    fn bundled_version(&self) -> String {
        self.engines.entries().iter().find(|e| e.id == "yt-dlp").map(|e| e.version.clone()).unwrap_or_default()
    }

    /// Ejecutable verificado que se debe usar ahora.
    pub fn current(&self) -> Result<PathBuf, EngineError> {
        match self.active() {
            Some((_, p)) => Ok(p),
            None => self.engines.resolve("yt-dlp"),
        }
    }

    pub fn current_version(&self) -> String {
        self.active().map(|(a, _)| a.version).unwrap_or_else(|| self.bundled_version())
    }

    pub fn log_entries(&self) -> Vec<serde_json::Value> {
        std::fs::read_to_string(&self.log)
            .unwrap_or_default()
            .lines()
            .filter_map(|l| serde_json::from_str(l).ok())
            .collect()
    }

    fn record(&self, from: &str, outcome: &UpdateOutcome, sha: Option<&str>) {
        let mut entry = serde_json::json!({ "date": utc_now(), "from": from, "sha256": sha, "outcome": outcome });
        if let UpdateOutcome::Installed { to, .. } | UpdateOutcome::HashMismatch { version: to } = outcome {
            entry["to"] = to.clone().into();
        }
        if let Some(parent) = self.log.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&self.log) {
            let _ = writeln!(f, "{entry}");
        }
    }

    pub fn check_and_install(&self, src: &dyn ReleaseSource, enabled: bool) -> UpdateOutcome {
        if !enabled {
            return UpdateOutcome::Disabled;
        }
        let from = self.current_version();
        let (outcome, sha) = self.try_install(src, &from);
        if outcome != (UpdateOutcome::UpToDate { version: from.clone() }) {
            self.record(&from, &outcome, sha.as_deref());
        }
        outcome
    }

    fn try_install(&self, src: &dyn ReleaseSource, from: &str) -> (UpdateOutcome, Option<String>) {
        let fail = |e: SourceError| match e {
            SourceError::Offline => UpdateOutcome::Offline,
            SourceError::Other(message) => UpdateOutcome::Error { message },
        };
        let tag = match src.latest_tag() {
            Ok(t) => t.trim().to_string(),
            Err(e) => return (fail(e), None),
        };
        if !valid_tag(&tag) {
            return (UpdateOutcome::Error { message: format!("Versión no válida: {tag}") }, None);
        }
        if !newer(&tag, from) {
            return (UpdateOutcome::UpToDate { version: from.to_string() }, None);
        }
        let sums = match src.get(&format!("{REPO}/{tag}/SHA2-256SUMS")) {
            Ok(b) => String::from_utf8_lossy(&b).into_owned(),
            Err(e) => return (fail(e), None),
        };
        let expected = sums.lines().find_map(|l| {
            let mut it = l.split_whitespace();
            let (h, name) = (it.next()?, it.next()?);
            (name.trim_start_matches('*') == "yt-dlp.exe" && h.len() == 64).then(|| h.to_ascii_lowercase())
        });
        let Some(expected) = expected else {
            return (UpdateOutcome::HashMismatch { version: tag }, None);
        };
        let exe = match src.get(&format!("{REPO}/{tag}/yt-dlp.exe")) {
            Ok(b) => b,
            Err(e) => return (fail(e), None),
        };
        let got = hex::encode(Sha256::digest(&exe));
        if got != expected {
            return (UpdateOutcome::HashMismatch { version: tag }, Some(got));
        }
        match self.install(&tag, &exe, &got) {
            Ok(()) => (UpdateOutcome::Installed { from: from.to_string(), to: tag }, Some(got)),
            Err(e) => (UpdateOutcome::Error { message: e.to_string() }, Some(got)),
        }
    }

    fn install(&self, tag: &str, exe: &[u8], sha: &str) -> std::io::Result<()> {
        let versions = self.dir.join("versions");
        std::fs::create_dir_all(&versions)?;
        let file = format!("yt-dlp-{tag}.exe");
        let tmp = versions.join(format!("{file}.part"));
        std::fs::write(&tmp, exe)?;
        std::fs::rename(&tmp, versions.join(&file))?;
        let previous = self.active().map(|(a, _)| a.file);
        let ptr = self.dir.join("active.json.part");
        std::fs::write(&ptr, serde_json::to_vec(&Active { version: tag.into(), sha256: sha.into(), file: file.clone() })?)?;
        std::fs::rename(&ptr, self.dir.join("active.json"))?;
        // Se conservan la activa y la anterior; las demás se borran si nadie las usa.
        for e in std::fs::read_dir(&versions)?.flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            if name != file && Some(&name) != previous.as_ref() {
                let _ = std::fs::remove_file(e.path());
            }
        }
        Ok(())
    }
}

/// Fuente real: la API pública de GitHub y las descargas de la release.
pub struct GithubSource;

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(std::time::Duration::from_secs(120)))
        .user_agent("local-toolbox-updater")
        .build()
        .into()
}

fn net_err(e: ureq::Error) -> SourceError {
    match e {
        ureq::Error::Io(_) | ureq::Error::HostNotFound | ureq::Error::ConnectionFailed | ureq::Error::Timeout(_) => SourceError::Offline,
        other => SourceError::Other(other.to_string()),
    }
}

impl ReleaseSource for GithubSource {
    fn latest_tag(&self) -> Result<String, SourceError> {
        let body = agent()
            .get("https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest")
            .header("Accept", "application/vnd.github+json")
            .call()
            .map_err(net_err)?
            .body_mut()
            .read_to_string()
            .map_err(net_err)?;
        let v: serde_json::Value = serde_json::from_str(&body).map_err(|e| SourceError::Other(e.to_string()))?;
        v["tag_name"].as_str().map(String::from).ok_or_else(|| SourceError::Other("Respuesta sin versión".into()))
    }

    fn get(&self, url: &str) -> Result<Vec<u8>, SourceError> {
        agent()
            .get(url)
            .call()
            .map_err(net_err)?
            .body_mut()
            .with_config()
            .limit(300 * 1024 * 1024)
            .read_to_vec()
            .map_err(net_err)
    }
}


#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;
    use std::path::Path;

    struct Fake {
        tag: Result<String, SourceError>,
        sums: String,
        exe: Vec<u8>,
        calls: Cell<u32>,
    }
    impl Fake {
        fn good(tag: &str, exe: &[u8]) -> Fake {
            Fake { tag: Ok(tag.into()), sums: format!("{}  yt-dlp.exe\n{}  yt-dlp\n", hex::encode(Sha256::digest(exe)), "0".repeat(64)), exe: exe.to_vec(), calls: Cell::new(0) }
        }
    }
    impl ReleaseSource for Fake {
        fn latest_tag(&self) -> Result<String, SourceError> {
            self.calls.set(self.calls.get() + 1);
            match &self.tag {
                Ok(t) => Ok(t.clone()),
                Err(SourceError::Offline) => Err(SourceError::Offline),
                Err(SourceError::Other(m)) => Err(SourceError::Other(m.clone())),
            }
        }
        fn get(&self, url: &str) -> Result<Vec<u8>, SourceError> {
            self.calls.set(self.calls.get() + 1);
            Ok(if url.ends_with("SHA2-256SUMS") { self.sums.clone().into_bytes() } else { self.exe.clone() })
        }
    }

    /// Almacén con un yt-dlp "empaquetado" de versión 2026.12.06.
    fn store(dir: &Path) -> YtdlpStore {
        let engines = dir.join("engines");
        std::fs::create_dir_all(engines.join("yt-dlp")).unwrap();
        std::fs::write(engines.join("yt-dlp").join("yt-dlp.exe"), b"old").unwrap();
        let sha = hex::encode(Sha256::digest(b"old"));
        let manifest = format!(r#"{{"engines":[{{"id":"yt-dlp","version":"2026.12.06","url":"u","sha256":"{sha}","hashSource":"h","license":"l","archive":"none","strip":0,"network":true,"exes":{{"yt-dlp":{{"path":"yt-dlp.exe","sha256":"{sha}"}}}}}}]}}"#);
        let engines = Arc::new(Engines::from_manifest(&manifest, engines).unwrap());
        YtdlpStore::at(dir.join("ytdlp"), dir.join("logs").join("u.jsonl"), engines)
    }

    #[test]
    fn good_hash_installs_and_is_logged() {
        let d = tempfile::tempdir().unwrap();
        let s = store(d.path());
        let out = s.check_and_install(&Fake::good("2026.12.20", b"new"), true);
        assert_eq!(out, UpdateOutcome::Installed { from: "2026.12.06".into(), to: "2026.12.20".into() });
        assert_eq!(std::fs::read(s.current().unwrap()).unwrap(), b"new");
        assert_eq!(s.current_version(), "2026.12.20");
        let log = s.log_entries();
        assert_eq!(log.len(), 1);
        assert_eq!(log[0]["to"], "2026.12.20");
        assert_eq!(log[0]["sha256"], hex::encode(Sha256::digest(b"new")));
    }

    #[test]
    fn bad_hash_keeps_old_and_warns() {
        let d = tempfile::tempdir().unwrap();
        let s = store(d.path());
        let mut f = Fake::good("2026.12.20", b"new");
        f.exe = b"tampered".to_vec();
        assert_eq!(s.check_and_install(&f, true), UpdateOutcome::HashMismatch { version: "2026.12.20".into() });
        assert_eq!(std::fs::read(s.current().unwrap()).unwrap(), b"old");
        assert_eq!(s.log_entries()[0]["outcome"]["result"], "hashMismatch");
    }

    #[test]
    fn missing_hash_entry_is_mismatch() {
        let d = tempfile::tempdir().unwrap();
        let s = store(d.path());
        let mut f = Fake::good("2026.12.20", b"new");
        f.sums = "abc  yt-dlp_linux\n".into();
        assert!(matches!(s.check_and_install(&f, true), UpdateOutcome::HashMismatch { .. }));
        assert_eq!(s.current_version(), "2026.12.06");
    }

    #[test]
    fn offline_keeps_old() {
        let d = tempfile::tempdir().unwrap();
        let s = store(d.path());
        let mut f = Fake::good("x", b"");
        f.tag = Err(SourceError::Offline);
        assert_eq!(s.check_and_install(&f, true), UpdateOutcome::Offline);
        assert_eq!(std::fs::read(s.current().unwrap()).unwrap(), b"old");
    }

    #[test]
    fn disabled_makes_no_request() {
        let d = tempfile::tempdir().unwrap();
        let s = store(d.path());
        let f = Fake::good("2026.12.20", b"new");
        assert_eq!(s.check_and_install(&f, false), UpdateOutcome::Disabled);
        assert_eq!(f.calls.get(), 0);
    }

    #[test]
    fn older_or_odd_release_not_installed() {
        let d = tempfile::tempdir().unwrap();
        let s = store(d.path());
        assert_eq!(s.check_and_install(&Fake::good("2026.11.01", b"new"), true), UpdateOutcome::UpToDate { version: "2026.12.06".into() });
        assert!(matches!(s.check_and_install(&Fake::good("../../evil", b"new"), true), UpdateOutcome::Error { .. }));
        assert!(newer("2026.12.06.1", "2026.12.06") && !newer("2026.12.06", "2026.12.06"));
    }

    #[test]
    fn update_during_download_keeps_running_exe() {
        let d = tempfile::tempdir().unwrap();
        let s = store(d.path());
        s.check_and_install(&Fake::good("2026.12.20", b"v20"), true);
        let in_use = s.current().unwrap();
        s.check_and_install(&Fake::good("2026.12.27", b"v27"), true);
        assert_eq!(std::fs::read(&in_use).unwrap(), b"v20", "la versión en uso sigue en su sitio");
        assert_eq!(std::fs::read(s.current().unwrap()).unwrap(), b"v27");
        s.check_and_install(&Fake::good("2027.01.03", b"v03"), true);
        assert!(!in_use.exists(), "las versiones antiguas se limpian después");
    }

    #[test]
    fn tampered_active_file_falls_back_to_bundled() {
        let d = tempfile::tempdir().unwrap();
        let s = store(d.path());
        s.check_and_install(&Fake::good("2026.12.20", b"new"), true);
        std::fs::write(s.current().unwrap(), b"evil").unwrap();
        assert_eq!(std::fs::read(s.current().unwrap()).unwrap(), b"old");
    }

    #[test]
    fn utc_date_has_iso_shape() {
        let d = utc_now();
        assert_eq!(d.len(), 20);
        assert!(d.starts_with("20") && d.ends_with('Z'));
    }
}
