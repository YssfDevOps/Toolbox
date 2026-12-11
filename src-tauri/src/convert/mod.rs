//! Convertir: elige motor, reserva la salida y encola el trabajo.
pub mod catalog;
pub mod document;
pub mod ffmpeg;
pub mod image;

use crate::jobs::{JobError, JobId};
use crate::services::Services;
use crate::temp::JobDir;
use catalog::{targets_for, Engine};
use std::path::{Path, PathBuf};

#[derive(Debug, thiserror::Error, PartialEq)]
pub enum ConvertError {
    #[error("No se encuentra el archivo {0}")]
    NotFound(String),
    #[error("No se puede convertir {0} a {1}")]
    Unsupported(String, String),
}

/// Mueve el resultado al nombre reservado (sobre el archivo vacío que lo reserva).
pub fn finish_output(produced: &Path, reserved: &Path) -> std::io::Result<()> {
    if std::fs::metadata(produced)?.len() == 0 {
        return Err(std::io::Error::other("El resultado está vacío"));
    }
    std::fs::rename(produced, reserved).or_else(|_| std::fs::copy(produced, reserved).map(|_| ()))
}

pub fn submit(svc: &Services, input: PathBuf, target_ext: &str, out_dir: Option<PathBuf>) -> Result<JobId, ConvertError> {
    let name = input.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if !input.is_file() {
        return Err(ConvertError::NotFound(name));
    }
    let ext = input.extension().and_then(|e| e.to_str()).unwrap_or("").to_string();
    let target = targets_for(&ext)
        .into_iter()
        .find(|t| t.ext.eq_ignore_ascii_case(target_ext))
        .ok_or_else(|| ConvertError::Unsupported(name.clone(), target_ext.to_uppercase()))?;
    let dir = out_dir.or_else(|| input.parent().map(Path::to_path_buf)).unwrap_or_default();
    let stem = input.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "archivo".into());
    let svc2 = svc.clone();
    let title = format!("{name} → {}", target.ext.to_uppercase());
    Ok(svc.queue.submit("convert", title, Box::new(move |ctx| {
        let work = JobDir::new(&svc2.paths)?;
        let reserved = crate::output::reserve(&dir, &stem, "", target.ext)?;
        ctx.track_output(reserved.clone());
        let produced = match target.engine {
            Engine::Ffmpeg => ffmpeg::convert(ctx, &svc2, &input, target.ext, work.path())?,
            Engine::Magick => image::convert(ctx, &svc2, &input, target.ext, work.path())?,
            Engine::Pandoc => document::convert(ctx, &svc2, &input, target.ext, work.path(), false)?,
            Engine::LibreOffice => document::convert(ctx, &svc2, &input, target.ext, work.path(), true)?,
        };
        if ctx.is_cancelled() {
            return Err(JobError::Cancelled);
        }
        finish_output(&produced, &reserved).map_err(|e| JobError::Failed(e.to_string()))
    })))
}
