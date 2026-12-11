//! Cliente LocalSend: registro y envío de archivos a otro dispositivo.
use super::protocol::{mime_for, DeviceInfo, FileMeta, PrepareUploadRequest, PrepareUploadResponse, BASE};
use super::tls::{client_config, Seen};
use super::SendError;
use bytes::Bytes;
use http_body_util::{BodyExt, Empty, Full};
use hyper::body::{Body, Frame};
use hyper_util::rt::TokioIo;
use rustls::pki_types::ServerName;
use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::Duration;
use tokio::io::{AsyncRead, ReadBuf};
use tokio_util::sync::CancellationToken;

/// Un dispositivo encontrado en la red.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub alias: String,
    pub device_model: Option<String>,
    pub device_type: Option<String>,
    pub ip: IpAddr,
    pub port: u16,
    pub fingerprint: String,
    /// La huella se ha comprobado con su certificado TLS.
    pub verified: bool,
    pub https: bool,
}

pub struct Reply {
    pub status: u16,
    pub body: Bytes,
    pub seen: Seen,
}

/// Petición HTTPS a un dispositivo. Si `expected` no coincide con su certificado, falla antes de enviar nada.
pub async fn request<B>(addr: SocketAddr, expected: Option<&str>, method: &str, path: &str, body: B, timeout: Duration) -> Result<Reply, SendError>
where
    B: Body<Data = Bytes> + Send + 'static,
    B::Error: Into<Box<dyn std::error::Error + Send + Sync>>,
{
    request_from(None, addr, expected, method, path, body, timeout).await
}

/// Como `request`, saliendo desde la IP local `local` (para pruebas).
pub async fn request_from<B>(local: Option<IpAddr>, addr: SocketAddr, expected: Option<&str>, method: &str, path: &str, body: B, timeout: Duration) -> Result<Reply, SendError>
where
    B: Body<Data = Bytes> + Send + 'static,
    B::Error: Into<Box<dyn std::error::Error + Send + Sync>>,
{
    let (cfg, seen) = client_config(expected);
    let fut = async {
        let tcp = tokio::time::timeout(Duration::from_secs(4), async {
            match local {
                None => tokio::net::TcpStream::connect(addr).await,
                Some(ip) => {
                    let s = if ip.is_ipv4() { tokio::net::TcpSocket::new_v4()? } else { tokio::net::TcpSocket::new_v6()? };
                    s.bind(SocketAddr::new(ip, 0))?;
                    s.connect(addr).await
                }
            }
        })
            .await
            .map_err(|_| SendError::Connect("tiempo agotado".into()))?
            .map_err(|e| SendError::Connect(e.to_string()))?;
        tcp.set_nodelay(true).ok();
        let tls = tokio_rustls::TlsConnector::from(cfg)
            .connect(ServerName::IpAddress(addr.ip().into()), tcp)
            .await
            .map_err(|e| {
                if seen.lock().unwrap().mismatch {
                    SendError::FingerprintMismatch
                } else {
                    SendError::Connect(e.to_string())
                }
            })?;
        let (mut sender, conn) = hyper::client::conn::http1::handshake(TokioIo::new(tls)).await.map_err(|e| SendError::Connect(e.to_string()))?;
        tokio::spawn(async move {
            let _ = conn.await;
        });
        let req = hyper::Request::builder()
            .method(method)
            .uri(path)
            .header(hyper::header::HOST, addr.to_string())
            .header(hyper::header::CONTENT_TYPE, "application/json")
            .body(body)
            .map_err(|e| SendError::Connect(e.to_string()))?;
        let res = sender.send_request(req).await.map_err(|e| SendError::Connect(e.to_string()))?;
        let status = res.status().as_u16();
        let body = http_body_util::Limited::new(res.into_body(), 4 << 20)
            .collect()
            .await
            .map(|c| c.to_bytes())
            .unwrap_or_default();
        Ok(Reply { status, body, seen: seen.lock().unwrap().clone() })
    };
    tokio::time::timeout(timeout, fut).await.map_err(|_| SendError::Connect("tiempo agotado".into()))?
}

/// Se registra en `addr` y devuelve el dispositivo con su huella comprobada por TLS.
pub async fn register(addr: SocketAddr, ours: &DeviceInfo, timeout: Duration) -> Result<Device, SendError> {
    let body = Full::new(Bytes::from(serde_json::to_vec(ours).unwrap()));
    let r = request(addr, None, "POST", &format!("{BASE}/register"), body, timeout).await?;
    if r.status != 200 {
        return Err(SendError::Status(r.status));
    }
    let info: DeviceInfo = serde_json::from_slice(&r.body).map_err(|e| SendError::Connect(e.to_string()))?;
    Ok(Device {
        alias: info.alias,
        device_model: info.device_model,
        device_type: info.device_type,
        ip: addr.ip(),
        port: addr.port(),
        fingerprint: r.seen.fingerprint.unwrap_or_default(),
        verified: true,
        https: true,
    })
}

/// Huella real del servidor en `addr` (para comprobar la que anuncia un dispositivo).
pub async fn probe_fingerprint(addr: SocketAddr) -> Option<String> {
    request(addr, None, "GET", &format!("{BASE}/info"), Empty::<Bytes>::new(), Duration::from_secs(3)).await.ok()?.seen.fingerprint
}

/// Cuerpo que lee un archivo a trozos e informa de cuántos bytes lleva.
struct FileBody {
    file: tokio::fs::File,
    buf: Vec<u8>,
    len: u64,
    sent: u64,
    progress: Arc<dyn Fn(u64) + Send + Sync>,
    cancel: CancellationToken,
}

