//! Descargar: vídeo o audio de un enlace con yt-dlp, para uso personal.
pub mod args;
pub mod progress;
pub mod update;

use crate::jobs::process::{self, ProcessError, ProcessSpec};
use crate::jobs::{JobError, JobId};
use crate::services::Services;
use crate::temp::JobDir;
use args::{Choice, Format, Tools};
use progress::Line;
use std::path::PathBuf;

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaInfo {
    pub title: String,
    pub duration: Option<f64>,
    pub heights: Vec<u32>,
}

pub fn tools(svc: &Services) -> Result<Tools, JobError> {
    let ffmpeg = svc.engines.resolve("ffmpeg")?;
    Ok(Tools {
        ytdlp: update::YtdlpStore::new(svc).current()?,
        ffmpeg_dir: ffmpeg.parent().map(PathBuf::from).unwrap_or_default(),
        deno: svc.engines.resolve("deno").ok(),
    })
}

fn map_err(e: ProcessError) -> JobError {
    match e {
        ProcessError::Failed { tail, .. } => JobError::Failed(progress::explain(&tail)),
        other => other.into(),
    }
}

pub fn parse_info(json: &str) -> Option<MediaInfo> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    let mut heights: Vec<u32> = v["formats"]
        .as_array()
        .map(|f| f.iter().filter_map(|x| x["height"].as_u64()).map(|h| h as u32).collect())
        .unwrap_or_default();
    heights.sort_unstable_by(|a, b| b.cmp(a));
    heights.dedup();
    Some(MediaInfo { title: v["title"].as_str().unwrap_or("descarga").to_string(), duration: v["duration"].as_f64(), heights })
}

pub fn probe(svc: &Services, url: &str) -> Result<MediaInfo, String> {
    let url = args::validate(url).map_err(|e| e.to_string())?;
    let t = tools(svc).map_err(|e| e.to_string())?;
    let work = JobDir::new(&svc.paths).map_err(|e| e.to_string())?;
    let mut out = String::new();
    let spec = ProcessSpec { exe: t.ytdlp.clone(), args: args::probe(&url, &t), cwd: work.path().to_path_buf(), env: vec![] };
    process::run(spec, |l| out.push_str(l), Default::default()).map_err(|e| match map_err(e) {
        JobError::Failed(m) => m,
        JobError::Cancelled => "Cancelado".into(),
    })?;
    parse_info(&out).ok_or_else(|| "La respuesta de yt-dlp no se ha podido leer.".into())
}

pub fn submit(svc: &Services, url: &str, title: &str, choice: Choice, out_dir: PathBuf) -> Result<JobId, String> {
    let url = args::validate(url).map_err(|e| e.to_string())?;
    let stem = progress::safe_stem(title);
    let ext = match choice.format {
        Format::Mp4 => "mp4",
        Format::Mp3 => "mp3",
    };
    let svc2 = svc.clone();
    Ok(svc.queue.submit("download", format!("{stem}.{ext}"), Box::new(move |ctx| {
        let t = tools(&svc2)?;
        let work = JobDir::new(&svc2.paths)?;
        let mut final_path: Option<PathBuf> = None;
        let spec = ProcessSpec { exe: t.ytdlp.clone(), args: args::build(&url, choice, &t, work.path()), cwd: work.path().to_path_buf(), env: vec![] };
        process::run(spec, |l| match progress::parse(l) {
            Line::Progress(p) => ctx.set_progress(p * 0.97),
            Line::Final(p) => final_path = Some(PathBuf::from(p)),
            Line::Other => {}
        }, ctx.cancel_token()).map_err(map_err)?;
        let produced = final_path
            .filter(|p| p.starts_with(work.path()) && p.is_file())
            .ok_or_else(|| JobError::Failed("yt-dlp terminó sin dejar el archivo.".into()))?;
        let reserved = crate::output::reserve(&out_dir, &stem, "", ext)?;
        ctx.track_output(reserved.clone());
        crate::convert::finish_output(&produced, &reserved).map_err(|e| JobError::Failed(e.to_string()))
    })))
}

#[cfg(test)]
mod tests {
    #[test]
    fn info_lists_heights_once_from_highest() {
        let i = super::parse_info(r#"{"title":"T","duration":3.0,"formats":[{"height":720},{"height":1080},{"height":720},{}]}"#).unwrap();
        assert_eq!(i.heights, vec![1080, 720]);
        assert_eq!(i.title, "T");
    }
}
