//! Enviar dentro de la app: arranca el servidor y el descubrimiento solo mientras la pestaña
//! está abierta o "recibir siempre" está activado, y pasa las solicitudes entrantes a la interfaz.
use super::client::Device;
use super::discovery::{Discovery, Devices};
use super::identity::Identity;
use super::protocol::{DeviceInfo, PORT, VERSION};
use super::server::{Approver, Decision, IncomingRequest, Server};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tokio::sync::oneshot;

/// Eventos hacia la interfaz.
pub trait Events: Send + Sync {
    fn devices(&self, devices: Vec<Device>);
    fn incoming(&self, req: &IncomingRequest);
    fn received(&self, path: &Path);
}

/// Huellas de los dispositivos aceptados antes, por alias.
pub struct Known {
    file: PathBuf,
    map: Mutex<HashMap<String, String>>,
}

impl Known {
    pub fn load(file: PathBuf) -> Known {
        let map = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        Known { file, map: Mutex::new(map) }
    }

    pub fn get(&self, alias: &str) -> Option<String> {
        self.map.lock().unwrap().get(alias).cloned()
    }

    pub fn remember(&self, alias: &str, fingerprint: &str) {
        let mut m = self.map.lock().unwrap();
        m.insert(alias.to_string(), fingerprint.to_string());
        if let Some(d) = self.file.parent() {
            let _ = std::fs::create_dir_all(d);
        }
        let _ = std::fs::write(&self.file, serde_json::to_vec_pretty(&*m).unwrap_or_default());
    }
}

struct AppApprover {
    events: Arc<dyn Events>,
    devices: Devices,
    known: Arc<Known>,
    pending: Mutex<HashMap<u64, (IncomingRequest, oneshot::Sender<Decision>)>>,
}

impl Approver for AppApprover {
    fn ask(&self, req: IncomingRequest) -> oneshot::Receiver<Decision> {
        let (tx, rx) = oneshot::channel();
        // Las solicitudes caducadas se descartan aquí.
        self.pending.lock().unwrap().retain(|_, (_, s)| !s.is_closed());
        self.events.incoming(&req);
        self.pending.lock().unwrap().insert(req.id, (req, tx));
        rx
    }
    fn received(&self, path: PathBuf) {
        self.events.received(&path);
    }
    fn device_seen(&self, device: Device) {
        if self.devices.upsert(device) {
            self.events.devices(self.devices.list());
        }
    }
    fn known_fingerprint(&self, alias: &str) -> Option<String> {
        self.known.get(alias)
    }
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SendStatus {
    pub running: bool,
    pub alias: String,
    pub fingerprint: String,
    /// Motivo si no se puede recibir (por ejemplo, el puerto está ocupado).
    pub receive_error: Option<String>,
    pub multicast: bool,
    pub devices: Vec<Device>,
}

struct Running {
    server: Option<Server>,
    discovery: Discovery,
    receive_error: Option<String>,
}

pub struct SendService {
    identity: Arc<Identity>,
    pub devices: Devices,
    known: Arc<Known>,
    approver: Arc<AppApprover>,
    events: Arc<dyn Events>,
    alias: Mutex<String>,
    running: tokio::sync::Mutex<Option<Running>>,
    tab_open: Mutex<bool>,
    always: Mutex<bool>,
}

impl SendService {
    pub fn new(root: &Path, alias: String, always: bool, events: Arc<dyn Events>) -> Result<SendService, super::SendError> {
        let identity = Arc::new(Identity::load_or_create(&root.join("send").join("identity.json"))?);
        // Se presenta como certificado de cliente: el receptor conoce así nuestra huella.
        super::tls::set_client_identity(identity.clone());
        let devices = Devices::default();
        let known = Arc::new(Known::load(root.join("send").join("known.json")));
        let approver = Arc::new(AppApprover { events: events.clone(), devices: devices.clone(), known: known.clone(), pending: Default::default() });
        Ok(SendService {
            identity,
            devices,
            known,
            approver,
            events,
            alias: Mutex::new(alias),
            running: Default::default(),
            tab_open: Mutex::new(false),
            always: Mutex::new(always),
        })
    }

    pub fn info(&self) -> DeviceInfo {
        DeviceInfo {
            alias: self.alias.lock().unwrap().clone(),
            version: VERSION.into(),
            device_model: Some("Windows".into()),
            device_type: Some("desktop".into()),
            fingerprint: self.identity.fingerprint().into(),
            port: Some(PORT),
            protocol: Some("https".into()),
            download: false,
        }
    }

