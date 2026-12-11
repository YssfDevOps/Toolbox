//! Descubrimiento LocalSend: multicast UDP en las interfaces privadas, con un barrido HTTPS de
//! la subred como alternativa y la opción de escribir la IP a mano.
use super::client::{probe_fingerprint, register, Device};
use super::protocol::{Announcement, DeviceInfo, MULTICAST, PORT};
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, SocketAddrV4};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio_util::sync::CancellationToken;

/// Qué hacer con un paquete recibido.
#[derive(Debug, PartialEq)]
pub enum Action {
    Ignore,
    /// Anotar el dispositivo; `respond` si pedía respuesta (`announce: true`).
    Seen { info: DeviceInfo, addr: SocketAddr, respond: bool },
}

pub fn handle_packet(own_fingerprint: &str, data: &[u8], from: SocketAddr) -> Action {
    let Ok(a) = serde_json::from_slice::<Announcement>(data) else { return Action::Ignore };
    if a.info.fingerprint.is_empty() || a.info.fingerprint.eq_ignore_ascii_case(own_fingerprint) {
        return Action::Ignore;
    }
    let port = a.info.port.unwrap_or(PORT);
    Action::Seen { addr: SocketAddr::new(from.ip(), port), respond: a.announce, info: a.info }
}

/// Redes privadas (RFC 1918): por las demás no se anuncia nada.
pub fn is_private(ip: Ipv4Addr) -> bool {
    ip.is_private() && !ip.is_loopback()
}

pub fn private_interfaces() -> Vec<Ipv4Addr> {
    if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|i| match i.ip() {
            IpAddr::V4(v4) if is_private(v4) => Some(v4),
            _ => None,
        })
        .collect()
}

/// Lista compartida de dispositivos vistos, con la hora en que se vieron.
#[derive(Clone, Default)]
pub struct Devices(Arc<Mutex<HashMap<String, (Device, Instant)>>>);

impl Devices {
    pub fn upsert(&self, d: Device) -> bool {
        let mut m = self.0.lock().unwrap();
        // Una huella comprobada no se pisa con una sin comprobar.
        if let Some((old, _)) = m.get(&d.fingerprint) {
            if old.verified && !d.verified {
                let old = old.clone();
                m.insert(d.fingerprint.clone(), (old, Instant::now()));
                return false;
            }
        }
        let changed = m.get(&d.fingerprint).map(|(o, _)| o != &d).unwrap_or(true);
        m.insert(d.fingerprint.clone(), (d, Instant::now()));
        changed
    }

    pub fn list(&self) -> Vec<Device> {
        let m = self.0.lock().unwrap();
        let mut v: Vec<Device> = m.values().filter(|(_, t)| t.elapsed() < Duration::from_secs(600)).map(|(d, _)| d.clone()).collect();
        v.sort_by(|a, b| a.alias.to_lowercase().cmp(&b.alias.to_lowercase()));
        v
    }

    pub fn clear(&self) {
        self.0.lock().unwrap().clear();
    }
}

pub struct Discovery {
    ours: Arc<Mutex<DeviceInfo>>,
    pub devices: Devices,
    stop: CancellationToken,
    socket: Option<Arc<tokio::net::UdpSocket>>,
    on_change: Arc<dyn Fn() + Send + Sync>,
}

fn multicast_socket() -> std::io::Result<std::net::UdpSocket> {
    use socket2::{Domain, Protocol, Socket, Type};
    let s = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
    s.set_reuse_address(true)?;
    s.set_nonblocking(true)?;
    s.bind(&SocketAddr::V4(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, PORT)).into())?;
    s.set_multicast_loop_v4(false)?;
    s.set_multicast_ttl_v4(1)?;
    for ip in private_interfaces() {
        let _ = s.join_multicast_v4(&MULTICAST, &ip);
    }
    Ok(s.into())
}

