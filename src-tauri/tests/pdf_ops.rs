#![cfg(feature = "engine-tests")]
mod common;
use common::pdf::*;
use common::{tool, wait};
use toolbox_lib::jobs::{JobState, JobView, JobQueue};
use toolbox_lib::paths::AppPaths;
use toolbox_lib::pdf::engine::Part;
use toolbox_lib::pdf::ops::{self, Area, PdfOp};
use toolbox_lib::services::Services;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

/// Un solo motor para todas las pruebas: arrancar Java cuesta unos segundos.
fn svc() -> &'static Services {
    static S: OnceLock<Services> = OnceLock::new();
    S.get_or_init(|| Services::new(AppPaths::from_env(), JobQueue::new(3, |_| {})))
}

fn run(inputs: Vec<PathBuf>, op: PdfOp) -> JobView {
    let s = svc();
    wait(s, ops::submit(s, inputs, op, None, None).unwrap())
}

fn ok(inputs: Vec<PathBuf>, op: PdfOp) -> Vec<PathBuf> {
    let v = run(inputs, op);
    assert_eq!(v.state, JobState::Done, "{:?}", v.error);
    assert!(!v.outputs.is_empty());
    v.outputs
}

fn doc(d: &Path) -> PathBuf {
    write_pdf(d, "doc.pdf", &["Pagina uno", "Pagina dos SECRETO", "Pagina tres"])
}

#[test]
fn merge_keeps_order() {
    let d = tempfile::tempdir().unwrap();
    let a = write_pdf(d.path(), "a.pdf", &["Alfa"]);
    let b = write_pdf(d.path(), "b.pdf", &["Beta", "Gamma"]);
    let out = ok(vec![b, a], PdfOp::Merge);
    assert_eq!(out[0].file_name().unwrap(), "b + a.pdf");
    assert_eq!(pdf_text(svc(), &out[0]), "Beta Gamma Alfa");
}

#[test]
fn custom_output_name_is_used() {
    let d = tempfile::tempdir().unwrap();
    let a = write_pdf(d.path(), "a.pdf", &["Alfa"]);
    let b = write_pdf(d.path(), "b.pdf", &["Beta"]);
    let v = wait(svc(), ops::submit(svc(), vec![a.clone(), b], PdfOp::Merge, None, Some("Todo junto.pdf".into())).unwrap());
    assert_eq!(v.outputs[0].file_name().unwrap(), "Todo junto.pdf");
    let r = wait(svc(), ops::submit(svc(), vec![a], PdfOp::Rotate { angle: 90 }, None, Some("girado a mano".into())).unwrap());
    assert_eq!(r.outputs[0].file_name().unwrap(), "girado a mano.pdf");
}

#[test]
fn split_after_page_one_gives_two_files() {
    let d = tempfile::tempdir().unwrap();
    let out = ok(vec![doc(d.path())], PdfOp::Split { after_pages: "1".into() });
    assert_eq!(out.len(), 2);
    assert_eq!(out[0].file_name().unwrap(), "doc-parte-1.pdf");
    assert_eq!(pages(svc(), &out[0]), 1);
    assert_eq!(pages(svc(), &out[1]), 2);
}

#[test]
fn extract_reorder_and_remove() {
    let d = tempfile::tempdir().unwrap();
    let src = doc(d.path());
    assert_eq!(pdf_text(svc(), &ok(vec![src.clone()], PdfOp::Extract { pages: "2".into() })[0]), "Pagina dos SECRETO");
    assert_eq!(pdf_text(svc(), &ok(vec![src.clone()], PdfOp::Reorder { order: "3,1,2".into() })[0]), "Pagina tres Pagina uno Pagina dos SECRETO");
    assert_eq!(pdf_text(svc(), &ok(vec![src], PdfOp::Remove { pages: "1-2".into() })[0]), "Pagina tres");
}

#[test]
fn rotate_sets_page_rotation() {
    let d = tempfile::tempdir().unwrap();
    let out = ok(vec![doc(d.path())], PdfOp::Rotate { angle: 90 });
    // Una página carta en vertical, girada, se dibuja más ancha que alta.
    let img = ok(vec![out[0].clone()], PdfOp::ToImages { format: "png".into(), dpi: 36 });
    let png = std::fs::read(&img[0]).unwrap();
    let (w, h) = (u32::from_be_bytes(png[16..20].try_into().unwrap()), u32::from_be_bytes(png[20..24].try_into().unwrap()));
    assert!(w > h, "{w}x{h}");
}

#[test]
fn compress_and_repair_keep_text() {
    let d = tempfile::tempdir().unwrap();
    let src = doc(d.path());
    assert!(pdf_text(svc(), &ok(vec![src.clone()], PdfOp::Compress { level: 5 })[0]).contains("Pagina tres"));
    assert!(pdf_text(svc(), &ok(vec![src], PdfOp::Repair)[0]).contains("Pagina tres"));
}