    pub fn known_fingerprint(&self, alias: &str) -> Option<String> {
        self.known.get(alias)
    }

    /// Se llama al abrir o cerrar la pestaña y al cambiar "recibir siempre".
    pub async fn set_active(&self, tab_open: Option<bool>, always: Option<bool>) {
        if let Some(t) = tab_open {
            *self.tab_open.lock().unwrap() = t;
        }
        if let Some(a) = always {
            *self.always.lock().unwrap() = a;
        }
        let want = *self.tab_open.lock().unwrap() || *self.always.lock().unwrap();
        let mut r = self.running.lock().await;
        if want && r.is_none() {
            *r = Some(self.start().await);
        } else if !want {
            if let Some(run) = r.take() {
                if let Some(s) = &run.server {
                    s.stop();
                }
                run.discovery.stop();
            }
            self.devices.clear();
        } else if let (Some(run), Some(true)) = (r.as_ref(), tab_open) {
            // Al volver a la pestaña se anuncia de nuevo.
            run.discovery.announce();
        }
    }

    async fn start(&self) -> Running {
        let bind: SocketAddr = (std::net::Ipv4Addr::UNSPECIFIED, PORT).into();
        let (server, receive_error) = match Server::start(self.identity.clone(), self.info(), self.approver.clone(), bind).await {
            Ok(s) => (Some(s), None),
            Err(e) => (
                None,
                Some(format!("No se puede recibir: el puerto {PORT} está ocupado (¿está abierta la app LocalSend en este PC?). Enviar sí funciona. Detalle: {e}")),
            ),
        };
        let (events, devices) = (self.events.clone(), self.devices.clone());
        let discovery = Discovery::start(self.info(), self.devices.clone(), Arc::new(move || events.devices(devices.list())));
        Running { server, discovery, receive_error }
    }

    pub async fn status(&self) -> SendStatus {
        let r = self.running.lock().await;
        SendStatus {
            running: r.is_some(),
            alias: self.alias.lock().unwrap().clone(),
            fingerprint: self.identity.fingerprint().into(),
            receive_error: r.as_ref().and_then(|x| x.receive_error.clone()),
            multicast: r.as_ref().is_some_and(|x| x.discovery.multicast_ok()),
            devices: self.devices.list(),
        }
    }

    pub async fn set_alias(&self, alias: &str) {
        *self.alias.lock().unwrap() = alias.to_string();
        if let Some(r) = self.running.lock().await.as_ref() {
            r.discovery.set_alias(alias);
            if let Some(s) = &r.server {
                s.set_alias(alias);
            }
        }
    }

    /// Barre la subred. No retiene el servicio mientras dura.
    pub async fn scan(&self) {
        let parts = self.running.lock().await.as_ref().map(|r| r.discovery.scanner());
        if let Some((me, devices, cb, stop)) = parts {
            super::discovery::scan(me, devices, cb, stop).await;
        }
    }

    pub async fn add_ip(&self, text: &str) -> Result<Device, String> {
        let addr: SocketAddr = text
            .trim()
            .parse()
            .or_else(|_| text.trim().parse::<std::net::IpAddr>().map(|ip| SocketAddr::new(ip, PORT)))
            .map_err(|_| "Escribe una IP como 192.168.1.40 (o 192.168.1.40:53317).".to_string())?;
        let r = self.running.lock().await;
        let Some(run) = r.as_ref() else { return Err("Abre la pestaña Enviar.".into()) };
        let d = run.discovery.add_manual(addr).await.map_err(|e| e.to_string())?;
        self.events.devices(self.devices.list());
        Ok(d)
    }

    /// Respuesta del usuario a una solicitud entrante.
    pub fn answer(&self, id: u64, accept: bool, file_ids: Vec<String>, dir: PathBuf) -> Result<(), String> {
        let Some((req, tx)) = self.approver.pending.lock().unwrap().remove(&id) else {
            return Err("La solicitud ha caducado: el otro dispositivo tendrá que enviarla de nuevo.".into());
        };
        let decision = if accept && !file_ids.is_empty() {
            self.known.remember(&req.alias, &req.fingerprint);
            Decision::Accept { file_ids, dir }
        } else {
            Decision::Reject
        };
        tx.send(decision).map_err(|_| "La solicitud ha caducado: el otro dispositivo tendrá que enviarla de nuevo.".to_string())
    }

    pub fn remember(&self, alias: &str, fingerprint: &str) {
        self.known.remember(alias, fingerprint);
    }

    pub async fn shutdown(&self) {
        self.set_active(Some(false), Some(false)).await;
    }
}
