#![cfg(feature = "engine-tests")]
mod common;
use local_toolbox_lib::paths::AppPaths;
use local_toolbox_lib::pdf::engine::PdfEngine;
use std::sync::Arc;

fn engine(root: &std::path::Path) -> PdfEngine {
    let real = AppPaths::from_env();
    let mut paths = AppPaths::new(root);
    paths.engines = real.engines.clone();
    PdfEngine::new(paths, Arc::new(local_toolbox_lib::manifest::Engines::bundled(real.engines)))
}

fn get(url: &str) -> u16 {
    ureq::Agent::config_builder().http_status_as_error(false).proxy(None).build().new_agent()
        .get(url).call().map(|r| r.status().as_u16()).unwrap_or(0)
}

fn port_of(base: &str) -> u16 {
    base.trim_start_matches("http://127.0.0.1:").split('/').next().unwrap().parse().unwrap()
}

fn java_alive(pid: u32) -> bool {
    let out = std::process::Command::new("tasklist").args(["/FI", &format!("PID eq {pid}"), "/NH"]).output().unwrap();
    String::from_utf8_lossy(&out.stdout).contains("java")
}

#[test]
fn loopback_secret_path_and_clean_stop() {
    let d = tempfile::tempdir().unwrap();
    let e = engine(d.path());
    let c = e.ensure_started().unwrap();
    let base = c.base_url().to_string();
    let port = port_of(&base);
    let secret = base.rsplit('/').next().unwrap().to_string();
    assert_eq!(secret.len(), 64);

    // Solo en loopback: la IP de la red local no responde.
    let netstat = String::from_utf8_lossy(&std::process::Command::new("netstat").args(["-ano", "-p", "TCP"]).output().unwrap().stdout).into_owned();
    let listening: Vec<&str> = netstat.lines().filter(|l| l.contains("LISTENING") && l.contains(&format!(":{port} "))).collect();
    assert!(!listening.is_empty() && listening.iter().all(|l| l.contains(&format!("127.0.0.1:{port}"))), "{listening:?}");

    // Sin la ruta secreta todo es 404, incluida la documentación de la API.
    for p in ["/", "/api/v1/info/status", "/v1/api-docs", "/swagger-ui/index.html", "/actuator/health", "/api/v1/general/rotate-pdf"] {
        assert_eq!(get(&format!("http://127.0.0.1:{port}{p}")), 404, "{p}");
    }
    let wrong = format!("http://127.0.0.1:{port}/{}", "0".repeat(64));
    assert_eq!(get(&format!("{wrong}/api/v1/info/status")), 404);
    assert_eq!(get(&format!("{base}/api/v1/info/status")), 200);

    // Al parar no queda Java ni la carpeta de trabajo (con sus registros).
    let pid = e.pid().unwrap();
    assert!(java_alive(pid));
    e.stop();
    assert!(!java_alive(pid));
    assert!(!e.work_dir().exists());

    // El secreto cambia en cada arranque.
    let c2 = e.ensure_started().unwrap();
    assert_ne!(c2.base_url().rsplit('/').next().unwrap(), secret);
    assert!(!std::fs::read_dir(e.work_dir()).unwrap().flatten().any(|f| f.file_name() == "logs" && std::fs::read_dir(f.path()).unwrap().flatten().any(|l| std::fs::read_to_string(l.path()).unwrap_or_default().contains(c2.base_url().rsplit('/').next().unwrap()))));
    e.stop();
}

#[test]
fn port_in_use_retries() {
    let d = tempfile::tempdir().unwrap();
    let e = engine(d.path());
    let busy = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = busy.local_addr().unwrap().port();
    e.force_ports(vec![port]);
    let c = e.ensure_started().unwrap();
    assert_ne!(port_of(c.base_url()), port);
    e.stop();
}
