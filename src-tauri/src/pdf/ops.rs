//! Operaciones de PDF: cada variante se traduce a un endpoint de Stirling-PDF con los
//! nombres de campo de su propio OpenAPI.
use super::engine::{Body, Part, PdfClient, PdfError};
use crate::jobs::{JobError, JobId};
use crate::services::Services;
use crate::temp::JobDir;
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize, serde::Serialize)]
pub struct Area {
    pub page: u32,
    /// Esquina superior izquierda, en puntos PDF desde la esquina superior izquierda de la página.
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, serde::Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum PdfOp {
    Merge,
    Split { after_pages: String },
    Extract { pages: String },
    Reorder { order: String },
    Remove { pages: String },
    Rotate { angle: u16 },
    Compress { level: u8 },
    Repair,
    Ocr { langs: Vec<String> },
    Watermark { text: String, opacity: f32 },
    PageNumbers { position: u8, start: u32 },
    RedactText { words: Vec<String> },
    RedactAreas { areas: Vec<Area> },
    Protect { password: String },
    Unprotect { password: String },
    SignImage { image: PathBuf, page: u32, x: f64, y: f64, height: f64 },
    SignCert { p12: PathBuf, password: String, reason: String },
    ToImages { format: String, dpi: u32 },
    FromImages,
    ToWord,
    ToPowerPoint,
    ToExcel,
    FromOffice,
    FromHtml,
}

/// Nunca se imprimen contraseñas ni textos censurados.
impl std::fmt::Debug for PdfOp {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.key())
    }
}

/// Qué entradas admite cada operación.
#[derive(Debug, PartialEq)]
pub enum Inputs {
    OnePdf,
    ManyPdfs,
    Images,
    Office,
    Html,
}

pub struct Request {
    pub endpoint: &'static str,
    pub parts: Vec<Part>,
    pub suffix: &'static str,
    pub ext: &'static str,
}

/// Páginas: solo números, comas, guiones y espacios; y rangos crecientes.
pub fn check_pages(spec: &str) -> Result<String, PdfError> {
    let s: String = spec.chars().filter(|c| !c.is_whitespace()).collect();
    let bad = || PdfError::Rejected(format!("Selección de páginas no válida: «{spec}». Usa números y rangos, por ejemplo 1,3-5."));
    if s.is_empty() {
        return Err(bad());
    }
    for item in s.split(',') {
        let nums: Vec<&str> = item.split('-').collect();
        let parsed: Option<Vec<u32>> = nums.iter().map(|n| n.parse::<u32>().ok().filter(|v| *v > 0)).collect();
        match parsed.as_deref() {
            Some([_]) => {}
            Some([a, b]) if a <= b => {}
            _ => return Err(bad()),
        }
    }
    Ok(s)
}

fn text(k: &str, v: impl ToString) -> Part {
    Part::Text(k.into(), v.to_string())
}

fn file(k: &str, p: &Path) -> Part {
    Part::File(k.into(), p.to_path_buf())
}