impl Body for FileBody {
    type Data = Bytes;
    type Error = std::io::Error;

    fn poll_frame(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Result<Frame<Bytes>, std::io::Error>>> {
        if self.cancel.is_cancelled() {
            return Poll::Ready(Some(Err(std::io::Error::other("cancelado"))));
        }
        let this = &mut *self;
        let mut rb = ReadBuf::new(&mut this.buf);
        match Pin::new(&mut this.file).poll_read(cx, &mut rb) {
            Poll::Pending => Poll::Pending,
            Poll::Ready(Err(e)) => Poll::Ready(Some(Err(e))),
            Poll::Ready(Ok(())) => {
                let n = rb.filled().len();
                if n == 0 {
                    return Poll::Ready(None);
                }
                let chunk = Bytes::copy_from_slice(rb.filled());
                this.sent += n as u64;
                (this.progress)(n as u64);
                Poll::Ready(Some(Ok(Frame::data(chunk))))
            }
        }
    }

    fn size_hint(&self) -> hyper::body::SizeHint {
        hyper::body::SizeHint::with_exact(self.len - self.sent.min(self.len))
    }
}

pub async fn sha256_file(path: &std::path::Path) -> std::io::Result<String> {
    let p = path.to_path_buf();
    tokio::task::spawn_blocking(move || crate::manifest::sha256_file(&p)).await.map_err(std::io::Error::other)?
}

#[derive(Debug, PartialEq)]
pub enum SendOutcome {
    /// Archivos aceptados y enviados.
    Sent(usize),
    /// El receptor no necesitaba ningún archivo.
    NothingNeeded,
}

/// Envía `files` a `device`. `on_progress(enviados, total)` en bytes.
pub async fn send(
    device: &Device,
    ours: &DeviceInfo,
    files: Vec<PathBuf>,
    cancel: CancellationToken,
    on_progress: Arc<dyn Fn(u64, u64) + Send + Sync>,
) -> Result<SendOutcome, SendError> {
    let addr = SocketAddr::new(device.ip, device.port);
    let expected = Some(device.fingerprint.as_str()).filter(|f| !f.is_empty());
    let mut metas = std::collections::BTreeMap::new();
    let mut paths = std::collections::HashMap::new();
    for (i, p) in files.iter().enumerate() {
        let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "archivo".into());
        let size = tokio::fs::metadata(p).await?.len();
        let id = format!("f{i}-{}", crate::pdf::engine::random_hex(6));
        metas.insert(id.clone(), FileMeta { id: id.clone(), file_type: mime_for(&name).into(), file_name: name, size, sha256: Some(sha256_file(p).await?), preview: None, metadata: None });
        paths.insert(id, p.clone());
    }
    let total: u64 = metas.values().map(|m| m.size).sum();
    let body = Full::new(Bytes::from(serde_json::to_vec(&PrepareUploadRequest { info: ours.clone(), files: metas.clone() }).unwrap()));
    // El otro dispositivo tiene que aceptar a mano: se espera hasta 5 minutos.
    let prep_path = format!("{BASE}/prepare-upload");
    let prep = tokio::select! {
        r = request(addr, expected, "POST", &prep_path, body, Duration::from_secs(300)) => r?,
        _ = cancel.cancelled() => return Err(SendError::Cancelled),
    };
    match prep.status {
        200 => {}
        204 => return Ok(SendOutcome::NothingNeeded),
        401 => return Err(SendError::PinRequired),
        403 => return Err(SendError::Rejected),
        409 => return Err(SendError::Busy),
        s => return Err(SendError::Status(s)),
    }
    let resp: PrepareUploadResponse = serde_json::from_slice(&prep.body).map_err(|e| SendError::Connect(e.to_string()))?;
    let done = Arc::new(std::sync::atomic::AtomicU64::new(0));
    let accepted_total: u64 = resp.files.keys().filter_map(|id| metas.get(id)).map(|m| m.size).sum();
    let mut count = 0;
    for (file_id, token) in &resp.files {
        let Some(path) = paths.get(file_id) else { continue };
        let meta = &metas[file_id];
        let d = done.clone();
        let cb = on_progress.clone();
        let body = FileBody {
            file: tokio::fs::File::open(path).await?,
            buf: vec![0u8; 256 * 1024],
            len: meta.size,
            sent: 0,
            progress: Arc::new(move |n| {
                let now = d.fetch_add(n, std::sync::atomic::Ordering::SeqCst) + n;
                cb(now, accepted_total.max(1));
            }),
            cancel: cancel.clone(),
        };
        let q = format!("{BASE}/upload?sessionId={}&fileId={}&token={}", enc(&resp.session_id), enc(file_id), enc(token));
        let r = request(addr, expected, "POST", &q, body, Duration::from_secs(24 * 3600)).await;
        if cancel.is_cancelled() {
            let _ = request(addr, expected, "POST", &format!("{BASE}/cancel?sessionId={}", enc(&resp.session_id)), Empty::<Bytes>::new(), Duration::from_secs(5)).await;
            return Err(SendError::Cancelled);
        }
        let r = r?;
        if r.status != 200 {
            return Err(SendError::Status(r.status));
        }
        count += 1;
    }
    let _ = total;
    Ok(SendOutcome::Sent(count))
}

/// Codificación de parámetros de URL.
pub fn enc(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}
