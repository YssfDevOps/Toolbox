//! Mensajes del protocolo LocalSend v2 (github.com/localsend/protocol).
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const PORT: u16 = 53317;
pub const MULTICAST: std::net::Ipv4Addr = std::net::Ipv4Addr::new(224, 0, 0, 167);
pub const VERSION: &str = "2.1";
pub const BASE: &str = "/api/localsend/v2";

/// Datos de un dispositivo. Los campos desconocidos se ignoran y el tipo de dispositivo
/// se guarda como texto, así que los tipos nuevos no rompen nada.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    pub alias: String,
    #[serde(default = "default_version")]
    pub version: String,
    #[serde(default)]
    pub device_model: Option<String>,
    #[serde(default)]
    pub device_type: Option<String>,
    #[serde(default)]
    pub fingerprint: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub port: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub protocol: Option<String>,
    #[serde(default)]
    pub download: bool,
}

fn default_version() -> String {
    "2.0".into()
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Announcement {
    #[serde(flatten)]
    pub info: DeviceInfo,
    #[serde(default)]
    pub announce: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileMeta {
    pub id: String,
    pub file_name: String,
    pub size: u64,
    #[serde(default = "default_type")]
    pub file_type: String,
    #[serde(default)]
    pub sha256: Option<String>,
    #[serde(default, skip_serializing)]
    pub preview: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metadata: Option<serde_json::Value>,
}

fn default_type() -> String {
    "application/octet-stream".into()
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PrepareUploadRequest {
    pub info: DeviceInfo,
    pub files: BTreeMap<String, FileMeta>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrepareUploadResponse {
    pub session_id: String,
    pub files: BTreeMap<String, String>,
}

/// Nombre seguro para guardar en Windows lo que manda otro dispositivo: sin carpetas,
/// sin caracteres prohibidos, sin nombres reservados y con longitud limitada.
pub fn safe_name(name: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or("");
    let mut s: String = last
        .chars()
        .map(|c| if c.is_control() || r#"<>:"|?*"#.contains(c) { '_' } else { c })
        .collect();
    s = s.trim_matches(|c: char| c == '.' || c == ' ').to_string();
    let (stem, ext) = match s.rfind('.') {
        Some(i) if i > 0 && s.len() - i <= 16 => (s[..i].to_string(), s[i..].to_string()),
        _ => (s.clone(), String::new()),
    };
    let upper = stem.to_ascii_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL"].contains(&upper.as_str())
        || ((upper.starts_with("COM") || upper.starts_with("LPT")) && upper.len() == 4 && upper.as_bytes()[3].is_ascii_digit());
    let stem = if stem.is_empty() { "archivo".to_string() } else if reserved { format!("_{stem}") } else { stem };
    let max = 180usize.saturating_sub(ext.chars().count());
    let stem: String = stem.chars().take(max).collect();
    format!("{}{ext}", stem.trim_end_matches([' ', '.']))
}

/// Tipo MIME aproximado por extensión, para que el iPhone sepa si es foto o vídeo.
pub fn mime_for(name: &str) -> &'static str {
    match name.rsplit('.').next().unwrap_or("").to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "heic" => "image/heic",
        "heif" => "image/heif",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "mp4" => "video/mp4",
        "mov" => "video/quicktime",
        "m4v" => "video/x-m4v",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "pdf" => "application/pdf",
        "txt" => "text/plain",
        "zip" => "application/zip",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spec_examples_parse_and_roundtrip() {
        let a: Announcement = serde_json::from_str(
            r#"{"alias":"Nice Orange","version":"2.0","deviceModel":"Samsung","deviceType":"mobile","fingerprint":"random string","port":53317,"protocol":"https","download":true,"announce":true}"#,
        )
        .unwrap();
        assert!(a.announce);
        assert_eq!(a.info.port, Some(53317));
        let back: Announcement = serde_json::from_str(&serde_json::to_string(&a).unwrap()).unwrap();
        assert_eq!(back, a);

        let p: PrepareUploadRequest = serde_json::from_str(
            r#"{"info":{"alias":"Nice Orange","version":"2.0","deviceModel":"Samsung","deviceType":"mobile","fingerprint":"x","port":53317,"protocol":"https","download":true},
               "files":{"some file id":{"id":"some file id","fileName":"my image.png","size":324242,"fileType":"image/jpeg","sha256":"abc","preview":"data","metadata":{"modified":"2021-01-01T12:34:56Z"}},
                        "another file id":{"id":"another file id","fileName":"another image.jpg","size":1234,"fileType":"image/jpeg","sha256":"def","preview":"p"}}}"#,
        )
        .unwrap();
        assert_eq!(p.files["some file id"].size, 324242);
        let r: PrepareUploadResponse = serde_json::from_str(r#"{"sessionId":"s","files":{"a":"t1","b":"t2"}}"#).unwrap();
        assert_eq!(r.files["b"], "t2");
        // La vista previa nunca se reenvía.
        assert!(!serde_json::to_string(&p).unwrap().contains("preview"));
    }

    #[test]
    fn unknown_fields_and_new_device_types_are_accepted() {
        let a: Announcement = serde_json::from_str(r#"{"alias":"X","fingerprint":"f","deviceType":"watch","nuevo":{"a":1},"announce":false}"#).unwrap();
        assert_eq!(a.info.device_type.as_deref(), Some("watch"));
        assert_eq!(a.info.version, "2.0");
        assert!(!a.announce);
        let i: DeviceInfo = serde_json::from_str(r#"{"alias":"Y","deviceModel":null,"deviceType":null}"#).unwrap();
        assert_eq!(i.device_type, None);
    }

    #[test]
    fn safe_names_stay_inside_the_folder() {
        assert_eq!(safe_name(r"..\..\x.exe"), "x.exe");
        assert_eq!(safe_name("../../etc/passwd"), "passwd");
        assert_eq!(safe_name(r"C:\Windows\x.dll"), "x.dll");
        assert_eq!(safe_name("CON"), "_CON");
        assert_eq!(safe_name("con.txt"), "_con.txt");
        assert_eq!(safe_name("lpt1.jpg"), "_lpt1.jpg");
        assert_eq!(safe_name("a:b"), "a_b");
        assert_eq!(safe_name("a\u{0}b?.png"), "a_b_.png");
        assert_eq!(safe_name(""), "archivo");
        assert_eq!(safe_name("..."), "archivo");
        assert_eq!(safe_name(" foto .jpg. "), "foto.jpg");
        let long = format!("{}.jpg", "ñ".repeat(400));
        let s = safe_name(&long);
        assert!(s.ends_with(".jpg") && s.chars().count() <= 180, "{}", s.chars().count());
        assert_eq!(safe_name("IMG_0001.HEIC"), "IMG_0001.HEIC");
    }
}