impl PdfOp {
    pub fn key(&self) -> &'static str {
        match self {
            PdfOp::Merge => "merge",
            PdfOp::Split { .. } => "split",
            PdfOp::Extract { .. } => "extract",
            PdfOp::Reorder { .. } => "reorder",
            PdfOp::Remove { .. } => "remove",
            PdfOp::Rotate { .. } => "rotate",
            PdfOp::Compress { .. } => "compress",
            PdfOp::Repair => "repair",
            PdfOp::Ocr { .. } => "ocr",
            PdfOp::Watermark { .. } => "watermark",
            PdfOp::PageNumbers { .. } => "pageNumbers",
            PdfOp::RedactText { .. } => "redactText",
            PdfOp::RedactAreas { .. } => "redactAreas",
            PdfOp::Protect { .. } => "protect",
            PdfOp::Unprotect { .. } => "unprotect",
            PdfOp::SignImage { .. } => "signImage",
            PdfOp::SignCert { .. } => "signCert",
            PdfOp::ToImages { .. } => "toImages",
            PdfOp::FromImages => "fromImages",
            PdfOp::ToWord => "toWord",
            PdfOp::ToPowerPoint => "toPowerPoint",
            PdfOp::ToExcel => "toExcel",
            PdfOp::FromOffice => "fromOffice",
            PdfOp::FromHtml => "fromHtml",
        }
    }

    pub fn inputs(&self) -> Inputs {
        match self {
            PdfOp::Merge => Inputs::ManyPdfs,
            PdfOp::FromImages => Inputs::Images,
            PdfOp::FromOffice => Inputs::Office,
            PdfOp::FromHtml => Inputs::Html,
            _ => Inputs::OnePdf,
        }
    }

    pub fn accepts(&self, ext: &str) -> bool {
        let e = ext.to_ascii_lowercase();
        match self.inputs() {
            Inputs::OnePdf | Inputs::ManyPdfs => e == "pdf",
            Inputs::Images => ["png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff"].contains(&e.as_str()),
            Inputs::Office => ["docx", "doc", "odt", "rtf", "txt", "xlsx", "xls", "ods", "csv", "pptx", "ppt", "odp"].contains(&e.as_str()),
            Inputs::Html => ["html", "htm"].contains(&e.as_str()),
        }
    }

    /// Construye la petición. `inputs` ya está validado y en el orden elegido.
    pub fn request(&self, inputs: &[PathBuf]) -> Result<Request, PdfError> {
        let one = || inputs.first().ok_or_else(|| PdfError::Rejected("Falta el archivo.".into()));
        let r = |endpoint, parts, suffix, ext| Ok(Request { endpoint, parts, suffix, ext });
        match self {
            PdfOp::Merge => {
                if inputs.len() < 2 {
                    return Err(PdfError::Rejected("Elige al menos dos PDF para unir.".into()));
                }
                let mut parts: Vec<Part> = inputs.iter().map(|p| file("fileInput", p)).collect();
                parts.push(text("sortType", "orderProvided"));
                r("general/merge-pdfs", parts, "unido", "pdf")
            }
            PdfOp::Split { after_pages } => r("general/split-pages", vec![file("fileInput", one()?), text("pageNumbers", check_pages(after_pages)?)], "parte", "pdf"),
            PdfOp::Extract { pages } => r("general/rearrange-pages", vec![file("fileInput", one()?), text("pageNumbers", check_pages(pages)?), text("customMode", "CUSTOM")], "extraido", "pdf"),
            PdfOp::Reorder { order } => r("general/rearrange-pages", vec![file("fileInput", one()?), text("pageNumbers", check_pages(order)?), text("customMode", "CUSTOM")], "reordenado", "pdf"),
            PdfOp::Remove { pages } => r("general/remove-pages", vec![file("fileInput", one()?), text("pageNumbers", check_pages(pages)?)], "sin-paginas", "pdf"),
            PdfOp::Rotate { angle } => {
                if ![90, 180, 270].contains(angle) {
                    return Err(PdfError::Rejected("El giro debe ser de 90, 180 o 270 grados.".into()));
                }
                r("general/rotate-pdf", vec![file("fileInput", one()?), text("angle", angle)], "girado", "pdf")
            }
            PdfOp::Compress { level } => r("misc/compress-pdf", vec![file("fileInput", one()?), text("optimizeLevel", (*level).clamp(1, 9))], "comprimido", "pdf"),
            PdfOp::Repair => r("misc/repair", vec![file("fileInput", one()?)], "reparado", "pdf"),
            PdfOp::Ocr { langs } => {
                let mut parts = vec![file("fileInput", one()?), text("ocrType", "skip-text"), text("ocrRenderType", "hocr")];
                let langs: Vec<&String> = langs.iter().filter(|l| ["spa", "eng"].contains(&l.as_str())).collect();
                if langs.is_empty() {
                    return Err(PdfError::Rejected("Elige al menos un idioma para el OCR.".into()));
                }
                parts.extend(langs.into_iter().map(|l| text("languages", l)));
                r("misc/ocr-pdf", parts, "ocr", "pdf")
            }
            PdfOp::Watermark { text: t, opacity } => {
                if t.trim().is_empty() {
                    return Err(PdfError::Rejected("Escribe el texto de la marca de agua.".into()));
                }
                r("security/add-watermark", vec![
                    file("fileInput", one()?), text("watermarkType", "text"), text("watermarkText", t), text("alphabet", "roman"),
                    text("fontSize", 40), text("rotation", 45), text("opacity", opacity.clamp(0.05, 1.0)), text("customColor", "#808080"),
                    text("widthSpacer", 50), text("heightSpacer", 50),
                ], "marca-de-agua", "pdf")
            }
            PdfOp::PageNumbers { position, start } => r("misc/add-page-numbers", vec![
                file("fileInput", one()?), text("position", (*position).clamp(1, 9)), text("startingNumber", (*start).max(1)),
                text("customMargin", "medium"), text("fontSize", 12), text("fontType", "helvetica"),
            ], "numerado", "pdf"),
            PdfOp::RedactText { words } => {
                let words: Vec<&str> = words.iter().map(|w| w.trim()).filter(|w| !w.is_empty()).collect();
                if words.is_empty() {
                    return Err(PdfError::Rejected("Escribe al menos una palabra que censurar.".into()));
                }
                r("security/auto-redact", vec![
                    file("fileInput", one()?), text("listOfText", words.join("\n")), text("useRegex", false),
                    text("wholeWordSearch", false), text("redactColor", "#000000"), text("customPadding", 0.1), text("convertPDFToImage", false),
                ], "censurado", "pdf")
            }
            PdfOp::RedactAreas { areas } => {
                if areas.is_empty() {
                    return Err(PdfError::Rejected("Marca al menos una zona que censurar.".into()));
                }
                let mut parts = vec![file("fileInput", one()?), text("convertPDFToImage", true), text("pageRedactionColor", "#000000")];
                for (i, a) in areas.iter().enumerate() {
                    parts.extend([
                        text(&format!("redactions[{i}].page"), a.page), text(&format!("redactions[{i}].x"), a.x), text(&format!("redactions[{i}].y"), a.y),
                        text(&format!("redactions[{i}].width"), a.width), text(&format!("redactions[{i}].height"), a.height),
                        text(&format!("redactions[{i}].color"), "#000000"),
                    ]);
                }
                r("security/redact", parts, "censurado", "pdf")
            }
            PdfOp::Protect { password } => {
                if password.is_empty() {
                    return Err(PdfError::Rejected("Escribe una contraseña.".into()));
                }
                r("security/add-password", vec![file("fileInput", one()?), text("password", password), text("ownerPassword", password), text("keyLength", 256)], "protegido", "pdf")
            }
            PdfOp::Unprotect { password } => r("security/remove-password", vec![file("fileInput", one()?), text("password", password)], "sin-contrasena", "pdf"),
            PdfOp::SignImage { image, page, x, y, height } => r("misc/add-stamp", vec![
                file("fileInput", one()?), text("stampType", "image"), file("stampImage", image), text("pageNumbers", page),
                text("overrideX", x), text("overrideY", y), text("fontSize", height), text("opacity", 1), text("rotation", 0),
                text("position", 1), text("customMargin", "medium"),
            ], "firmado", "pdf"),
            PdfOp::SignCert { p12, password, reason } => r("security/cert-sign", vec![
                file("fileInput", one()?), text("certType", "PKCS12"), file("p12File", p12), text("password", password),
                text("showSignature", false), text("reason", reason), text("showLogo", false),
            ], "firmado", "pdf"),
            PdfOp::ToImages { format, dpi } => {
                let f = if format == "jpg" { "jpg" } else { "png" };
                let ext = if f == "jpg" { "jpg" } else { "png" };
                r("convert/pdf/img", vec![
                    file("fileInput", one()?), text("imageFormat", f), text("singleOrMultiple", "multiple"),
                    text("colorType", "color"), text("dpi", (*dpi).clamp(36, 600)),
                ], "pagina", ext)
            }
            PdfOp::FromImages => {
                let mut parts: Vec<Part> = inputs.iter().map(|p| file("fileInput", p)).collect();
                parts.extend([text("fitOption", "fitDocumentToImage"), text("colorType", "color"), text("autoRotate", false)]);
                r("convert/img/pdf", parts, "", "pdf")
            }
            PdfOp::ToWord => r("convert/pdf/word", vec![file("fileInput", one()?), text("outputFormat", "docx")], "", "docx"),
            PdfOp::ToPowerPoint => r("convert/pdf/presentation", vec![file("fileInput", one()?), text("outputFormat", "pptx")], "", "pptx"),
            PdfOp::ToExcel => r("convert/pdf/xlsx", vec![file("fileInput", one()?)], "", "xlsx"),
            PdfOp::FromOffice => r("convert/file/pdf", vec![file("fileInput", one()?)], "", "pdf"),
            PdfOp::FromHtml => r("convert/html/pdf", vec![file("fileInput", one()?), text("zoom", 1)], "", "pdf"),
        }
    }
}