impl Discovery {
    /// Empieza a escuchar anuncios y anuncia este equipo. Si el puerto UDP no está libre,
    /// sigue funcionando con el barrido y la IP manual.
    pub fn start(ours: DeviceInfo, devices: Devices, on_change: Arc<dyn Fn() + Send + Sync>) -> Discovery {
        let stop = CancellationToken::new();
        let socket = multicast_socket().ok().and_then(|s| tokio::net::UdpSocket::from_std(s).ok()).map(Arc::new);
        let d = Discovery { ours: Arc::new(Mutex::new(ours)), devices, stop, socket, on_change };
        if let Some(sock) = d.socket.clone() {
            let (ours, devices, stop, cb) = (d.ours.clone(), d.devices.clone(), d.stop.clone(), d.on_change.clone());
            tokio::spawn(async move {
                let mut buf = vec![0u8; 8192];
                loop {
                    let (n, from) = tokio::select! {
                        r = sock.recv_from(&mut buf) => match r { Ok(x) => x, Err(_) => continue },
                        _ = stop.cancelled() => break,
                    };
                    let me = ours.lock().unwrap().clone();
                    if let Action::Seen { info, addr, respond } = handle_packet(&me.fingerprint, &buf[..n], from) {
                        let (devices, cb, sock) = (devices.clone(), cb.clone(), sock.clone());
                        tokio::spawn(async move { on_seen(me, info, addr, respond, devices, cb, sock).await });
                    }
                }
            });
        }
        d.announce();
        d
    }

    pub fn multicast_ok(&self) -> bool {
        self.socket.is_some()
    }

    pub fn set_alias(&self, alias: &str) {
        self.ours.lock().unwrap().alias = alias.to_string();
    }

    /// Envía el anuncio por cada interfaz privada.
    pub fn announce(&self) {
        let Some(sock) = self.socket.clone() else { return };
        let msg = Announcement { info: self.ours.lock().unwrap().clone(), announce: true };
        let data = serde_json::to_vec(&msg).unwrap();
        tokio::spawn(async move {
            for ip in private_interfaces() {
                let s2 = socket2::SockRef::from(&*sock);
                let _ = s2.set_multicast_if_v4(&ip);
                let _ = sock.send_to(&data, SocketAddrV4::new(MULTICAST, PORT)).await;
            }
        });
    }

    /// Lo necesario para barrer la subred sin retener el descubrimiento.
    pub fn scanner(&self) -> (DeviceInfo, Devices, Arc<dyn Fn() + Send + Sync>, CancellationToken) {
        (self.ours.lock().unwrap().clone(), self.devices.clone(), self.on_change.clone(), self.stop.clone())
    }

    /// Añade un dispositivo por su IP (y puerto, si no es el de siempre).
    pub async fn add_manual(&self, addr: SocketAddr) -> Result<Device, super::SendError> {
        let me = self.ours.lock().unwrap().clone();
        let d = register(addr, &me, Duration::from_secs(5)).await?;
        if self.devices.upsert(d.clone()) {
            (self.on_change)();
        }
        Ok(d)
    }

    pub fn stop(&self) {
        self.stop.cancel();
    }
}

impl Drop for Discovery {
    fn drop(&mut self) {
        self.stop.cancel();
    }
}

/// Barrido HTTPS de las subredes /24 privadas, para redes que bloquean el multicast.
pub async fn scan(me: DeviceInfo, devices: Devices, cb: Arc<dyn Fn() + Send + Sync>, stop: CancellationToken) {
    let mut targets = Vec::new();
    for ip in private_interfaces() {
        let o = ip.octets();
        for h in 1..=254u8 {
            if h != o[3] {
                targets.push(Ipv4Addr::new(o[0], o[1], o[2], h));
            }
        }
    }
    let sem = Arc::new(tokio::sync::Semaphore::new(64));
    let mut tasks = Vec::new();
    for ip in targets {
        let (me, devices, cb, sem, stop) = (me.clone(), devices.clone(), cb.clone(), sem.clone(), stop.clone());
        tasks.push(tokio::spawn(async move {
            let _p = sem.acquire().await;
            if stop.is_cancelled() {
                return;
            }
            if let Ok(d) = register(SocketAddr::new(IpAddr::V4(ip), PORT), &me, Duration::from_millis(1500)).await {
                if d.fingerprint != me.fingerprint && devices.upsert(d) {
                    cb();
                }
            }
        }));
    }
    for t in tasks {
        let _ = t.await;
    }
}