#[test]
fn ocr_finds_text_in_a_scan() {
    let d = tempfile::tempdir().unwrap();
    let png = d.path().join("scan.png");
    std::process::Command::new(tool(svc(), "magick"))
        .args(["-size", "1200x300", "xc:white", "-fill", "black", "-pointsize", "72", "-annotate", "+60+180", "Factura número 2026"])
        .arg(&png).status().unwrap();
    let scan = ok(vec![png], PdfOp::FromImages);
    assert_eq!(pdf_text(svc(), &scan[0]), "", "la imagen no tiene texto");
    let out = ok(vec![scan[0].clone()], PdfOp::Ocr { langs: vec!["spa".into()] });
    let t = pdf_text(svc(), &out[0]);
    assert!(t.contains("Factura") && t.contains("2026"), "{t}");
}

#[test]
fn watermark_and_page_numbers_add_text() {
    let d = tempfile::tempdir().unwrap();
    let src = doc(d.path());
    // El texto girado se extrae a trozos: se compara sin espacios.
    assert!(pdf_text(svc(), &ok(vec![src.clone()], PdfOp::Watermark { text: "BORRADOR".into(), opacity: 0.3 })[0]).replace(' ', "").contains("BORRADOR"));
    let t = pdf_text(svc(), &ok(vec![src], PdfOp::PageNumbers { position: 8, start: 7 })[0]);
    assert!(t.contains('7') && t.contains('9'), "{t}");
}

#[test]
fn redacted_text_is_gone() {
    let d = tempfile::tempdir().unwrap();
    let t = pdf_text(svc(), &ok(vec![doc(d.path())], PdfOp::RedactText { words: vec!["SECRETO".into()] })[0]);
    assert!(!t.contains("SECRETO") && t.contains("Pagina dos"), "{t}");
}

#[test]
fn redacted_area_removes_text_underneath() {
    let d = tempfile::tempdir().unwrap();
    // El texto está en y=700 desde abajo: 92 puntos desde arriba. Se tapa toda la franja.
    let area = Area { page: 2, x: 0.0, y: 60.0, width: 612.0, height: 60.0 };
    let out = ok(vec![doc(d.path())], PdfOp::RedactAreas { areas: vec![area] });
    let t = pdf_text(svc(), &out[0]);
    assert!(!t.contains("SECRETO"), "{t}");
    assert_eq!(pages(svc(), &out[0]), 3);
}

#[test]
fn protect_then_unprotect() {
    let d = tempfile::tempdir().unwrap();
    let p = ok(vec![doc(d.path())], PdfOp::Protect { password: "clave ñ 1".into() });
    assert!(requires_password(svc(), &p[0]));
    let bad = run(vec![p[0].clone()], PdfOp::Unprotect { password: "mala".into() });
    assert_eq!(bad.state, JobState::Failed);
    assert_eq!(bad.error.as_deref(), Some("La contraseña no es correcta."));
    assert!(bad.outputs.iter().all(|o| !o.exists()));
    let u = ok(vec![p[0].clone()], PdfOp::Unprotect { password: "clave ñ 1".into() });
    assert!(!requires_password(svc(), &u[0]));
    assert!(pdf_text(svc(), &u[0]).contains("Pagina uno"));
}

#[test]
fn sign_with_image_adds_an_image_on_the_page() {
    let d = tempfile::tempdir().unwrap();
    let sig = d.path().join("firma.png");
    std::process::Command::new(tool(svc(), "magick")).args(["-size", "300x100", "xc:none", "-stroke", "blue", "-draw", "line 10,80 290,20"]).arg(&sig).status().unwrap();
    let out = ok(vec![doc(d.path())], PdfOp::SignImage { image: sig, page: 2, x: 300.0, y: 100.0, height: 50.0 });
    let json = std::process::Command::new(qpdf(svc())).args(["--json", "--json-key=pages"]).arg(&out[0]).output().unwrap();
    let v: serde_json::Value = serde_json::from_slice(&json.stdout).unwrap();
    let imgs: Vec<usize> = v["pages"].as_array().unwrap().iter().map(|p| p["images"].as_array().map(|a| a.len()).unwrap_or(0)).collect();
    assert_eq!(imgs, vec![0, 1, 0], "{imgs:?}");
}

