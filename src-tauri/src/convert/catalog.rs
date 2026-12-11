//! Qué se puede convertir en qué, y con qué motor.
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Engine {
    Ffmpeg,
    Magick,
    Pandoc,
    LibreOffice,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    pub ext: &'static str,
    pub engine: Engine,
    pub label: &'static str,
}

pub const VIDEO: &[&str] = &["mp4", "mkv", "webm", "mov", "avi", "m4v", "wmv", "flv", "mpg", "ts"];
pub const AUDIO: &[&str] = &["mp3", "m4a", "aac", "wav", "flac", "ogg", "opus", "wma", "aiff"];
pub const IMAGE: &[&str] = &["jpg", "jpeg", "png", "webp", "avif", "heic", "heif", "tif", "tiff", "bmp", "gif", "ico", "svg", "jxl"];
pub const MARKUP: &[&str] = &["md", "markdown", "html", "htm", "epub", "tex", "txt"];
pub const TEXT_DOC: &[&str] = &["docx", "odt", "rtf", "doc"];
pub const SHEET: &[&str] = &["xlsx", "xls", "ods", "csv"];
pub const SLIDES: &[&str] = &["pptx", "ppt", "odp"];

const VIDEO_OUT: &[(&str, &str)] = &[("mp4", "Vídeo MP4"), ("mkv", "Vídeo MKV"), ("webm", "Vídeo WebM"), ("mov", "Vídeo MOV"), ("avi", "Vídeo AVI"), ("gif", "GIF animado")];
const AUDIO_OUT: &[(&str, &str)] = &[("mp3", "Audio MP3"), ("m4a", "Audio M4A (AAC)"), ("wav", "Audio WAV"), ("flac", "Audio FLAC"), ("ogg", "Audio OGG"), ("opus", "Audio Opus")];
const IMAGE_OUT: &[(&str, &str)] = &[("jpg", "Imagen JPG"), ("png", "Imagen PNG"), ("webp", "Imagen WebP"), ("avif", "Imagen AVIF"), ("tiff", "Imagen TIFF"), ("bmp", "Imagen BMP"), ("gif", "Imagen GIF"), ("ico", "Icono ICO"), ("jxl", "Imagen JPEG XL")];
const MARKUP_OUT: &[(&str, &str)] = &[("md", "Markdown"), ("html", "Página HTML"), ("docx", "Documento Word"), ("odt", "Documento ODT"), ("epub", "Libro EPUB"), ("rtf", "Texto RTF"), ("txt", "Texto plano"), ("tex", "LaTeX")];
const TEXT_DOC_OUT: &[(&str, &str)] = &[("pdf", "PDF"), ("docx", "Documento Word"), ("odt", "Documento ODT"), ("rtf", "Texto RTF"), ("txt", "Texto plano")];
const SHEET_OUT: &[(&str, &str)] = &[("xlsx", "Hoja Excel"), ("ods", "Hoja ODS"), ("csv", "CSV (UTF-8)"), ("pdf", "PDF")];
const SLIDES_OUT: &[(&str, &str)] = &[("pptx", "Presentación PowerPoint"), ("odp", "Presentación ODP"), ("pdf", "PDF")];

fn norm(ext: &str) -> &str {
    match ext {
        "jpeg" => "jpg",
        "tif" => "tiff",
        "heif" => "heic",
        "markdown" => "md",
        "htm" => "html",
        e => e,
    }
}