async fn on_seen(me: DeviceInfo, info: DeviceInfo, addr: SocketAddr, respond: bool, devices: Devices, cb: Arc<dyn Fn() + Send + Sync>, sock: Arc<tokio::net::UdpSocket>) {
    let https = info.protocol.as_deref() != Some("http");
    // Responder primero por HTTP (/register), que además comprueba su huella; si falla, por UDP.
    let device = if respond && https {
        match register(addr, &me, Duration::from_secs(3)).await {
            Ok(d) => Some(d),
            Err(_) => {
                let reply = Announcement { info: me.clone(), announce: false };
                let _ = sock.send_to(&serde_json::to_vec(&reply).unwrap(), SocketAddrV4::new(MULTICAST, PORT)).await;
                None
            }
        }
    } else {
        None
    };
    let device = match device {
        Some(d) => d,
        None => {
            let seen = if https { probe_fingerprint(addr).await } else { None };
            Device {
                verified: seen.as_deref().is_some_and(|s| s.eq_ignore_ascii_case(&info.fingerprint)),
                fingerprint: if seen.is_some() { seen.unwrap() } else { info.fingerprint.clone() },
                alias: info.alias,
                device_model: info.device_model,
                device_type: info.device_type,
                ip: addr.ip(),
                port: addr.port(),
                https,
            }
        }
    };
    if device.fingerprint != me.fingerprint && devices.upsert(device) {
        cb();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn from() -> SocketAddr {
        "192.168.1.20:53317".parse().unwrap()
    }

    #[test]
    fn own_announcement_is_ignored() {
        let pkt = br#"{"alias":"Yo","fingerprint":"ABC","port":53317,"announce":true}"#;
        assert_eq!(handle_packet("abc", pkt, from()), Action::Ignore);
        assert_eq!(handle_packet("abc", b"no es json", from()), Action::Ignore);
    }

    #[test]
    fn respond_only_to_announce_true() {
        let a = br#"{"alias":"iPhone","fingerprint":"f1","port":53318,"deviceType":"mobile","announce":true}"#;
        let Action::Seen { respond, addr, info } = handle_packet("mine", a, from()) else { panic!() };
        assert!(respond);
        assert_eq!(addr, "192.168.1.20:53318".parse().unwrap());
        assert_eq!(info.alias, "iPhone");
        let b = br#"{"alias":"iPhone","fingerprint":"f1","announce":false}"#;
        assert!(matches!(handle_packet("mine", b, from()), Action::Seen { respond: false, .. }));
        let c = br#"{"alias":"iPhone","fingerprint":"f1"}"#;
        assert!(matches!(handle_packet("mine", c, from()), Action::Seen { respond: false, .. }));
    }

    #[test]
    fn verified_device_is_not_downgraded() {
        let d = Devices::default();
        let dev = Device { alias: "a".into(), device_model: None, device_type: None, ip: from().ip(), port: PORT, fingerprint: "f".into(), verified: true, https: true };
        assert!(d.upsert(dev.clone()));
        assert!(!d.upsert(Device { verified: false, ..dev.clone() }));
        assert!(d.list()[0].verified);
    }

    #[test]
    fn only_private_networks() {
        assert!(is_private(Ipv4Addr::new(192, 168, 1, 2)));
        assert!(is_private(Ipv4Addr::new(10, 0, 0, 2)));
        assert!(!is_private(Ipv4Addr::new(8, 8, 8, 8)));
        assert!(!is_private(Ipv4Addr::new(127, 0, 0, 1)));
    }
}