#[test]
fn sign_with_certificate_validates() {
    let d = tempfile::tempdir().unwrap();
    let p12 = d.path().join("yo.p12");
    let keytool = tool(svc(), "java").with_file_name("keytool.exe");
    let st = std::process::Command::new(keytool)
        .args(["-genkeypair", "-alias", "yo", "-keyalg", "RSA", "-keysize", "2048", "-validity", "30", "-storetype", "PKCS12", "-dname", "CN=Prueba Local", "-storepass", "secreto", "-keypass", "secreto", "-keystore"])
        .arg(&p12).status().unwrap();
    assert!(st.success());
    let out = ok(vec![doc(d.path())], PdfOp::SignCert { p12, password: "secreto".into(), reason: "Prueba".into() });
    let c = svc().pdf.ensure_started().unwrap();
    let res = d.path().join("v.json");
    c.post("security/validate-signature", &[Part::File("fileInput".into(), out[0].clone())], &res, &Default::default()).unwrap();
    let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(res).unwrap()).unwrap();
    let s = &v[0];
    assert_eq!(s["valid"], true, "{v}");
    assert!(s["signerName"].as_str().unwrap_or("").contains("Prueba Local") || v.to_string().contains("Prueba Local"), "{v}");
}

#[test]
fn to_images_one_per_page_and_back() {
    let d = tempfile::tempdir().unwrap();
    let imgs = ok(vec![doc(d.path())], PdfOp::ToImages { format: "png".into(), dpi: 72 });
    assert_eq!(imgs.len(), 3);
    assert_eq!(imgs[0].file_name().unwrap(), "doc-pagina-1.png");
    assert_eq!(&std::fs::read(&imgs[0]).unwrap()[1..4], b"PNG");
    let back = ok(imgs, PdfOp::FromImages);
    assert_eq!(pages(svc(), &back[0]), 3);
}

#[test]
fn office_conversions_round_trip() {
    let d = tempfile::tempdir().unwrap();
    let docx = ok(vec![doc(d.path())], PdfOp::ToWord);
    assert_eq!(docx[0].extension().unwrap(), "docx");
    let pptx = ok(vec![doc(d.path())], PdfOp::ToPowerPoint);
    assert_eq!(&std::fs::read(&pptx[0]).unwrap()[..2], b"PK");
    let pdf = ok(vec![docx[0].clone()], PdfOp::FromOffice);
    assert!(pdf_text(svc(), &pdf[0]).contains("Pagina dos"));
    let html = d.path().join("p.html");
    std::fs::write(&html, "<html><body><h1>Hola HTML</h1><img src=\"https://example.org/x.png\"></body></html>").unwrap();
    assert!(pdf_text(svc(), &ok(vec![html], PdfOp::FromHtml)[0]).contains("Hola HTML"));
}

#[test]
fn excel_without_tables_explains() {
    let d = tempfile::tempdir().unwrap();
    let v = run(vec![doc(d.path())], PdfOp::ToExcel);
    assert_eq!(v.state, JobState::Failed);
    assert!(v.error.unwrap().contains("ninguna tabla"));
}

#[test]
fn errors_leave_no_output() {
    let d = tempfile::tempdir().unwrap();
    let junk = d.path().join("roto.pdf");
    std::fs::write(&junk, b"esto no es un pdf").unwrap();
    let v = run(vec![junk], PdfOp::Rotate { angle: 90 });
    assert_eq!(v.state, JobState::Failed);
    assert!(v.error.as_deref().unwrap().contains("dañado"), "{:?}", v.error);
    assert!(!d.path().join("roto-girado.pdf").exists());

    let s = svc();
    assert!(ops::submit(s, vec![doc(d.path())], PdfOp::Extract { pages: "5-2".into() }, None, None).is_err());
    let v = run(vec![doc(d.path())], PdfOp::Extract { pages: "9".into() });
    assert_eq!(v.state, JobState::Failed);
    assert!(v.error.as_deref().unwrap().contains("de 1 a 3"), "{:?}", v.error);
    assert!(!d.path().join("doc-extraido.pdf").exists());
}

#[test]
fn temp_files_removed_after_job_and_idle_stop() {
    // Motor propio para que ningún otro trabajo en paralelo deje temporales.
    let root = tempfile::tempdir().unwrap();
    let real = AppPaths::from_env();
    let mut paths = AppPaths::new(root.path());
    paths.engines = real.engines;
    let s = Services::new(paths, JobQueue::new(1, |_| {}));
    let d = tempfile::tempdir().unwrap();
    for op in [PdfOp::Rotate { angle: 180 }, PdfOp::Protect { password: "x".into() }, PdfOp::ToWord] {
        let v = wait(&s, ops::submit(&s, vec![doc(d.path())], op, None, None).unwrap());
        assert_eq!(v.state, JobState::Done, "{:?}", v.error);
    }
    let tmp = s.pdf.work_dir().join("tmp");
    let left: Vec<String> = std::fs::read_dir(&tmp).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| !n.starts_with("jetty-") && !n.starts_with("+~JF")).collect();
    assert!(left.is_empty(), "temporales de Stirling: {left:?}");
    assert!(!s.pdf.stop_if_idle(std::time::Duration::from_secs(600)));
    assert!(s.pdf.stop_if_idle(std::time::Duration::ZERO));
    assert!(!s.pdf.work_dir().exists());
}
