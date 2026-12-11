//! Argumentos de yt-dlp. La URL va siempre después de `--` y la configuración del usuario se ignora.
use std::ffi::OsString;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Mp4,
    Mp3,
}

#[derive(Debug, Clone, Copy, PartialEq, serde::Deserialize, serde::Serialize)]
pub struct Choice {
    pub format: Format,
    /// Altura máxima en píxeles; `None` es la mejor disponible.
    pub max_height: Option<u32>,
}

pub struct Tools {
    pub ytdlp: PathBuf,
    pub ffmpeg_dir: PathBuf,
    pub deno: Option<PathBuf>,
}

#[derive(Debug, PartialEq, thiserror::Error)]
pub enum UrlError {
    #[error("Pega un enlace que empiece por http:// o https://")]
    NotHttp,
}

/// Solo enlaces web normales: nada de rutas locales, opciones ni otros protocolos.
pub fn validate(url: &str) -> Result<String, UrlError> {
    let u = url.trim();
    let lower = u.to_ascii_lowercase();
    let rest = lower.strip_prefix("https://").or_else(|| lower.strip_prefix("http://")).ok_or(UrlError::NotHttp)?;
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    if host.is_empty() || u.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(UrlError::NotHttp);
    }
    Ok(u.to_string())
}

fn common(tools: &Tools) -> Vec<OsString> {
    let mut a: Vec<OsString> = [
        "--ignore-config", "--no-playlist", "--no-update", "--no-cookies", "--no-cookies-from-browser",
        "--no-mtime", "--no-cache-dir", "--windows-filenames", "--no-warnings", "--no-color",
    ]
    .map(OsString::from)
    .to_vec();
    a.extend(["--ffmpeg-location".into(), tools.ffmpeg_dir.clone().into_os_string()]);
    if let Some(deno) = &tools.deno {
        let mut rt = OsString::from("deno:");
        rt.push(deno);
        a.extend(["--no-js-runtimes".into(), "--js-runtimes".into(), rt]);
    }
    a
}

pub fn probe(url: &str, tools: &Tools) -> Vec<OsString> {
    let mut a = common(tools);
    a.extend(["--skip-download", "--dump-single-json", "--", url].map(OsString::from));
    a
}

pub fn build(url: &str, choice: Choice, tools: &Tools, work: &Path) -> Vec<OsString> {
    let mut a = common(tools);
    a.extend(["--downloader", "native", "--newline", "--progress-template"].map(OsString::from));
    a.push("download:LTP %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s".into());
    a.extend(["--print".into(), "after_move:LTF %(filepath)s".into(), "-P".into(), work.as_os_str().to_owned(), "-o".into(), "media.%(ext)s".into()]);
    match choice.format {
        Format::Mp3 => a.extend(["-f", "ba/b", "-x", "--audio-format", "mp3", "--audio-quality", "0"].map(OsString::from)),
        Format::Mp4 => {
            let sort = match choice.max_height {
                Some(h) => format!("res:{h},vcodec:h264,acodec:aac"),
                None => "vcodec:h264,acodec:aac".into(),
            };
            let fmt = match choice.max_height {
                Some(h) => format!("bv*[height<={h}]+ba/b[height<={h}]/bv*+ba/b"),
                None => "bv*+ba/b".into(),
            };
            a.extend(["-f".into(), fmt.into(), "-S".into(), sort.into(), "--merge-output-format".into(), "mp4".into(), "--remux-video".into(), "mp4".into()]);
        }
    }
    a.extend(["--".into(), url.into()]);
    a
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tools() -> Tools {
        Tools { ytdlp: "y.exe".into(), ffmpeg_dir: r"C:\e\ffmpeg\bin".into(), deno: Some(r"C:\e\deno\deno.exe".into()) }
    }
    fn s(a: &[OsString]) -> Vec<String> {
        a.iter().map(|x| x.to_string_lossy().into_owned()).collect()
    }

    #[test]
    fn rejects_non_http_urls() {
        for bad in ["", "   ", "file:///C:/x.mp4", "--exec calc", "ftp://a/b", "https://", "https://a b", "javascript:alert(1)"] {
            assert_eq!(validate(bad), Err(UrlError::NotHttp), "{bad}");
        }
        assert_eq!(validate("  https://example.org/v?id=1 ").unwrap(), "https://example.org/v?id=1");
    }

    #[test]
    fn url_follows_double_dash() {
        let a = s(&build("https://e.org/--exec", Choice { format: Format::Mp4, max_height: None }, &tools(), Path::new("C:\\w")));
        assert_eq!(&a[a.len() - 2..], ["--", "https://e.org/--exec"]);
        let p = s(&probe("https://e.org/x", &tools()));
        assert_eq!(&p[p.len() - 2..], ["--", "https://e.org/x"]);
    }

    #[test]
    fn never_passes_cookies_and_ignores_user_config() {
        let a = s(&build("https://e.org", Choice { format: Format::Mp4, max_height: None }, &tools(), Path::new("C:\\w")));
        assert!(a.contains(&"--ignore-config".into()) && a.contains(&"--no-cookies".into()) && a.contains(&"--no-update".into()));
        assert!(!a.iter().any(|x| x == "--cookies" || x == "--cookies-from-browser" || x == "--exec"));
    }

    #[test]
    fn mp3_extracts_audio() {
        let a = s(&build("https://e.org", Choice { format: Format::Mp3, max_height: None }, &tools(), Path::new("C:\\w")));
        assert!(a.windows(2).any(|w| w == ["--audio-format", "mp3"]));
        assert!(a.contains(&"-x".into()));
    }

    #[test]
    fn height_limit_is_applied() {
        let a = s(&build("https://e.org", Choice { format: Format::Mp4, max_height: Some(1080) }, &tools(), Path::new("C:\\w")));
        assert!(a.contains(&"bv*[height<=1080]+ba/b[height<=1080]/bv*+ba/b".into()));
        assert!(a.windows(2).any(|w| w == ["--downloader", "native"]));
    }
}
