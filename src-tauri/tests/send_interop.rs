//! Interoperabilidad con el LocalSend-CLI oficial 1.19.0 (solo desarrollo).
//! Se ejecuta con LT_LOCALSEND_CLI=<ruta a LocalSend-CLI-1.19.0-windows-x86-64.exe>; sin esa
//! variable las pruebas no hacen nada. Usa los puertos 53317 (nuestro) y 53318 (el CLI).
use local_toolbox_lib::send::client;
use local_toolbox_lib::send::identity::Identity;
use local_toolbox_lib::send::protocol::DeviceInfo;
use local_toolbox_lib::send::server::{Approver, Decision, IncomingRequest, Server};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;

fn cli() -> Option<PathBuf> {
    std::env::var_os("LT_LOCALSEND_CLI").map(PathBuf::from)
}

struct Accept(PathBuf, Mutex<Vec<IncomingRequest>>);

impl Approver for Accept {
    fn ask(&self, req: IncomingRequest) -> oneshot::Receiver<Decision> {
        let (tx, rx) = oneshot::channel();
        let _ = tx.send(Decision::Accept { file_ids: req.files.iter().map(|f| f.id.clone()).collect(), dir: self.0.clone() });
        self.1.lock().unwrap().push(req);
        rx
    }
}

fn info(id: &Identity) -> DeviceInfo {
    DeviceInfo {
        alias: "Local Toolbox (prueba)".into(),
        version: "2.1".into(),
        device_model: Some("Windows".into()),
        device_type: Some("desktop".into()),
        fingerprint: id.fingerprint().into(),
        port: Some(53317),
        protocol: Some("https".into()),
        download: false,
    }
}

struct Kill(Child);
impl Drop for Kill {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn cli_cmd(exe: &PathBuf, cfg: &std::path::Path) -> Command {
    let mut c = Command::new(exe);
    // Configuración aislada: no toca la del usuario.
    c.env("XDG_CONFIG_HOME", cfg).env("APPDATA", cfg).arg("--alias").arg("CLI de prueba").arg("--port").arg("53318");
    c
}

#[tokio::test(flavor = "multi_thread")]
async fn official_cli_sends_to_us() {
    let Some(exe) = cli() else { return };
    let tmp = tempfile::tempdir().unwrap();
    let inbox = tmp.path().join("inbox");
    let id = Arc::new(Identity::generate().unwrap());
    let approver = Arc::new(Accept(inbox.clone(), Mutex::new(vec![])));
    let _server = Server::start(id.clone(), info(&id), approver.clone(), "0.0.0.0:53317".parse().unwrap()).await.unwrap();
    let file = tmp.path().join("desde el CLI.txt");
    std::fs::write(&file, "hola desde LocalSend").unwrap();
    let out_dir = tmp.path().join("cli-out");
    let mut cmd = cli_cmd(&exe, tmp.path());
    cmd.arg("--destination").arg(&out_dir).arg("send").arg(&file).arg("--to").arg("127.0.0.1");
    let out = tokio::task::spawn_blocking(move || cmd.stdin(Stdio::null()).output()).await.unwrap().unwrap();
    let log = format!("{}\n{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
    assert_eq!(std::fs::read_to_string(inbox.join("desde el CLI.txt")).ok().as_deref(), Some("hola desde LocalSend"), "{log}");
    let asked = approver.1.lock().unwrap();
    assert_eq!(asked[0].alias, "CLI de prueba");
    assert!(asked[0].verified, "la huella del CLI debe quedar comprobada por su certificado de cliente");
}

#[tokio::test(flavor = "multi_thread")]
async fn we_send_to_the_official_cli() {
    let Some(exe) = cli() else { return };
    let tmp = tempfile::tempdir().unwrap();
    let out_dir = tmp.path().join("cli-out");
    std::fs::create_dir_all(&out_dir).unwrap();
    let mut cmd = cli_cmd(&exe, tmp.path());
    cmd.arg("--destination").arg(&out_dir).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    let mut child = Kill(cmd.spawn().unwrap());
    // El CLI solo lee Y/N desde una consola real, así que se comprueba hasta que pregunta.
    let out = Arc::new(Mutex::new(String::new()));
    let (mut so, o2) = (child.0.stdout.take().unwrap(), out.clone());
    std::thread::spawn(move || {
        use std::io::Read;
        let mut buf = [0u8; 4096];
        while let Ok(n) = so.read(&mut buf) {
            if n == 0 {
                break;
            }
            o2.lock().unwrap().push_str(&String::from_utf8_lossy(&buf[..n]));
        }
    });
    let id = Arc::new(Identity::generate().unwrap());
    local_toolbox_lib::send::tls::set_client_identity(id.clone());
    let ours = info(&id);
    // El CLI solo escucha en las IP de la red local, no en loopback.
    let lan = local_toolbox_lib::send::discovery::private_interfaces().into_iter().next().expect("sin red privada");
    let addr = std::net::SocketAddr::new(lan.into(), 53318);
    let mut device = None;
    for _ in 0..20 {
        match client::register(addr, &ours, Duration::from_secs(2)).await {
            Ok(d) => {
                device = Some(d);
                break;
            }
            Err(e) => eprintln!("register {addr}: {e}"),
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    let device = device.expect("el CLI no responde a /register");
    assert!(device.verified && device.fingerprint.len() == 64);
    let file = tmp.path().join("para el CLI.txt");
    std::fs::write(&file, "hola desde Local Toolbox").unwrap();
    let cancel = CancellationToken::new();
    let (d2, o3, c2) = (device.clone(), ours.clone(), cancel.clone());
    let sending = tokio::spawn(async move { client::send(&d2, &o3, vec![file], c2, Arc::new(|_, _| {})).await });
    let mut asked = false;
    for _ in 0..40 {
        tokio::time::sleep(Duration::from_millis(500)).await;
        let o = out.lock().unwrap().clone();
        if o.contains("Local Toolbox (prueba)") && o.contains("para el CLI.txt") && o.contains("Accept?") {
            asked = true;
            break;
        }
    }
    cancel.cancel();
    sending.abort();
    let _ = child.0.kill();
    assert!(asked, "el CLI no ha mostrado la solicitud:\n{}", out.lock().unwrap());
    // Nada se escribe antes de aceptar en el CLI.
    assert!(!out_dir.join("para el CLI.txt").exists());
}
