//! Audio y vídeo con ffmpeg.
use crate::jobs::process::{self, ProcessSpec};
use crate::jobs::{JobCtx, JobError};
use crate::services::Services;
use std::ffi::OsString;
use std::path::Path;

#[derive(Debug, Default, PartialEq)]
pub struct Probe {
    pub duration: Option<f64>,
    pub has_audio: bool,
    pub has_video: bool,
}

pub const AUDIO_TARGETS: &[&str] = &["mp3", "m4a", "wav", "flac", "ogg", "opus"];

/// Opciones de codificación para cada formato de salida.
pub fn codec_args(target: &str) -> Vec<&'static str> {
    match target {
        "mp3" => vec!["-vn", "-c:a", "libmp3lame", "-q:a", "2"],
        "m4a" => vec!["-vn", "-c:a", "aac", "-b:a", "192k"],
        "wav" => vec!["-vn", "-c:a", "pcm_s16le"],
        "flac" => vec!["-vn", "-c:a", "flac"],
        "ogg" => vec!["-vn", "-c:a", "libvorbis", "-q:a", "5"],
        "opus" => vec!["-vn", "-c:a", "libopus", "-b:a", "128k"],
        "mp4" | "mov" | "mkv" => vec!["-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"],
        "webm" => vec!["-c:v", "libvpx-vp9", "-crf", "32", "-b:v", "0", "-row-mt", "1", "-c:a", "libopus", "-b:a", "128k"],
        "avi" => vec!["-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "libmp3lame", "-q:a", "2"],
        "gif" => vec!["-an", "-vf", "fps=12,scale='min(720,iw)':-2:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse"],
        _ => vec![],
    }
}

/// Argumentos completos. La entrada va con `file:` para que ffmpeg no la lea como protocolo.
pub fn args(input: &Path, target: &str, out: &Path) -> Vec<OsString> {
    let mut a: Vec<OsString> = ["-hide_banner", "-nostdin", "-y", "-protocol_whitelist", "file,pipe", "-i"]
        .map(OsString::from)
        .to_vec();
    let mut src = OsString::from("file:");
    src.push(input.as_os_str());
    a.push(src);
    a.extend(codec_args(target).into_iter().map(OsString::from));
    a.extend(["-map_metadata", "0", "-progress", "pipe:1", "-nostats"].map(OsString::from));
    a.push(out.as_os_str().to_owned());
    a
}

/// Fracción completada a partir de una línea de `-progress`.
pub fn parse_progress(line: &str, duration: Option<f64>) -> Option<f32> {
    let total = duration.filter(|d| *d > 0.0)?;
    let us: f64 = line.strip_prefix("out_time_us=").or_else(|| line.strip_prefix("out_time_ms="))?.trim().parse().ok()?;
    Some(((us / 1_000_000.0) / total).clamp(0.0, 1.0) as f32)
}

pub fn parse_probe(json: &str) -> Probe {
    let v: serde_json::Value = serde_json::from_str(json).unwrap_or_default();
    let streams = v["streams"].as_array().cloned().unwrap_or_default();
    Probe {
        duration: v["format"]["duration"].as_str().and_then(|d| d.parse().ok()),
        has_audio: streams.iter().any(|s| s["codec_type"] == "audio"),
        has_video: streams.iter().any(|s| s["codec_type"] == "video"),
    }
}

pub fn probe(svc: &Services, input: &Path, cwd: &Path) -> Result<Probe, JobError> {
    let mut out = String::new();
    let mut src = OsString::from("file:");
    src.push(input.as_os_str());
    let spec = ProcessSpec {
        exe: svc.engines.resolve("ffprobe")?,
        args: vec![
            "-v".into(), "error".into(), "-protocol_whitelist".into(), "file,pipe".into(),
            "-show_entries".into(), "format=duration:stream=codec_type".into(), "-of".into(), "json".into(), src,
        ],
        cwd: cwd.to_path_buf(),
        env: vec![],
    };
    process::run(spec, |l| { out.push_str(l); out.push('\n'); }, Default::default())
        .map_err(|_| JobError::Failed("No se ha podido leer el archivo. ¿Es un audio o vídeo válido?".into()))?;
    Ok(parse_probe(&out))
}

pub fn convert(ctx: &JobCtx, svc: &Services, input: &Path, target: &str, work: &Path) -> Result<std::path::PathBuf, JobError> {
    let info = probe(svc, input, work)?;
    if AUDIO_TARGETS.contains(&target) && !info.has_audio {
        return Err(JobError::Failed("Este archivo no tiene audio.".into()));
    }
    if !AUDIO_TARGETS.contains(&target) && !info.has_video {
        return Err(JobError::Failed("Este archivo no tiene vídeo.".into()));
    }
    let out = work.join(format!("out.{target}"));
    let spec = ProcessSpec { exe: svc.engines.resolve("ffmpeg")?, args: args(input, target, &out), cwd: work.to_path_buf(), env: vec![] };
    process::run(spec, |l| {
        if let Some(p) = parse_progress(l, info.duration) {
            ctx.set_progress(p);
        }
    }, ctx.cancel_token())?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progress_parses_out_time() {
        assert_eq!(parse_progress("out_time_us=5000000", Some(10.0)), Some(0.5));
        assert_eq!(parse_progress("out_time_ms=20000000", Some(10.0)), Some(1.0));
        assert_eq!(parse_progress("out_time_us=N/A", Some(10.0)), None);
        assert_eq!(parse_progress("out_time_us=5000000", None), None);
        assert_eq!(parse_progress("frame=10", Some(10.0)), None);
    }

    #[test]
    fn input_is_prefixed_and_never_split() {
        let a = args(Path::new(r"C:\x\-ñ 100% [0].mp4"), "mp3", Path::new(r"C:\t\out.mp3"));
        assert!(a.contains(&OsString::from(r"file:C:\x\-ñ 100% [0].mp4")));
        assert_eq!(a.last().unwrap(), r"C:\t\out.mp3");
        assert!(a.contains(&OsString::from("libmp3lame")));
    }

    #[test]
    fn probe_reads_streams_and_duration() {
        let p = parse_probe(r#"{"streams":[{"codec_type":"video"}],"format":{"duration":"3.5"}}"#);
        assert_eq!(p, Probe { duration: Some(3.5), has_audio: false, has_video: true });
        assert_eq!(parse_probe("basura"), Probe::default());
    }
}
