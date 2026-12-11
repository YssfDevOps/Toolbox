//! Utilidades: el sitio estático de OpenJellyKit servido por la app con el esquema `utilidades`
//! (en WebView2, http://utilidades.localhost). Nunca sale de su carpeta y cada respuesta lleva la CSP.
use std::path::{Component, Path, PathBuf};
use std::sync::OnceLock;

pub const SCHEME: &str = "utilidades";
pub const WINDOW: &str = "utilities";

/// Cabeceras globales del `vercel.json` del commit fijado.
const VERCEL_JSON: &str = include_str!("../../third_party/openjellykit/vercel.json");

fn decode(s: &str) -> Option<String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let h = std::str::from_utf8(b.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(h, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// Segmentos seguros de una ruta de URL: sin `..`, sin unidades, sin barras invertidas ni nulos.
fn segments(url_path: &str) -> Option<Vec<String>> {
    let path = url_path.split(['?', '#']).next().unwrap_or("");
    let decoded = decode(path)?;
    if decoded.contains(['\\', '\0', ':']) {
        return None;
    }
    let mut segs = Vec::new();
    for s in decoded.split('/') {
        match s {
            "" | "." => {}
            ".." => return None,
            s => segs.push(s.to_string()),
        }
    }
    // Ningún segmento puede ser algo distinto de un nombre normal.
    let joined: PathBuf = segs.iter().collect();
    if joined.components().any(|c| !matches!(c, Component::Normal(_))) {
        return None;
    }
    Some(segs)
}

/// Archivo de `root` para `url_path`: `/a/b/` → `a/b/index.html`. `None` si no existe o saldría de `root`.
pub fn resolve(root: &Path, url_path: &str) -> Option<PathBuf> {
    let segs = segments(url_path)?;
    let mut p = root.to_path_buf();
    for s in &segs {
        p.push(s);
    }
    let mut candidates = vec![];
    if url_path.ends_with('/') || segs.is_empty() || p.is_dir() {
        candidates.push(p.join("index.html"));
    } else {
        candidates.push(p.clone());
        candidates.push(p.with_extension("html"));
        // Next pide los datos de prefetch como `__next.pdf.$d$slug.__PAGE__.txt`,
        // y la exportación los guarda como `__next.pdf/$d$slug/__PAGE__.txt`.
        if let Some(name) = segs.last() {
            if let Some(rest) = name.strip_prefix("__next.").and_then(|r| r.strip_suffix(".txt")) {
                let parts: Vec<&str> = rest.split('.').collect();
                if parts.len() > 1 {
                    let mut q = p.parent()?.join(format!("__next.{}", parts[0]));
                    for (i, part) in parts[1..].iter().enumerate() {
                        q.push(if i == parts.len() - 2 { format!("{part}.txt") } else { part.to_string() });
                    }
                    candidates.push(q);
                }
            }
        }
    }
    let root_c = std::fs::canonicalize(root).ok()?;
    candidates.into_iter().find_map(|c| {
        let cc = std::fs::canonicalize(&c).ok()?;
        (cc.starts_with(&root_c) && cc.is_file()).then_some(cc)
    })
}

/// CSP y demás cabeceras de seguridad, tal como las publica OpenJellyKit, adaptadas a un origen
/// local por http: sin `upgrade-insecure-requests` ni HSTS.
pub fn headers() -> &'static [(String, String)] {
    static H: OnceLock<Vec<(String, String)>> = OnceLock::new();
    H.get_or_init(|| {
        let v: serde_json::Value = serde_json::from_str(VERCEL_JSON).expect("vercel.json válido");
        let mut out = vec![];
        for block in v["headers"].as_array().into_iter().flatten() {
            if block["source"] != "/(.*)" {
                continue;
            }
            for h in block["headers"].as_array().into_iter().flatten() {
                let (Some(k), Some(val)) = (h["key"].as_str(), h["value"].as_str()) else { continue };
                if k.eq_ignore_ascii_case("Strict-Transport-Security") {
                    continue;
                }
                let val = if k.eq_ignore_ascii_case("Content-Security-Policy") {
                    val.split(';').map(str::trim).filter(|d| !d.is_empty() && *d != "upgrade-insecure-requests").collect::<Vec<_>>().join("; ")
                } else {
                    val.to_string()
                };
                out.push((k.to_string(), val));
            }
        }
        assert!(out.iter().any(|(k, _)| k == "Content-Security-Policy"), "vercel.json sin CSP");
        out
    })
}

pub fn mime(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "webmanifest" => "application/manifest+json",
        "txt" => "text/plain; charset=utf-8",
        "wasm" => "application/wasm",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "mp4" => "video/mp4",
        "pdf" => "application/pdf",
        "xml" => "application/xml",
        _ => "application/octet-stream",
    }
}

