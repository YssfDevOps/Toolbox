//! Servidor LocalSend: recibe archivos solo después de que el usuario acepte en el PC.
use super::client::{probe_fingerprint, Device};
use super::identity::Identity;
use super::protocol::{safe_name, DeviceInfo, FileMeta, PrepareUploadRequest, PrepareUploadResponse, BASE};
use super::tls::server_config;
use super::SendError;
use bytes::Bytes;
use http_body_util::{BodyExt, Full};
use hyper::body::Incoming;
use hyper::{Request, Response};
use hyper_util::rt::TokioIo;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt;
use tokio::sync::oneshot;

/// Petición de envío entrante, tal como se muestra al usuario.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IncomingRequest {
    pub id: u64,
    pub alias: String,
    pub device_model: Option<String>,
    pub ip: IpAddr,
    pub fingerprint: String,
    /// La huella anunciada coincide con el certificado de su servidor.
    pub verified: bool,
    /// Ya se aceptó antes un dispositivo con este nombre y otra huella.
    pub fingerprint_changed: bool,
    pub files: Vec<IncomingFile>,
    pub total: u64,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IncomingFile {
    pub id: String,
    pub name: String,
    pub size: u64,
    pub file_type: String,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Decision {
    Accept { file_ids: Vec<String>, dir: PathBuf },
    Reject,
}

/// Lo que el servidor necesita de la app: preguntar al usuario y avisar de lo recibido.
pub trait Approver: Send + Sync {
    fn ask(&self, req: IncomingRequest) -> oneshot::Receiver<Decision>;
    fn received(&self, _path: PathBuf) {}
    fn device_seen(&self, _device: Device) {}
    /// Huella recordada para un alias aceptado antes.
    fn known_fingerprint(&self, _alias: &str) -> Option<String> {
        None
    }
}

/// Tiempo que se espera la respuesta del usuario antes de rechazar.
pub const ASK_TIMEOUT: Duration = Duration::from_secs(60);

struct Slot {
    token: String,
    meta: FileMeta,
    done: bool,
}

struct Session {
    id: String,
    ip: IpAddr,
    dir: PathBuf,
    files: HashMap<String, Slot>,
    last: Instant,
}

struct State {
    ours: Mutex<DeviceInfo>,
    approver: Arc<dyn Approver>,
    session: Mutex<Option<Session>>,
    /// Hay una pregunta abierta: cuenta como sesión ocupada.
    asking: std::sync::atomic::AtomicBool,
    next_id: std::sync::atomic::AtomicU64,
    ask_timeout: Duration,
}

pub struct Server {
    pub addr: SocketAddr,
    stop: tokio_util::sync::CancellationToken,
    state: Arc<State>,
}

type Res = Response<Full<Bytes>>;

fn reply(status: u16, body: impl Into<Bytes>) -> Res {
    Response::builder().status(status).header("content-type", "application/json").body(Full::new(body.into())).unwrap()
}

fn query(req: &Request<Incoming>) -> HashMap<String, String> {
    req.uri()
        .query()
        .unwrap_or("")
        .split('&')
        .filter_map(|kv| kv.split_once('='))
        .map(|(k, v)| (dec(k), dec(v)))
        .collect()
}

fn dec(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Some(v) = std::str::from_utf8(&b[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(if b[i] == b'+' { b' ' } else { b[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn token() -> String {
    crate::pdf::engine::random_hex(16)
}

impl Server {
    /// Escucha en `bind` (0.0.0.0:53317 en la app; puerto 0 en pruebas).
    pub async fn start(identity: Arc<Identity>, ours: DeviceInfo, approver: Arc<dyn Approver>, bind: SocketAddr) -> Result<Server, SendError> {
        Server::start_with_timeout(identity, ours, approver, bind, ASK_TIMEOUT).await
    }

    pub async fn start_with_timeout(identity: Arc<Identity>, ours: DeviceInfo, approver: Arc<dyn Approver>, bind: SocketAddr, ask_timeout: Duration) -> Result<Server, SendError> {
        let tls = tokio_rustls::TlsAcceptor::from(server_config(&identity).map_err(|e| SendError::Identity(e.to_string()))?);
        let listener = tokio::net::TcpListener::bind(bind).await?;
        let addr = listener.local_addr()?;
        let stop = tokio_util::sync::CancellationToken::new();
        let state = Arc::new(State {
            ours: Mutex::new(ours),
            approver,
            session: Mutex::new(None),
            asking: Default::default(),
            next_id: std::sync::atomic::AtomicU64::new(1),
            ask_timeout,
        });
        let (s2, st2) = (stop.clone(), state.clone());
        tokio::spawn(async move {
            loop {
                let (tcp, remote) = tokio::select! {
                    r = listener.accept() => match r { Ok(x) => x, Err(_) => continue },
                    _ = s2.cancelled() => break,
                };
                let (tls, st) = (tls.clone(), st2.clone());
                let stop = s2.clone();
                tokio::spawn(async move {
                    let Ok(Ok(stream)) = tokio::time::timeout(Duration::from_secs(10), tls.accept(tcp)).await else { return };
                    // Huella probada del emisor, si presentó certificado.
                    let peer: Option<String> = stream.get_ref().1.peer_certificates().and_then(|c| c.first()).map(|c| super::identity::fingerprint_of(c));
                    let svc = hyper::service::service_fn(move |req| {
                        let st = st.clone();
                        let peer = peer.clone();
                        async move { Ok::<_, std::convert::Infallible>(route(req, remote, peer, st).await) }
                    });
                    let conn = hyper::server::conn::http1::Builder::new()
                        .timer(hyper_util::rt::TokioTimer::new())
                        .header_read_timeout(Duration::from_secs(20))
                        .serve_connection(TokioIo::new(stream), svc);
                    tokio::select! {
                        _ = conn => {}
                        _ = stop.cancelled() => {}
                    }
                });
            }
        });
        Ok(Server { addr, stop, state })
    }

    pub fn set_alias(&self, alias: &str) {
        self.state.ours.lock().unwrap().alias = alias.to_string();
    }

    pub fn stop(&self) {
        self.stop.cancel();
        cancel_session(&self.state);
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.stop();
    }
}

/// Borra lo que quede a medias de la sesión activa.
fn cancel_session(st: &State) {
    if let Some(s) = st.session.lock().unwrap().take() {
        for slot in s.files.values().filter(|f| !f.done) {
            let _ = std::fs::remove_file(s.dir.join(format!("{}.part", safe_name(&slot.meta.file_name))));
        }
    }
}

async fn route(req: Request<Incoming>, remote: SocketAddr, peer: Option<String>, st: Arc<State>) -> Res {
    let path = req.uri().path().to_string();
    let Some(p) = path.strip_prefix(BASE) else { return reply(404, "") };
    match (req.method().as_str(), p) {
        ("GET", "/info") => reply(200, serde_json::to_vec(&*st.ours.lock().unwrap()).unwrap()),
        ("POST", "/register") => register(req, remote, peer, st).await,
        ("POST", "/prepare-upload") => prepare(req, remote, peer, st).await,
        ("POST", "/upload") => upload(req, remote, st).await,
        ("POST", "/cancel") => {
            let q = query(&req);
            let matches = st.session.lock().unwrap().as_ref().is_some_and(|s| Some(&s.id) == q.get("sessionId") && s.ip == remote.ip());
            if matches {
                cancel_session(&st);
                reply(200, "")
            } else {
                reply(403, "")
            }
        }
        _ => reply(404, ""),
    }
}

async fn read_json<T: serde::de::DeserializeOwned>(req: Request<Incoming>) -> Option<T> {
    let body = http_body_util::Limited::new(req.into_body(), 2 << 20).collect().await.ok()?.to_bytes();
    serde_json::from_slice(&body).ok()
}

async fn register(req: Request<Incoming>, remote: SocketAddr, peer: Option<String>, st: Arc<State>) -> Res {
    let Some(info) = read_json::<DeviceInfo>(req).await else { return reply(400, "") };
    let ours = st.ours.lock().unwrap().clone();
    if info.fingerprint != ours.fingerprint {
        let port = info.port.unwrap_or(super::protocol::PORT);
        let approver = st.approver.clone();
        // La huella sale de su certificado de cliente o, si no lo presentó, de conectar a su servidor.
        tokio::spawn(async move {
            let (fingerprint, verified) = sender_fingerprint(peer, &info, remote).await;
            approver.device_seen(Device {
                verified,
                fingerprint,
                alias: info.alias,
                device_model: info.device_model,
                device_type: info.device_type,
                ip: remote.ip(),
                port,
                https: info.protocol.as_deref() != Some("http"),
            });
        });
    }
    reply(200, serde_json::to_vec(&ours).unwrap())
}

/// Huella del emisor y si está probada: primero su certificado de cliente; si no, su servidor.
async fn sender_fingerprint(peer: Option<String>, info: &DeviceInfo, remote: SocketAddr) -> (String, bool) {
    if let Some(p) = peer {
        return (p, true);
    }
    if info.protocol.as_deref() == Some("http") {
        return (info.fingerprint.clone(), false);
    }
    let port = info.port.unwrap_or(super::protocol::PORT);
    match probe_fingerprint(SocketAddr::new(remote.ip(), port)).await {
        Some(seen) if seen.eq_ignore_ascii_case(&info.fingerprint) => (seen, true),
        _ => (info.fingerprint.clone(), false),
    }
}

async fn prepare(req: Request<Incoming>, remote: SocketAddr, peer: Option<String>, st: Arc<State>) -> Res {
    use std::sync::atomic::Ordering;
    {
        let mut s = st.session.lock().unwrap();
        // Una sesión abandonada no bloquea para siempre.
        if s.as_ref().is_some_and(|x| x.last.elapsed() > Duration::from_secs(120)) {
            drop(s);
            cancel_session(&st);
            s = st.session.lock().unwrap();
        }
        if s.is_some() || st.asking.load(Ordering::SeqCst) {
            return reply(409, "");
        }
    }
    // No usamos PIN: si llega, se ignora.
    let Some(body) = read_json::<PrepareUploadRequest>(req).await else { return reply(400, "") };
    if body.files.is_empty() || body.files.len() > 2000 {
        return reply(400, "");
    }
    if st.asking.swap(true, Ordering::SeqCst) {
        return reply(409, "");
    }
    let (fingerprint, verified) = sender_fingerprint(peer, &body.info, remote).await;
    let changed = st.approver.known_fingerprint(&body.info.alias).is_some_and(|k| !k.eq_ignore_ascii_case(&fingerprint));
    let files: Vec<IncomingFile> = body
        .files
        .values()
        .map(|f| IncomingFile { id: f.id.clone(), name: safe_name(&f.file_name), size: f.size, file_type: f.file_type.clone() })
        .collect();
    let incoming = IncomingRequest {
        id: st.next_id.fetch_add(1, Ordering::SeqCst),
        alias: body.info.alias.clone(),
        device_model: body.info.device_model.clone(),
        ip: remote.ip(),
        fingerprint,
        verified,
        fingerprint_changed: changed,
        total: files.iter().map(|f| f.size).sum(),
        files,
    };
    let rx = st.approver.ask(incoming);
    let decision = tokio::time::timeout(st.ask_timeout, rx).await.ok().and_then(Result::ok).unwrap_or(Decision::Reject);
    st.asking.store(false, Ordering::SeqCst);
    let Decision::Accept { file_ids, dir } = decision else { return reply(403, "") };
    let mut slots = HashMap::new();
    let mut tokens = std::collections::BTreeMap::new();
    for id in file_ids {
        if let Some(meta) = body.files.get(&id) {
            let t = token();
            tokens.insert(id.clone(), t.clone());
            slots.insert(id, Slot { token: t, meta: meta.clone(), done: false });
        }
    }
    if slots.is_empty() {
        return reply(204, "");
    }
    let session_id = token();
    *st.session.lock().unwrap() = Some(Session { id: session_id.clone(), ip: remote.ip(), dir, files: slots, last: Instant::now() });
    reply(200, serde_json::to_vec(&PrepareUploadResponse { session_id, files: tokens }).unwrap())
}


async fn upload(req: Request<Incoming>, remote: SocketAddr, st: Arc<State>) -> Res {
    let q = query(&req);
    let (Some(sid), Some(fid), Some(tok)) = (q.get("sessionId"), q.get("fileId"), q.get("token")) else { return reply(400, "") };
    let (meta, dir) = {
        let mut guard = st.session.lock().unwrap();
        let Some(s) = guard.as_mut() else { return reply(409, "") };
        if &s.id != sid {
            return reply(409, "");
        }
        if s.ip != remote.ip() {
            return reply(403, "");
        }
        let Some(slot) = s.files.get(fid) else { return reply(403, "") };
        if &slot.token != tok || slot.done {
            return reply(403, "");
        }
        s.last = Instant::now();
        (slot.meta.clone(), s.dir.clone())
    };
    let name = safe_name(&meta.file_name);
    let part = dir.join(format!("{name}.part"));
    let fail = |status: u16, part: &PathBuf| {
        let _ = std::fs::remove_file(part);
        reply(status, "")
    };
    if std::fs::create_dir_all(&dir).is_err() {
        return reply(500, "");
    }
    let Ok(mut file) = tokio::fs::File::create(&part).await else { return reply(500, "") };
    let mut hasher = Sha256::new();
    let mut got: u64 = 0;
    let mut body = req.into_body();
    while let Some(frame) = body.frame().await {
        let Ok(frame) = frame else { return fail(400, &part) };
        if let Some(data) = frame.data_ref() {
            got += data.len() as u64;
            if got > meta.size {
                // Más bytes de los anunciados: se corta aquí.
                drop(file);
                return fail(400, &part);
            }
            hasher.update(data);
            if file.write_all(data).await.is_err() {
                return fail(500, &part);
            }
        }
        if st.session.lock().unwrap().as_ref().map(|s| &s.id) != Some(sid) {
            drop(file);
            return fail(409, &part);
        }
    }
    let _ = file.flush().await;
    drop(file);
    if got != meta.size {
        return fail(400, &part);
    }
    if let Some(expected) = &meta.sha256 {
        if !expected.eq_ignore_ascii_case(&hex::encode(hasher.finalize())) {
            return fail(422, &part);
        }
    }
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i + 1..]),
        _ => (name.as_str(), ""),
    };
    let Ok(reserved) = crate::output::reserve(&dir, stem, "", if ext.is_empty() { "bin" } else { ext }) else { return fail(500, &part) };
    if std::fs::rename(&part, &reserved).is_err() {
        let _ = std::fs::remove_file(&reserved);
        return fail(500, &part);
    }
    st.approver.received(reserved);
    let mut guard = st.session.lock().unwrap();
    if let Some(s) = guard.as_mut() {
        if let Some(slot) = s.files.get_mut(fid) {
            slot.done = true;
        }
        if s.files.values().all(|f| f.done) {
            *guard = None;
        }
    }
    reply(200, "")
}

#[cfg(test)]
mod tests {
    #[test]
    fn query_values_are_decoded() {
        assert_eq!(super::dec("a%20b%2Fc+d"), "a b/c d");
        assert_eq!(super::dec("%zz%"), "%zz%");
    }
}