impl From<PdfError> for JobError {
    fn from(e: PdfError) -> Self {
        match e {
            PdfError::Cancelled => JobError::Cancelled,
            other => JobError::Failed(other.to_string()),
        }
    }
}

/// Saca cada documento del ZIP a un nombre reservado. Los nombres internos no se usan como rutas.
fn unzip_outputs(zip_path: &Path, dir: &Path, stem: &str, suffix: &str, ext: &str, track: &dyn Fn(PathBuf)) -> Result<usize, JobError> {
    let mut z = zip::ZipArchive::new(std::fs::File::open(zip_path)?).map_err(|e| JobError::Failed(format!("Resultado ZIP no válido: {e}")))?;
    let mut names: Vec<(String, usize)> = (0..z.len())
        .filter_map(|i| z.by_index(i).ok().filter(|f| f.is_file()).map(|f| (f.name().to_string(), i)))
        .collect();
    // Orden natural: pagina2 antes que pagina10.
    names.sort_by_key(|(n, _)| {
        let digits: String = n.chars().rev().skip_while(|c| !c.is_ascii_digit()).take_while(|c| c.is_ascii_digit()).collect::<Vec<_>>().into_iter().rev().collect();
        (digits.parse::<u64>().unwrap_or(0), n.clone())
    });
    for (n, (_, i)) in names.iter().enumerate() {
        let mut f = z.by_index(*i).map_err(|e| JobError::Failed(e.to_string()))?;
        let reserved = crate::output::reserve(dir, stem, &format!("{suffix}-{}", n + 1), ext)?;
        track(reserved.clone());
        std::io::copy(&mut f, &mut std::fs::File::create(&reserved)?)?;
    }
    Ok(names.len())
}