/// Respuesta para `url_path`: el archivo, o la página 404 del sitio. Siempre con la CSP.
pub fn respond(root: &Path, method: &str, url_path: &str) -> tauri::http::Response<Vec<u8>> {
    let builder = || {
        let mut b = tauri::http::Response::builder().header("Cache-Control", "no-cache");
        for (k, v) in headers() {
            b = b.header(k.as_str(), v.as_str());
        }
        b
    };
    if method != "GET" && method != "HEAD" {
        return builder().status(405).body(Vec::new()).unwrap();
    }
    match resolve(root, url_path).and_then(|p| std::fs::read(&p).ok().map(|b| (p, b))) {
        Some((p, body)) => builder().status(200).header("Content-Type", mime(&p)).body(if method == "HEAD" { vec![] } else { body }).unwrap(),
        None => {
            let page = std::fs::read(root.join("404.html")).unwrap_or_else(|_| b"<!doctype html><title>404</title><p>No existe.</p>".to_vec());
            builder().status(404).header("Content-Type", "text/html; charset=utf-8").body(page).unwrap()
        }
    }
}

/// Archivo con el commit compilado, dentro de la carpeta del sitio.
pub const META: &str = ".toolbox.json";
const LEGACY_META: &str = ".local-toolbox.json";

/// ¿Está compilado Utilidades? Devuelve el commit si lo está.
pub fn installed(root: &Path) -> Option<String> {
    let bytes = std::fs::read(root.join(META)).or_else(|_| std::fs::read(root.join(LEGACY_META))).ok()?;
    let meta: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    root.join("index.html").is_file().then(|| meta["commit"].as_str().unwrap_or("").to_string())
}

/// Commit del sitio empaquetado en `zip` (su `.toolbox.json`).
pub fn bundled_commit(zip: &Path) -> Option<String> {
    let mut z = zip::ZipArchive::new(std::fs::File::open(zip).ok()?).ok()?;
    let mut f = z.by_name(META).ok()?;
    let mut s = String::new();
    std::io::Read::read_to_string(&mut f, &mut s).ok()?;
    let meta: serde_json::Value = serde_json::from_str(&s).ok()?;
    meta["commit"].as_str().map(str::to_string)
}

/// Prepara Utilidades a partir del ZIP que viene con el instalador: lo extrae en `root` si falta
/// o si es de otro commit. Se extrae aparte y se cambia de golpe, así nunca queda a medias.
pub fn ensure_from_bundle(zip: &Path, root: &Path) -> std::io::Result<bool> {
    let Some(commit) = bundled_commit(zip) else { return Ok(false) };
    if installed(root).as_deref() == Some(commit.as_str()) {
        return Ok(false);
    }
    let tmp = root.with_extension("nuevo");
    let _ = std::fs::remove_dir_all(&tmp);
    std::fs::create_dir_all(&tmp)?;
    let mut z = zip::ZipArchive::new(std::fs::File::open(zip)?).map_err(std::io::Error::other)?;
    for i in 0..z.len() {
        let mut f = z.by_index(i).map_err(std::io::Error::other)?;
        // Solo nombres que quedan dentro de la carpeta.
        let Some(rel) = f.enclosed_name() else { continue };
        let out = tmp.join(rel);
        if f.is_dir() {
            std::fs::create_dir_all(&out)?;
            continue;
        }
        if let Some(parent) = out.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::io::copy(&mut f, &mut std::fs::File::create(&out)?)?;
    }
    let old = root.with_extension("viejo");
    let _ = std::fs::remove_dir_all(&old);
    if root.exists() {
        std::fs::rename(root, &old)?;
    }
    std::fs::rename(&tmp, root)?;
    let _ = std::fs::remove_dir_all(&old);
    Ok(true)
}

