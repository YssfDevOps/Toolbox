//! Stirling-PDF como servidor interno: arranca al primer uso, solo en 127.0.0.1, con
//! puerto aleatorio y una ruta base secreta de 256 bits que cambia en cada arranque.
use crate::jobs::process::{Background, ProcessSpec};
use crate::manifest::{EngineError, Engines};
use crate::paths::AppPaths;
use std::ffi::OsString;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio_util::sync::CancellationToken;

#[derive(Debug, thiserror::Error, PartialEq)]
pub enum PdfError {
    #[error("El motor de PDF no ha arrancado a tiempo.")]
    StartTimeout,
    #[error("La contraseña no es correcta.")]
    WrongPassword,
    #[error("El PDF está dañado o no es un PDF.")]
    Corrupt,
    #[error("{0}")]
    Rejected(String),
    #[error("Cancelado")]
    Cancelled,
    #[error("{0}")]
    Io(String),
    #[error("{0}")]
    Engine(String),
}

impl From<std::io::Error> for PdfError {
    fn from(e: std::io::Error) -> Self {
        PdfError::Io(e.to_string())
    }
}
impl From<EngineError> for PdfError {
    fn from(e: EngineError) -> Self {
        PdfError::Engine(e.to_string())
    }
}

struct Running {
    proc: Background,
    base: String,
    work: PathBuf,
}

pub struct PdfEngine {
    paths: AppPaths,
    engines: Arc<Engines>,
    running: Mutex<Option<Running>>,
    forced_ports: Mutex<Vec<u16>>,
}

pub fn random_hex(bytes: usize) -> String {
    let mut b = vec![0u8; bytes];
    getrandom::fill(&mut b).expect("generador aleatorio del sistema");
    hex::encode(b)
}

fn free_port() -> std::io::Result<u16> {
    Ok(std::net::TcpListener::bind("127.0.0.1:0")?.local_addr()?.port())
}

fn agent(timeout: Option<Duration>) -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(timeout)
        .http_status_as_error(false)
        // Nunca un proxy: el tráfico con el motor no sale del equipo.
        .proxy(None)
        .build()
        .into()
}

impl PdfEngine {
    pub fn new(paths: AppPaths, engines: Arc<Engines>) -> PdfEngine {
        PdfEngine { paths, engines, running: Mutex::new(None), forced_ports: Mutex::new(Vec::new()) }
    }

    fn spec(&self, port: u16, secret: &str, work: &Path) -> Result<ProcessSpec, PdfError> {
        let java = self.engines.resolve("java")?;
        let jar = self.engines.resolve("stirling-jar")?;
        let qpdf = self.engines.resolve("qpdf")?;
        let tesseract = self.engines.resolve("tesseract")?;
        let tmp = work.join("tmp");
        std::fs::create_dir_all(&tmp)?;
        let sys32 = PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into())).join("System32");
        let path = std::env::join_paths([qpdf.parent().unwrap(), tesseract.parent().unwrap(), sys32.as_path()]).map_err(|e| PdfError::Io(e.to_string()))?;
        let env = |k: &str, v: &dyn AsRef<std::ffi::OsStr>| (OsString::from(k), v.as_ref().to_owned());
        Ok(ProcessSpec {
            exe: java,
            args: vec![
                "-XX:MaxRAMPercentage=25".into(),
                "-Djava.net.preferIPv4Stack=true".into(),
                { let mut a = OsString::from("-Djava.io.tmpdir="); a.push(&tmp); a },
                "-jar".into(),
                jar.into_os_string(),
            ],
            cwd: work.to_path_buf(),
            env: vec![
                env("PATH", &path),
                env("SERVER_ADDRESS", &"127.0.0.1"),
                env("SERVER_PORT", &port.to_string()),
                // El secreto va por entorno, nunca en los argumentos (visibles en el Administrador de tareas).
                env("SYSTEM_ROOTURIPATH", &format!("/{secret}")),
                env("SYSTEM_ENABLEANALYTICS", &"false"),
                env("SYSTEM_SHOWUPDATE", &"false"),
                env("SECURITY_ENABLELOGIN", &"false"),
                env("SYSTEM_TESSDATADIR", &tesseract.parent().unwrap().join("tessdata")),
                env("SYSTEM_TEMPFILEMANAGEMENT_BASETMPDIR", &tmp),
                // Stirling escribe la ruta base en sus avisos: solo se registran errores.
                env("LOGGING_LEVEL_ROOT", &"ERROR"),
            ],
        })
    }

    /// Arranca el motor si no está en marcha y devuelve un cliente.
    pub fn ensure_started(&self) -> Result<PdfClient, PdfError> {
        let mut guard = self.running.lock().unwrap();
        if let Some(r) = guard.as_mut() {
            if r.proc.is_running() {
                return Ok(PdfClient { base: r.base.clone() });
            }
            let old = guard.take().unwrap();
            let _ = std::fs::remove_dir_all(&old.work);
        }
        let work = self.work_dir();
        let mut last = PdfError::StartTimeout;
        for _ in 0..3 {
            let _ = std::fs::remove_dir_all(&work);
            std::fs::create_dir_all(&work)?;
            let forced = self.forced_ports.lock().unwrap().pop();
            let port = match forced {
                Some(p) => p,
                None => free_port()?,
            };
            let secret = random_hex(32);
            let mut proc = Background::spawn(&self.spec(port, &secret, &work)?, true)?;
            let base = format!("http://127.0.0.1:{port}/{secret}");
            match wait_ready(&mut proc, &base) {
                Ok(()) => {
                    *guard = Some(Running { proc, base: base.clone(), work });
                    return Ok(PdfClient { base });
                }
                // Si el proceso murió, lo más probable es que otro programa tomara el puerto: se reintenta.
                Err(e) => {
                    proc.stop();
                    last = e;
                }
            }
        }
        let _ = std::fs::remove_dir_all(&work);
        Err(last)
    }

    /// Solo para pruebas: puertos que se usarán en los próximos intentos (el último primero).
    #[doc(hidden)]
    pub fn force_ports(&self, ports: Vec<u16>) {
        *self.forced_ports.lock().unwrap() = ports;
    }

    pub fn work_dir(&self) -> PathBuf {
        self.paths.root.join("pdf-engine")
    }

    pub fn pid(&self) -> Option<u32> {
        self.running.lock().unwrap().as_ref().map(|r| r.proc.pid())
    }

    pub fn stop(&self) {
        if let Some(mut r) = self.running.lock().unwrap().take() {
            r.proc.stop();
            for _ in 0..20 {
                if std::fs::remove_dir_all(&r.work).is_ok() || !r.work.exists() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(100));
            }
        }
    }
}

