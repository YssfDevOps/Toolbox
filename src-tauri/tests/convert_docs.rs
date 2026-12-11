#![cfg(feature = "engine-tests")]
mod common;
use common::*;
use local_toolbox_lib::convert;
use local_toolbox_lib::jobs::JobState;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

fn convert_ok(svc: &local_toolbox_lib::services::Services, input: std::path::PathBuf, target: &str) -> std::path::PathBuf {
    let v = wait(svc, convert::submit(svc, input, target, None).unwrap());
    assert_eq!(v.state, JobState::Done, "{:?}", v.error);
    let out = v.outputs[0].clone();
    assert!(std::fs::metadata(&out).unwrap().len() > 0);
    out
}

#[test]
fn png_with_magic_characters_to_webp() {
    let svc = services();
    let dir = tempfile::tempdir().unwrap();
    run(&tool(&svc, "magick"), &["-size", "40x30", "xc:red", "seed.png"], dir.path());
    let input = dir.path().join("foto[0]%d.png");
    std::fs::rename(dir.path().join("seed.png"), &input).unwrap();
    let out = convert_ok(&svc, input, "webp");
    assert_eq!(out.file_name().unwrap(), "foto[0]%d.webp");
    assert_eq!(&std::fs::read(&out).unwrap()[8..12], b"WEBP");
}

#[test]
fn heic_to_jpg() {
    let svc = services();
    let dir = tempfile::tempdir().unwrap();
    // ImageMagick portable lee HEIC pero no lo escribe: el AVIF usa el mismo contenedor HEIF.
    run(&tool(&svc, "magick"), &["-size", "64x64", "gradient:blue-yellow", "seed.avif"], dir.path());
    std::fs::rename(dir.path().join("seed.avif"), dir.path().join("seed.heic")).unwrap();
    let out = convert_ok(&svc, dir.path().join("seed.heic"), "jpg");
    assert_eq!(&std::fs::read(&out).unwrap()[..2], &[0xFF, 0xD8]);
}

#[test]
fn markdown_to_docx_and_epub() {
    let svc = services();
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("notas.md"), "# Título\n\nTexto con **negrita** y ñ.\n").unwrap();
    let docx = convert_ok(&svc, dir.path().join("notas.md"), "docx");
    assert_eq!(&std::fs::read(&docx).unwrap()[..2], b"PK");
    convert_ok(&svc, dir.path().join("notas.md"), "epub");
}

#[test]
fn xlsx_to_csv_keeps_utf8() {
    let svc = services();
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("datos.csv"), "nombre,ciudad\nNúñez,Málaga\n").unwrap();
    let xlsx = convert_ok(&svc, dir.path().join("datos.csv"), "xlsx");
    let moved = dir.path().join("hoja.xlsx");
    std::fs::rename(&xlsx, &moved).unwrap();
    let csv = convert_ok(&svc, moved, "csv");
    let text = std::fs::read_to_string(csv).unwrap();
    assert!(text.contains("Núñez") && text.contains("Málaga"), "{text}");
}

#[test]
fn docx_to_pdf() {
    let svc = services();
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("carta.md"), "Hola\n").unwrap();
    let docx = convert_ok(&svc, dir.path().join("carta.md"), "docx");
    let pdf = convert_ok(&svc, docx, "pdf");
    assert_eq!(&std::fs::read(&pdf).unwrap()[..5], b"%PDF-");
}

/// Servidor local que cuenta peticiones: ni un SVG ni un HTML deben pedir nada.
fn counting_server() -> (String, Arc<AtomicUsize>) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://127.0.0.1:{}/x.png", l.local_addr().unwrap().port());
    let hits = Arc::new(AtomicUsize::new(0));
    let h2 = hits.clone();
    std::thread::spawn(move || {
        for mut s in l.incoming().flatten() {
            h2.fetch_add(1, Ordering::SeqCst);
            let mut b = [0u8; 1024];
            let _ = s.read(&mut b);
            let _ = s.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
        }
    });
    (url, hits)
}

#[test]
fn svg_and_html_never_fetch_remote_resources() {
    let svc = services();
    let dir = tempfile::tempdir().unwrap();
    let (url, hits) = counting_server();
    std::fs::write(dir.path().join("a.svg"), format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="20" height="20"><image xlink:href="{url}" width="20" height="20"/><rect width="5" height="5"/></svg>"#)).unwrap();
    std::fs::write(dir.path().join("b.html"), format!(r#"<html><body><img src="{url}"><p>hola</p></body></html>"#)).unwrap();
    let _ = wait(&svc, convert::submit(&svc, dir.path().join("a.svg"), "png", None).unwrap());
    let _ = wait(&svc, convert::submit(&svc, dir.path().join("b.html"), "docx", None).unwrap());
    std::thread::sleep(std::time::Duration::from_millis(300));
    assert_eq!(hits.load(Ordering::SeqCst), 0);
}