fn stem_of(p: &Path) -> String {
    p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "documento".into())
}

fn name_of(p: &Path) -> String {
    p.file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default()
}

/// Nombre por defecto al unir: «A + B», «A + B + C» o «A + B + C y 2 más», sin pasar de ~100 caracteres.
pub fn merged_stem(inputs: &[PathBuf]) -> String {
    let stems: Vec<String> = inputs.iter().map(|p| stem_of(p)).collect();
    let shown = if stems.len() <= 3 { stems.len() } else { 3 };
    let mut s = stems[..shown].join(" + ");
    if stems.len() > shown {
        s.push_str(&format!(" y {} más", stems.len() - shown));
    }
    if s.chars().count() > 100 {
        s = format!("{} y {} más", stems[0].chars().take(60).collect::<String>(), stems.len() - 1);
    }
    crate::download::progress::safe_stem(&s)
}

/// «A.pdf y B.pdf», «A.pdf, B.pdf y C.pdf», «A.pdf, B.pdf y 3 más».
pub fn list_names(inputs: &[PathBuf]) -> String {
    let names: Vec<String> = inputs.iter().map(|p| name_of(p)).collect();
    match names.len() {
        0 => String::new(),
        1 => names[0].clone(),
        2 | 3 => format!("{} y {}", names[..names.len() - 1].join(", "), names[names.len() - 1]),
        n => format!("{}, {} y {} más", names[0], names[1], n - 2),
    }
}

