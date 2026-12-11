//! Ida y vuelta LocalSend entre nuestro cliente y nuestro servidor, por loopback.
use bytes::Bytes;
use http_body_util::Full;
use local_toolbox_lib::send::client::{self, Device, SendOutcome};
use local_toolbox_lib::send::identity::Identity;
use local_toolbox_lib::send::protocol::{DeviceInfo, FileMeta, PrepareUploadRequest, PrepareUploadResponse, BASE};
use local_toolbox_lib::send::server::{Approver, Decision, IncomingRequest, Server};
use local_toolbox_lib::send::SendError;
use sha2::{Digest, Sha256};
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;

#[derive(Clone, Copy)]
enum Policy {
    Accept,
    Reject,
    Never,
    Delay(u64),
}

struct TestApprover {
    policy: Policy,
    dir: PathBuf,
    asked: Mutex<Vec<IncomingRequest>>,
    /// Entradas que había en la carpeta de destino al preguntar.
    entries_at_ask: Mutex<Vec<usize>>,
    pending: Mutex<Vec<oneshot::Sender<Decision>>>,
    received: Mutex<Vec<PathBuf>>,
    known: Option<String>,
}

fn entries(dir: &Path) -> usize {
    std::fs::read_dir(dir).map(|r| r.count()).unwrap_or(0)
}

impl Approver for TestApprover {
    fn ask(&self, req: IncomingRequest) -> oneshot::Receiver<Decision> {
        let (tx, rx) = oneshot::channel();
        self.entries_at_ask.lock().unwrap().push(entries(&self.dir));
        let accept = Decision::Accept { file_ids: req.files.iter().map(|f| f.id.clone()).collect(), dir: self.dir.clone() };
        self.asked.lock().unwrap().push(req);
        match self.policy {
            Policy::Accept => {
                let _ = tx.send(accept);
            }
            Policy::Reject => {
                let _ = tx.send(Decision::Reject);
            }
            Policy::Never => self.pending.lock().unwrap().push(tx),
            Policy::Delay(ms) => {
                tokio::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(ms)).await;
                    let _ = tx.send(accept);
                });
            }
        }
        rx
    }
    fn received(&self, path: PathBuf) {
        self.received.lock().unwrap().push(path);
    }
    fn known_fingerprint(&self, _alias: &str) -> Option<String> {
        self.known.clone()
    }
}

struct Rig {
    server: Server,
    approver: Arc<TestApprover>,
    device: Device,
    ours: DeviceInfo,
    _tmp: tempfile::TempDir,
    root: PathBuf,
    inbox: PathBuf,
}

async fn rig_with(policy: Policy, timeout: Duration, known: Option<String>) -> Rig {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().to_path_buf();
    let inbox = root.join("inbox");
    let approver = Arc::new(TestApprover {
        policy,
        dir: inbox.clone(),
        asked: Default::default(),
        entries_at_ask: Default::default(),
        pending: Default::default(),
        received: Default::default(),
        known,
    });
    let server_id = Arc::new(Identity::generate().unwrap());
    let info = DeviceInfo {
        alias: "PC".into(),
        version: "2.1".into(),
        device_model: Some("Windows".into()),
        device_type: Some("desktop".into()),
        fingerprint: server_id.fingerprint().into(),
        port: Some(0),
        protocol: Some("https".into()),
        download: false,
    };
    let server = Server::start_with_timeout(server_id.clone(), info, approver.clone(), "127.0.0.1:0".parse().unwrap(), timeout).await.unwrap();
    let client_id = Identity::generate().unwrap();
    let ours = DeviceInfo {
        alias: "Emisor".into(),
        version: "2.1".into(),
        device_model: None,
        device_type: Some("desktop".into()),
        fingerprint: client_id.fingerprint().into(),
        // Puerto cerrado: el servidor no podrá comprobar nuestra huella.
        port: Some(9),
        protocol: Some("https".into()),
        download: false,
    };
    let device = Device {
        alias: "PC".into(),
        device_model: None,
        device_type: None,
        ip: server.addr.ip(),
        port: server.addr.port(),
        fingerprint: server_id.fingerprint().into(),
        verified: true,
        https: true,
    };
    Rig { server, approver, device, ours, _tmp: tmp, root, inbox }
}

async fn rig(policy: Policy) -> Rig {
    rig_with(policy, Duration::from_secs(60), None).await
}

fn write(dir: &Path, name: &str, data: &[u8]) -> PathBuf {
    let p = dir.join(name);
    std::fs::write(&p, data).unwrap();
    p
}

fn noop() -> Arc<dyn Fn(u64, u64) + Send + Sync> {
    Arc::new(|_, _| {})
}

fn sha(data: &[u8]) -> String {
    hex::encode(Sha256::digest(data))
}

fn meta(id: &str, name: &str, data: &[u8]) -> FileMeta {
    FileMeta { id: id.into(), file_name: name.into(), size: data.len() as u64, file_type: "image/jpeg".into(), sha256: Some(sha(data)), preview: None, metadata: None }
}