/// Destinos posibles para un archivo de extensión `ext` (sin punto, en cualquier caja).
pub fn targets_for(ext: &str) -> Vec<Target> {
    let lower = ext.trim_start_matches('.').to_ascii_lowercase();
    let ext = norm(&lower);
    let is = |list: &[&str]| list.iter().any(|e| norm(e) == ext);
    let mut out = Vec::new();
    let mut add = |list: &[(&'static str, &'static str)], engine: Engine| {
        for &(e, label) in list {
            if e != ext && !out.iter().any(|t: &Target| t.ext == e) {
                out.push(Target { ext: e, engine, label });
            }
        }
    };
    if is(VIDEO) {
        add(VIDEO_OUT, Engine::Ffmpeg);
        add(AUDIO_OUT, Engine::Ffmpeg);
    } else if is(AUDIO) {
        add(AUDIO_OUT, Engine::Ffmpeg);
    } else if ext == "gif" {
        add(&VIDEO_OUT[..3], Engine::Ffmpeg);
        add(IMAGE_OUT, Engine::Magick);
    } else if is(IMAGE) {
        add(IMAGE_OUT, Engine::Magick);
    } else if is(MARKUP) {
        add(MARKUP_OUT, Engine::Pandoc);
    } else if is(TEXT_DOC) {
        add(TEXT_DOC_OUT, Engine::LibreOffice);
    } else if is(SHEET) {
        add(SHEET_OUT, Engine::LibreOffice);
    } else if is(SLIDES) {
        add(SLIDES_OUT, Engine::LibreOffice);
    }
    out
}

/// Destinos comunes a todos los archivos dados.
pub fn common_targets(exts: &[String]) -> Vec<Target> {
    let mut iter = exts.iter().map(|e| targets_for(e));
    let Some(first) = iter.next() else { return vec![] };
    iter.fold(first, |acc, t| acc.into_iter().filter(|a| t.iter().any(|b| b.ext == a.ext)).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn exts(v: &[Target]) -> Vec<&'static str> {
        v.iter().map(|t| t.ext).collect()
    }

    #[test]
    fn mp4_offers_mp3() {
        let t = targets_for("MP4");
        let mp3 = t.iter().find(|t| t.ext == "mp3").unwrap();
        assert_eq!(mp3.engine, Engine::Ffmpeg);
        assert!(!exts(&t).contains(&"mp4"), "no se ofrece el mismo formato");
    }

    #[test]
    fn audio_only_offers_audio() {
        let t = exts(&targets_for("wav"));
        assert!(t.contains(&"mp3") && t.contains(&"flac"));
        assert!(!t.contains(&"mp4"));
    }

    #[test]
    fn unknown_extension_offers_nothing() {
        assert!(targets_for("xyz").is_empty());
        assert!(targets_for("").is_empty());
    }

    #[test]
    fn images_use_magick_and_heic_is_input_only() {
        let t = targets_for("heic");
        assert!(t.iter().all(|t| t.engine == Engine::Magick));
        assert!(exts(&t).contains(&"jpg"));
        assert!(!exts(&targets_for("png")).contains(&"heic"));
        assert!(!exts(&targets_for("jpeg")).contains(&"jpg"), "jpeg y jpg son el mismo formato");
    }

    #[test]
    fn gif_can_become_video_or_image() {
        let t = targets_for("gif");
        assert_eq!(t.iter().find(|t| t.ext == "mp4").unwrap().engine, Engine::Ffmpeg);
        assert_eq!(t.iter().find(|t| t.ext == "png").unwrap().engine, Engine::Magick);
    }

    #[test]
    fn documents_pick_the_right_engine() {
        assert_eq!(targets_for("md").iter().find(|t| t.ext == "docx").unwrap().engine, Engine::Pandoc);
        assert_eq!(targets_for("docx").iter().find(|t| t.ext == "pdf").unwrap().engine, Engine::LibreOffice);
        assert_eq!(targets_for("docx").iter().find(|t| t.ext == "odt").unwrap().engine, Engine::LibreOffice);
        assert_eq!(targets_for("xlsx").iter().find(|t| t.ext == "csv").unwrap().engine, Engine::LibreOffice);
        assert!(exts(&targets_for("pptx")).contains(&"pdf"));
    }

    #[test]
    fn markup_to_pdf_goes_through_libreoffice() {
        let t = targets_for("md");
        assert!(!exts(&t).contains(&"pdf"), "pandoc necesitaría LaTeX para PDF");
    }

    #[test]
    fn common_targets_intersects() {
        let t = common_targets(&["mp4".into(), "wav".into()]);
        assert!(exts(&t).contains(&"mp3"));
        assert!(!exts(&t).contains(&"mp4"));
        assert!(common_targets(&["mp4".into(), "docx".into()]).is_empty());
    }
}