/// Nombre que escribe el usuario: sin caracteres prohibidos y sin la extensión, si la ha puesto.
pub fn clean_name(name: &str, ext: &str) -> Option<String> {
    let t = name.trim();
    let t = t.strip_suffix(&format!(".{ext}")).or_else(|| t.strip_suffix(&format!(".{}", ext.to_uppercase()))).unwrap_or(t);
    let s = crate::download::progress::safe_stem(t);
    (!t.trim().is_empty()).then_some(s)
}

pub fn submit(svc: &Services, inputs: Vec<PathBuf>, op: PdfOp, out_dir: Option<PathBuf>, name: Option<String>) -> Result<JobId, PdfError> {
    if inputs.is_empty() {
        return Err(PdfError::Rejected("Elige un archivo.".into()));
    }
    for p in &inputs {
        let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("");
        if !p.is_file() {
            return Err(PdfError::Rejected(format!("No se encuentra {}", p.display())));
        }
        if !op.accepts(ext) {
            return Err(PdfError::Rejected(format!("Esta herramienta no admite archivos .{ext}")));
        }
    }
    if op.inputs() == Inputs::OnePdf && inputs.len() > 1 {
        return Err(PdfError::Rejected("Esta herramienta trabaja con un PDF cada vez.".into()));
    }
    // Errores de parámetros antes de encolar.
    let req = op.request(&inputs)?;
    drop(req);
    let first = inputs[0].clone();
    let dir = out_dir.or_else(|| first.parent().map(Path::to_path_buf)).unwrap_or_default();
    let ext = req_ext(&op, &inputs);
    let custom = name.as_deref().and_then(|n| clean_name(n, ext));
    let (stem, own_name) = match (&custom, &op) {
        (Some(c), _) => (c.clone(), true),
        (None, PdfOp::Merge) => (merged_stem(&inputs), true),
        (None, _) => (stem_of(&first), false),
    };
    let title = match &op {
        PdfOp::Merge => format!("Unir {}", list_names(&inputs)),
        PdfOp::FromImages if inputs.len() > 1 => format!("{} · {}", list_names(&inputs), label(&op)),
        _ => format!("{} · {}", name_of(&first), label(&op)),
    };
    let svc2 = svc.clone();
    Ok(svc.queue.submit("pdf", title, Box::new(move |ctx| {
        let _guard = svc2.pdf.begin_job();
        let client: PdfClient = svc2.pdf.ensure_started()?;
        ctx.set_progress(0.1);
        let work = JobDir::new(&svc2.paths)?;
        let req = op.request(&inputs)?;
        let raw = work.path().join("resultado.bin");
        let body = client.post(req.endpoint, &req.parts, &raw, &ctx.cancel_token())?;
        if ctx.is_cancelled() {
            return Err(JobError::Cancelled);
        }
        match body {
            Body::Zip => {
                let n = unzip_outputs(&raw, &dir, &stem, if req.suffix.is_empty() { "parte" } else { req.suffix }, req.ext, &|p| ctx.track_output(p))?;
                if n == 0 {
                    return Err(JobError::Failed("El motor no ha devuelto ningún documento.".into()));
                }
                Ok(())
            }
            Body::Single => {
                let reserved = crate::output::reserve(&dir, &stem, if own_name { "" } else { req.suffix }, req.ext)?;
                ctx.track_output(reserved.clone());
                crate::convert::finish_output(&raw, &reserved).map_err(|e| JobError::Failed(e.to_string()))
            }
        }
    })))
}

/// Extensión del resultado (para quitarla del nombre que escriba el usuario).
fn req_ext(op: &PdfOp, inputs: &[PathBuf]) -> &'static str {
    op.request(inputs).map(|r| r.ext).unwrap_or("pdf")
}