/// Un enlace externo que se puede ofrecer abrir en el navegador del sistema: solo https, sin credenciales.
pub fn external_link(url: &str) -> Option<String> {
    let u = url::Url::parse(url).ok()?;
    (u.scheme() == "https" && u.username().is_empty() && u.password().is_none() && u.host_str().is_some()).then(|| u.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn site() -> tempfile::TempDir {
        let d = tempfile::tempdir().unwrap();
        let r = d.path().join("site");
        std::fs::create_dir_all(r.join("pdf/merge-pdf/__next.pdf/$d$slug")).unwrap();
        std::fs::write(r.join("index.html"), "inicio").unwrap();
        std::fs::write(r.join("404.html"), "no está").unwrap();
        std::fs::write(r.join("pdf/merge-pdf/index.html"), "unir").unwrap();
        std::fs::write(r.join("pdf/merge-pdf/__next.pdf/$d$slug/__PAGE__.txt"), "rsc").unwrap();
        std::fs::write(r.join("pdf/merge-pdf/__next._tree.txt"), "tree").unwrap();
        std::fs::write(d.path().join("settings.json"), "secreto").unwrap();
        d
    }

    #[test]
    fn resolve_maps_folders_to_index_html() {
        let d = site();
        let r = d.path().join("site");
        let read = |u: &str| resolve(&r, u).map(|p| std::fs::read_to_string(p).unwrap());
        assert_eq!(read("/").as_deref(), Some("inicio"));
        assert_eq!(read("/pdf/merge-pdf/").as_deref(), Some("unir"));
        assert_eq!(read("/pdf/merge-pdf").as_deref(), Some("unir"));
        assert_eq!(read("/pdf/merge-pdf/?x=1#y").as_deref(), Some("unir"));
        assert_eq!(read("/pdf/merge-pdf/__next.pdf.$d$slug.__PAGE__.txt").as_deref(), Some("rsc"));
        assert_eq!(read("/pdf/merge-pdf/__next._tree.txt").as_deref(), Some("tree"));
        assert_eq!(read("/pdf/merge%2Dpdf/").as_deref(), Some("unir"));
    }

    #[test]
    fn resolve_rejects_traversal() {
        let d = site();
        let r = d.path().join("site");
        for bad in ["/../settings.json", "/%2e%2e/settings.json", "/pdf/%2E%2E/%2e%2e/settings.json", "/C:/Windows/win.ini", "/..%5csettings.json", "/%00", "/%zz", "/x/C:/y", "/%3F/C:/x"] {
            assert_eq!(resolve(&r, bad), None, "{bad}");
        }
    }

    #[test]
    fn unknown_path_gives_404_page() {
        let d = site();
        let res = respond(&d.path().join("site"), "GET", "/no/existe/");
        assert_eq!(res.status(), 404);
        assert_eq!(res.body(), b"no est\xc3\xa1");
        assert_eq!(respond(&d.path().join("site"), "POST", "/").status(), 405);
    }

    #[test]
    fn every_response_carries_the_csp() {
        let d = site();
        for u in ["/", "/no/existe/", "/pdf/merge-pdf/__next.pdf.$d$slug.__PAGE__.txt"] {
            let res = respond(&d.path().join("site"), "GET", u);
            let csp = res.headers()["Content-Security-Policy"].to_str().unwrap();
            assert!(csp.contains("default-src 'self'") && csp.contains("connect-src 'self' blob: data:"), "{csp}");
            assert!(!csp.contains("upgrade-insecure-requests"));
            assert!(res.headers().contains_key("Permissions-Policy"));
            assert!(!res.headers().contains_key("Strict-Transport-Security"));
        }
        assert_eq!(respond(&d.path().join("site"), "GET", "/").headers()["Content-Type"], "text/html; charset=utf-8");
    }

    #[test]
    fn only_plain_https_links_open_outside() {
        assert_eq!(external_link("https://github.com/OpenJellyKit/openjellykit").as_deref(), Some("https://github.com/OpenJellyKit/openjellykit"));
        assert_eq!(external_link("http://example.com/"), None);
        assert_eq!(external_link("file:///C:/Windows/System32/calc.exe"), None);
        assert_eq!(external_link("https://user:pw@example.com/"), None);
        assert_eq!(external_link("javascript:alert(1)"), None);
    }

    #[test]
    fn bundle_is_extracted_once_and_replaced_on_new_commit() {
        use std::io::Write;
        let d = tempfile::tempdir().unwrap();
        let make = |commit: &str, body: &str| {
            let p = d.path().join(format!("{commit}.zip"));
            let mut w = zip::ZipWriter::new(std::fs::File::create(&p).unwrap());
            let o = zip::write::SimpleFileOptions::default();
            w.start_file(META, o).unwrap();
            w.write_all(format!(r#"{{"commit":"{commit}"}}"#).as_bytes()).unwrap();
            w.start_file("index.html", o).unwrap();
            w.write_all(body.as_bytes()).unwrap();
            w.start_file("../fuera.txt", o).unwrap();
            w.write_all(b"x").unwrap();
            w.finish().unwrap();
            p
        };
        let root = d.path().join("utilities");
        let a = make("aaa", "uno");
        assert!(ensure_from_bundle(&a, &root).unwrap());
        assert_eq!(installed(&root).as_deref(), Some("aaa"));
        assert!(!d.path().join("fuera.txt").exists());
        assert!(!ensure_from_bundle(&a, &root).unwrap());
        let b = make("bbb", "dos");
        assert!(ensure_from_bundle(&b, &root).unwrap());
        assert_eq!(std::fs::read_to_string(root.join("index.html")).unwrap(), "dos");
        assert!(!ensure_from_bundle(&d.path().join("no.zip"), &root).unwrap());
    }
}