async fn prepare(r: &Rig, files: Vec<FileMeta>) -> client::Reply {
    let req = PrepareUploadRequest { info: r.ours.clone(), files: files.into_iter().map(|f| (f.id.clone(), f)).collect() };
    let body = Full::new(Bytes::from(serde_json::to_vec(&req).unwrap()));
    client::request(r.server.addr, None, "POST", &format!("{BASE}/prepare-upload"), body, Duration::from_secs(90)).await.unwrap()
}

async fn upload_from(local: Option<std::net::IpAddr>, addr: SocketAddr, sid: &str, fid: &str, token: &str, data: Vec<u8>) -> Result<u16, SendError> {
    let q = format!("{BASE}/upload?sessionId={}&fileId={}&token={}", client::enc(sid), client::enc(fid), client::enc(token));
    client::request_from(local, addr, None, "POST", &q, Full::new(Bytes::from(data)), Duration::from_secs(30)).await.map(|r| r.status)
}

#[tokio::test(flavor = "multi_thread")]
async fn full_roundtrip_between_our_client_and_server() {
    let r = rig(Policy::Accept).await;
    let a = write(&r.root, "foto.jpg", &[7u8; 300_000]);
    let b = write(&r.root, "notas.txt", b"hola");
    let last = Arc::new(Mutex::new((0, 0)));
    let l2 = last.clone();
    let out = client::send(&r.device, &r.ours, vec![a, b], CancellationToken::new(), Arc::new(move |d, t| *l2.lock().unwrap() = (d, t))).await.unwrap();
    assert_eq!(out, SendOutcome::Sent(2));
    assert_eq!(std::fs::read(r.inbox.join("foto.jpg")).unwrap(), vec![7u8; 300_000]);
    assert_eq!(std::fs::read(r.inbox.join("notas.txt")).unwrap(), b"hola");
    assert_eq!(*last.lock().unwrap(), (300_004, 300_004));
    {
        let asked = r.approver.asked.lock().unwrap();
        assert_eq!(asked[0].alias, "Emisor");
        assert_eq!(asked[0].total, 300_004);
        assert!(!asked[0].verified, "sin servidor del emisor la huella no se puede comprobar");
    }
    assert_eq!(r.approver.received.lock().unwrap().len(), 2);
    // Un segundo envío con el mismo nombre no pisa el primero.
    let c = write(&r.root, "notas.txt", b"otra");
    client::send(&r.device, &r.ours, vec![c], CancellationToken::new(), noop()).await.unwrap();
    assert_eq!(std::fs::read(r.inbox.join("notas.txt")).unwrap(), b"hola");
    assert_eq!(entries(&r.inbox), 3);
}