impl Drop for PdfEngine {
    fn drop(&mut self) {
        self.stop();
    }
}

fn wait_ready(proc: &mut Background, base: &str) -> Result<(), PdfError> {
    let start = Instant::now();
    let a = agent(Some(Duration::from_secs(2)));
    while start.elapsed() < Duration::from_secs(120) {
        if !proc.is_running() {
            return Err(PdfError::Engine("El motor de PDF se ha cerrado al arrancar.".into()));
        }
        if let Ok(r) = a.get(&format!("{base}/api/v1/info/status")).call() {
            if r.status() == 200 {
                return Ok(());
            }
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    Err(PdfError::StartTimeout)
}

/// Parte de un formulario multipart.
pub enum Part {
    Text(String, String),
    File(String, PathBuf),
}

#[derive(Clone)]
pub struct PdfClient {
    base: String,
}

/// Qué devolvió el motor: un documento o un ZIP con varios.
#[derive(Debug, PartialEq)]
pub enum Body {
    Single,
    Zip,
}

fn neutral_name(path: &Path) -> String {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("bin").to_ascii_lowercase();
    format!("documento.{ext}")
}

/// Cuerpo multipart en streaming: los archivos no se cargan enteros en memoria.
fn multipart(parts: &[Part], boundary: &str) -> std::io::Result<(Box<dyn Read + Send>, u64)> {
    let mut reader: Box<dyn Read + Send> = Box::new(std::io::empty());
    let mut len = 0u64;
    for p in parts {
        let head = match p {
            Part::Text(name, value) => format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n"),
            Part::File(name, path) => format!(
                "--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"; filename=\"{}\"\r\nContent-Type: application/octet-stream\r\n\r\n",
                neutral_name(path)
            ),
        };
        len += head.len() as u64;
        reader = Box::new(reader.chain(std::io::Cursor::new(head.into_bytes())));
        if let Part::File(_, path) = p {
            let f = std::fs::File::open(path)?;
            len += f.metadata()?.len() + 2;
            reader = Box::new(reader.chain(f).chain(std::io::Cursor::new(b"\r\n".to_vec())));
        }
    }
    let tail = format!("--{boundary}--\r\n");
    len += tail.len() as u64;
    Ok((Box::new(reader.chain(std::io::Cursor::new(tail.into_bytes()))), len))
}

/// Traduce la respuesta de error del motor. Nunca se muestra su JSON: incluye la ruta secreta.
pub fn explain_error(status: u16, body: &str) -> PdfError {
    let v: serde_json::Value = serde_json::from_str(body).unwrap_or_default();
    let kind = v["type"].as_str().unwrap_or("");
    let detail = v["detail"].as_str().unwrap_or("");
    let title = v["title"].as_str().unwrap_or("");
    let all = format!("{kind} {title} {detail}").to_ascii_lowercase();
    if all.contains("password") {
        return PdfError::WrongPassword;
    }
    if let Some(rest) = detail.strip_prefix("Invalid page selection '") {
        let (sel, tail) = rest.split_once('\'').unwrap_or((rest, ""));
        let max = tail.rsplit(' ').next().unwrap_or("").trim_end_matches('.');
        return PdfError::Rejected(if max.is_empty() {
            format!("Selección de páginas no válida: {sel}.")
        } else {
            format!("Selección de páginas no válida: {sel}. Las páginas van de 1 a {max}.")
        });
    }
    if all.contains("corrupt") || all.contains("damaged") || all.contains("not a pdf") || all.contains("header") || all.contains("parse") || all.contains("invalid pdf") {
        return PdfError::Corrupt;
    }
    if status == 204 {
        return PdfError::Rejected("No se ha encontrado contenido que convertir (por ejemplo, ninguna tabla).".into());
    }
    if status == 413 {
        return PdfError::Rejected("El archivo es demasiado grande para el motor de PDF.".into());
    }
    PdfError::Rejected(format!("El motor de PDF no ha podido hacer la operación ({status}{}).", if title.is_empty() { String::new() } else { format!(": {title}") }))
}

impl PdfClient {
    /// Envía `parts` a `endpoint` y guarda el resultado en `dest`.
    pub fn post(&self, endpoint: &str, parts: &[Part], dest: &Path, cancel: &CancellationToken) -> Result<Body, PdfError> {
        let boundary = format!("----lt{}", random_hex(12));
        let (body, len) = multipart(parts, &boundary)?;
        let url = format!("{}/api/v1/{}", self.base, endpoint.trim_start_matches('/'));
        let dest = dest.to_path_buf();
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let res = (|| -> Result<Body, PdfError> {
                let mut r = agent(Some(Duration::from_secs(3600)))
                    .post(&url)
                    .header("Content-Type", &format!("multipart/form-data; boundary={boundary}"))
                    .header("Content-Length", &len.to_string())
                    .send(ureq::SendBody::from_owned_reader(body))
                    .map_err(|e| PdfError::Engine(format!("No se ha podido hablar con el motor de PDF: {e}")))?;
                let status = r.status().as_u16();
                let ctype = r.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_ascii_lowercase();
                if status != 200 {
                    let text = r.body_mut().with_config().limit(1 << 20).read_to_string().unwrap_or_default();
                    return Err(explain_error(status, &text));
                }
                let mut f = std::fs::File::create(&dest)?;
                std::io::copy(&mut r.body_mut().with_config().limit(u64::MAX).reader(), &mut f)?;
                let mut magic = [0u8; 4];
                let zip = std::fs::File::open(&dest)?.read_exact(&mut magic).is_ok() && &magic == b"PK\x03\x04";
                Ok(if ctype.contains("zip") || (zip && !ctype.contains("officedocument")) { Body::Zip } else { Body::Single })
            })();
            let _ = tx.send(res);
        });
        loop {
            match rx.recv_timeout(Duration::from_millis(100)) {
                Ok(r) => return r,
                Err(std::sync::mpsc::RecvTimeoutError::Timeout) if cancel.is_cancelled() => return Err(PdfError::Cancelled),
                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
                Err(_) => return Err(PdfError::Engine("Error interno del cliente de PDF".into())),
            }
        }
    }

    /// Para pruebas: GET a una ruta relativa a la raíz del servidor (sin secreto) o a la base.
    pub fn base_url(&self) -> &str {
        &self.base
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn errors_never_echo_the_engine_body() {
        let body = r#"{"detail":"Invalid page selection '5-2': pages are numbered 1 to 3.","instance":"/SECRETO/api/v1/x","status":400,"title":"Invalid argument"}"#;
        let e = explain_error(400, body);
        assert_eq!(e, PdfError::Rejected("Selección de páginas no válida: 5-2. Las páginas van de 1 a 3.".into()));
        let pw = explain_error(400, r#"{"type":"/errors/pdf-password","title":"PDF Password Required","instance":"/SECRETO/"}"#);
        assert_eq!(pw, PdfError::WrongPassword);
        let other = explain_error(500, r#"{"title":"Boom","instance":"/SECRETO/"}"#).to_string();
        assert!(!other.contains("SECRETO"), "{other}");
    }

    #[test]
    fn multipart_streams_with_exact_length_and_neutral_names() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("Nómina secreta.pdf");
        std::fs::write(&f, b"%PDF-1.4 x").unwrap();
        let (mut r, len) = multipart(&[Part::Text("angle".into(), "90".into()), Part::File("fileInput".into(), f)], "B").unwrap();
        let mut out = Vec::new();
        r.read_to_end(&mut out).unwrap();
        assert_eq!(out.len() as u64, len);
        let s = String::from_utf8_lossy(&out);
        assert!(s.contains("filename=\"documento.pdf\"") && !s.contains("Nómina"));
        assert!(s.ends_with("--B--\r\n"));
    }

    #[test]
    fn secrets_are_256_bit_and_differ() {
        let (a, b) = (random_hex(32), random_hex(32));
        assert_eq!(a.len(), 64);
        assert_ne!(a, b);
    }
}
