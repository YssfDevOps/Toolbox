#![allow(dead_code)]
//! PDF mínimo con una línea de texto por página, y utilidades para comprobar resultados.
use local_toolbox_lib::pdf::engine::Part;
use local_toolbox_lib::services::Services;
use std::path::{Path, PathBuf};

pub fn make_pdf(pages: &[&str]) -> Vec<u8> {
    let mut objs: Vec<String> = vec!["<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>".into()];
    let pages_id = 1 + pages.len() * 2 + 1;
    let mut kids = vec![];
    for t in pages {
        let esc = t.replace('\\', "\\\\").replace('(', "\\(").replace(')', "\\)");
        let stream = format!("BT /F1 24 Tf 72 700 Td ({esc}) Tj ET");
        objs.push(format!("<< /Length {} >>\nstream\n{stream}\nendstream", stream.len()));
        let c = objs.len();
        objs.push(format!("<< /Type /Page /Parent {pages_id} 0 R /MediaBox [0 0 612 792] /Contents {c} 0 R /Resources << /Font << /F1 1 0 R >> >> >>"));
        kids.push(objs.len());
    }
    objs.push(format!("<< /Type /Pages /Kids [{}] /Count {} >>", kids.iter().map(|k| format!("{k} 0 R")).collect::<Vec<_>>().join(" "), kids.len()));
    objs.push(format!("<< /Type /Catalog /Pages {pages_id} 0 R >>"));
    let mut out = String::from("%PDF-1.4\n");
    let mut offs = vec![];
    for (i, o) in objs.iter().enumerate() {
        offs.push(out.len());
        out.push_str(&format!("{} 0 obj\n{o}\nendobj\n", i + 1));
    }
    let x = out.len();
    out.push_str(&format!("xref\n0 {}\n0000000000 65535 f \n", objs.len() + 1));
    for o in offs {
        out.push_str(&format!("{o:010} 00000 n \n"));
    }
    out.push_str(&format!("trailer\n<< /Size {} /Root {} 0 R >>\nstartxref\n{x}\n%%EOF\n", objs.len() + 1, objs.len()));
    out.into_bytes()
}

pub fn write_pdf(dir: &Path, name: &str, pages: &[&str]) -> PathBuf {
    let p = dir.join(name);
    std::fs::write(&p, make_pdf(pages)).unwrap();
    p
}

/// Texto del PDF según el propio motor (una línea por página).
pub fn pdf_text(svc: &Services, pdf: &Path) -> String {
    let c = svc.pdf.ensure_started().unwrap();
    let d = tempfile::tempdir().unwrap();
    let out = d.path().join("t.txt");
    c.post("convert/pdf/text", &[Part::File("fileInput".into(), pdf.into()), Part::Text("outputFormat".into(), "txt".into())], &out, &Default::default()).unwrap();
    std::fs::read_to_string(out).unwrap().split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn qpdf(svc: &Services) -> PathBuf {
    svc.engines.resolve("qpdf").unwrap()
}

pub fn pages(svc: &Services, pdf: &Path) -> u32 {
    let o = std::process::Command::new(qpdf(svc)).arg("--show-npages").arg(pdf).output().unwrap();
    String::from_utf8_lossy(&o.stdout).trim().parse().unwrap()
}

pub fn requires_password(svc: &Services, pdf: &Path) -> bool {
    std::process::Command::new(qpdf(svc)).arg("--requires-password").arg(pdf).status().unwrap().code() == Some(0)
}