#[tokio::test(flavor = "multi_thread")]
async fn nothing_is_written_before_accepting() {
    let r = rig(Policy::Delay(400)).await;
    let a = write(&r.root, "a.jpg", b"abc");
    client::send(&r.device, &r.ours, vec![a], CancellationToken::new(), noop()).await.unwrap();
    assert_eq!(*r.approver.entries_at_ask.lock().unwrap(), vec![0]);
    let r = rig(Policy::Reject).await;
    let a = write(&r.root, "a.jpg", b"abc");
    let e = client::send(&r.device, &r.ours, vec![a], CancellationToken::new(), noop()).await.unwrap_err();
    assert!(matches!(e, SendError::Rejected));
    assert_eq!(e.to_string(), "El dispositivo ha rechazado el envío.");
    assert_eq!(entries(&r.inbox), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn wrong_fingerprint_aborts_before_sending_anything() {
    let mut r = rig(Policy::Accept).await;
    r.device.fingerprint = "0".repeat(64);
    let a = write(&r.root, "a.jpg", b"abc");
    let e = client::send(&r.device, &r.ours, vec![a], CancellationToken::new(), noop()).await.unwrap_err();
    assert!(matches!(e, SendError::FingerprintMismatch), "{e:?}");
    assert!(r.approver.asked.lock().unwrap().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn wrong_token_or_other_ip_is_forbidden() {
    let r = rig(Policy::Accept).await;
    let data = b"contenido".to_vec();
    let rep = prepare(&r, vec![meta("x", "x.jpg", &data)]).await;
    assert_eq!(rep.status, 200);
    let p: PrepareUploadResponse = serde_json::from_slice(&rep.body).unwrap();
    let token = &p.files["x"];
    assert_eq!(upload_from(None, r.server.addr, &p.session_id, "x", "malo", data.clone()).await.unwrap(), 403);
    let other = Some("127.0.0.2".parse().unwrap());
    assert_eq!(upload_from(other, r.server.addr, &p.session_id, "x", token, data.clone()).await.unwrap(), 403);
    assert_eq!(entries(&r.inbox), 0);
    assert_eq!(upload_from(None, r.server.addr, &p.session_id, "x", token, data.clone()).await.unwrap(), 200);
    // El mismo token no sirve dos veces.
    assert_ne!(upload_from(None, r.server.addr, &p.session_id, "x", token, data).await.unwrap(), 200);
}

#[tokio::test(flavor = "multi_thread")]
async fn second_session_gets_409() {
    let r = rig(Policy::Accept).await;
    assert_eq!(prepare(&r, vec![meta("a", "a.jpg", b"1")]).await.status, 200);
    assert_eq!(prepare(&r, vec![meta("b", "b.jpg", b"2")]).await.status, 409);
    // También mientras se está preguntando al usuario.
    let r = Arc::new(rig(Policy::Delay(800)).await);
    let r2 = r.clone();
    let first = tokio::spawn(async move { prepare(&r2, vec![meta("a", "a.jpg", b"1")]).await.status });
    tokio::time::sleep(Duration::from_millis(250)).await;
    assert_eq!(prepare(&r, vec![meta("b", "b.jpg", b"2")]).await.status, 409);
    assert_eq!(first.await.unwrap(), 200);
}

#[tokio::test(flavor = "multi_thread")]
async fn checksum_mismatch_is_422_and_the_file_is_deleted() {
    let r = rig(Policy::Accept).await;
    let mut m = meta("x", "x.jpg", b"original");
    m.sha256 = Some(sha(b"otra cosa"));
    let p: PrepareUploadResponse = serde_json::from_slice(&prepare(&r, vec![m]).await.body).unwrap();
    assert_eq!(upload_from(None, r.server.addr, &p.session_id, "x", &p.files["x"], b"original".to_vec()).await.unwrap(), 422);
    assert_eq!(entries(&r.inbox), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn more_bytes_than_announced_is_cut() {
    let r = rig(Policy::Accept).await;
    let p: PrepareUploadResponse = serde_json::from_slice(&prepare(&r, vec![meta("x", "x.jpg", b"1234")]).await.body).unwrap();
    let res = upload_from(None, r.server.addr, &p.session_id, "x", &p.files["x"], vec![1u8; 2_000_000]).await;
    assert!(!matches!(res, Ok(200)), "{res:?}");
    assert_eq!(entries(&r.inbox), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn malicious_name_stays_inside_the_folder() {
    let r = rig(Policy::Accept).await;
    let data = b"MZ".to_vec();
    let p: PrepareUploadResponse = serde_json::from_slice(&prepare(&r, vec![meta("x", r"..\..\evil.exe", &data)]).await.body).unwrap();
    assert_eq!(upload_from(None, r.server.addr, &p.session_id, "x", &p.files["x"], data).await.unwrap(), 200);
    assert!(r.inbox.join("evil.exe").exists());
    assert!(!r.root.join("evil.exe").exists());
    assert_eq!(r.approver.asked.lock().unwrap()[0].files[0].name, "evil.exe");
}

#[tokio::test(flavor = "multi_thread")]
async fn no_answer_means_rejected() {
    let r = rig_with(Policy::Never, Duration::from_secs(1), None).await;
    let t = Instant::now();
    assert_eq!(prepare(&r, vec![meta("a", "a.jpg", b"1")]).await.status, 403);
    assert!(t.elapsed() < Duration::from_secs(5));
    // Y el servidor queda libre para el siguiente.
    assert_eq!(prepare(&r, vec![meta("a", "a.jpg", b"1")]).await.status, 403);
}

#[tokio::test(flavor = "multi_thread")]
async fn changed_fingerprint_is_flagged() {
    let r = rig_with(Policy::Reject, Duration::from_secs(60), Some("f".repeat(64))).await;
    prepare(&r, vec![meta("a", "a.jpg", b"1")]).await;
    assert!(r.approver.asked.lock().unwrap()[0].fingerprint_changed);
}

#[tokio::test(flavor = "multi_thread")]
async fn cancelling_calls_cancel_and_leaves_nothing() {
    let r = rig(Policy::Accept).await;
    let big = write(&r.root, "grande.mov", &vec![3u8; 48 << 20]);
    let cancel = CancellationToken::new();
    let c2 = cancel.clone();
    let e = client::send(&r.device, &r.ours, vec![big], cancel, Arc::new(move |d, _| if d > 1 << 20 { c2.cancel() })).await.unwrap_err();
    assert!(matches!(e, SendError::Cancelled), "{e:?}");
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(entries(&r.inbox), 0, "no queda ni el .part");
    // /cancel liberó la sesión.
    assert_eq!(prepare(&r, vec![meta("a", "a.jpg", b"1")]).await.status, 200);
}

#[tokio::test(flavor = "multi_thread")]
async fn register_returns_the_verified_device() {
    let r = rig(Policy::Reject).await;
    let d = client::register(r.server.addr, &r.ours, Duration::from_secs(5)).await.unwrap();
    assert_eq!(d.alias, "PC");
    assert_eq!(d.fingerprint, r.device.fingerprint);
    assert!(d.verified);
}