pub fn label(op: &PdfOp) -> &'static str {
    match op {
        PdfOp::Merge => "Unir",
        PdfOp::Split { .. } => "Dividir",
        PdfOp::Extract { .. } => "Extraer páginas",
        PdfOp::Reorder { .. } => "Ordenar páginas",
        PdfOp::Remove { .. } => "Quitar páginas",
        PdfOp::Rotate { .. } => "Girar",
        PdfOp::Compress { .. } => "Comprimir",
        PdfOp::Repair => "Reparar",
        PdfOp::Ocr { .. } => "OCR",
        PdfOp::Watermark { .. } => "Marca de agua",
        PdfOp::PageNumbers { .. } => "Numerar páginas",
        PdfOp::RedactText { .. } | PdfOp::RedactAreas { .. } => "Censurar",
        PdfOp::Protect { .. } => "Proteger",
        PdfOp::Unprotect { .. } => "Quitar contraseña",
        PdfOp::SignImage { .. } | PdfOp::SignCert { .. } => "Firmar",
        PdfOp::ToImages { .. } => "PDF a imágenes",
        PdfOp::FromImages => "Imágenes a PDF",
        PdfOp::ToWord => "PDF a Word",
        PdfOp::ToPowerPoint => "PDF a PowerPoint",
        PdfOp::ToExcel => "PDF a Excel",
        PdfOp::FromOffice => "Office a PDF",
        PdfOp::FromHtml => "HTML a PDF",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pages_accept_numbers_and_increasing_ranges_only() {
        assert_eq!(check_pages(" 1, 3-5 ,7").unwrap(), "1,3-5,7");
        for bad in ["", "5-2", "0", "a", "1;2", "2n+1", "all", "-3", "1--2"] {
            assert!(check_pages(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn debug_never_prints_secrets() {
        let op = PdfOp::Protect { password: "hunter2".into() };
        assert_eq!(format!("{op:?}"), "protect");
        let op: PdfOp = serde_json::from_str(r#"{"op":"redactText","words":["DNI 1234"]}"#).unwrap();
        assert!(!format!("{op:?}").contains("1234"));
    }

    #[test]
    fn ops_deserialize_from_the_ui_shape() {
        let op: PdfOp = serde_json::from_str(r#"{"op":"split","afterPages":"2"}"#).unwrap();
        assert_eq!(op.key(), "split");
        let op: PdfOp = serde_json::from_str(r#"{"op":"redactAreas","areas":[{"page":1,"x":1,"y":2,"width":3,"height":4}]}"#).unwrap();
        assert_eq!(op.key(), "redactAreas");
    }

    #[test]
    fn merged_names_list_the_inputs() {
        let p = |v: &[&str]| v.iter().map(|s| PathBuf::from(format!("C:/d/{s}.pdf"))).collect::<Vec<_>>();
        assert_eq!(merged_stem(&p(&["Factura", "Recibo"])), "Factura + Recibo");
        assert_eq!(merged_stem(&p(&["a", "b", "c"])), "a + b + c");
        assert_eq!(merged_stem(&p(&["a", "b", "c", "d", "e"])), "a + b + c y 2 más");
        assert!(merged_stem(&p(&[&"x".repeat(90), &"y".repeat(90)])).chars().count() <= 100);
        assert_eq!(list_names(&p(&["a", "b"])), "a.pdf y b.pdf");
        assert_eq!(list_names(&p(&["a", "b", "c"])), "a.pdf, b.pdf y c.pdf");
        assert_eq!(list_names(&p(&["a", "b", "c", "d"])), "a.pdf, b.pdf y 2 más");
    }

    #[test]
    fn custom_names_are_cleaned() {
        assert_eq!(clean_name("Contrato final.pdf", "pdf").as_deref(), Some("Contrato final"));
        assert_eq!(clean_name("  a/b:c  ", "pdf").as_deref(), Some("a b c"));
        assert_eq!(clean_name("   ", "pdf"), None);
        assert_eq!(clean_name("informe.PDF", "pdf").as_deref(), Some("informe"));
    }

    #[test]
    fn requests_validate_parameters() {
        let p = vec![PathBuf::from("a.pdf")];
        assert!(PdfOp::Rotate { angle: 45 }.request(&p).is_err());
        assert!(PdfOp::Merge.request(&p).is_err());
        assert!(PdfOp::Ocr { langs: vec!["xx".into()] }.request(&p).is_err());
        assert_eq!(PdfOp::Rotate { angle: 90 }.request(&p).unwrap().endpoint, "general/rotate-pdf");
        assert!(PdfOp::FromImages.accepts("JPG") && !PdfOp::Merge.accepts("docx"));
    }
}
