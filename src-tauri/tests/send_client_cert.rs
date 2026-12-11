//! Con certificado de cliente, el receptor conoce la huella del emisor sin conectar de vuelta.
//! Va en su propio binario porque la identidad de cliente es global del proceso.
use local_toolbox_lib::send::client;
use local_toolbox_lib::send::identity::Identity;
use local_toolbox_lib::send::protocol::DeviceInfo;
use local_toolbox_lib::send::server::{Approver, Decision, IncomingRequest, Server};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;

struct Reject(Mutex<Vec<IncomingRequest>>);

impl Approver for Reject {
    fn ask(&self, req: IncomingRequest) -> oneshot::Receiver<Decision> {
        let (tx, rx) = oneshot::channel();
        self.0.lock().unwrap().push(req);
        let _ = tx.send(Decision::Reject);
        rx
    }
}

fn info(alias: &str, fp: &str) -> DeviceInfo {
    DeviceInfo { alias: alias.into(), version: "2.1".into(), device_model: None, device_type: None, fingerprint: fp.into(), port: Some(9), protocol: Some("https".into()), download: false }
}

#[tokio::test(flavor = "multi_thread")]
async fn client_certificate_proves_the_sender_fingerprint() {
    let server_id = Arc::new(Identity::generate().unwrap());
    let approver = Arc::new(Reject(Mutex::new(vec![])));
    let server = Server::start(server_id.clone(), info("PC", server_id.fingerprint()), approver.clone(), "127.0.0.1:0".parse().unwrap()).await.unwrap();
    let sender = Arc::new(Identity::generate().unwrap());
    local_toolbox_lib::send::tls::set_client_identity(sender.clone());
    // Anuncia una huella falsa: cuenta la del certificado.
    let ours = info("Emisor", &"0".repeat(64));
    let device = client::register(server.addr, &ours, Duration::from_secs(5)).await.unwrap();
    let file = tempfile::NamedTempFile::new().unwrap();
    std::fs::write(file.path(), b"x").unwrap();
    let _ = client::send(&device, &ours, vec![file.path().to_path_buf()], CancellationToken::new(), Arc::new(|_, _| {})).await;
    let asked = approver.0.lock().unwrap();
    assert!(asked[0].verified);
    assert_eq!(asked[0].fingerprint, sender.fingerprint());
}
