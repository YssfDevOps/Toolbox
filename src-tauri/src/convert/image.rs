//! Imágenes con ImageMagick, con política segura y nombres neutros.
use crate::jobs::process::{self, ProcessSpec};
use crate::jobs::{JobCtx, JobError};
use crate::services::Services;
use std::ffi::OsString;
use std::path::{Path, PathBuf};

const MULTI_FRAME: &[&str] = &["gif", "tiff", "tif", "ico", "webp", "avif", "heic", "heif"];
const ANIMATED_OUT: &[&str] = &["gif", "webp"];

/// La imagen se copia como `in.<ext>`: ImageMagick interpreta `[0]`, `%d` o `@` en los nombres.
pub fn args(src_ext: &str, target: &str) -> Vec<OsString> {
    let mut input = format!("in.{src_ext}");
    if MULTI_FRAME.contains(&src_ext) && !ANIMATED_OUT.contains(&target) {
        input.push_str("[0]");
    }
    let mut a: Vec<OsString> = vec![input.into(), "-auto-orient".into()];
    if target == "ico" {
        a.extend(["-resize", "256x256>"].map(OsString::from));
    }
    if target == "jpg" {
        a.extend(["-background", "white", "-flatten", "-quality", "90"].map(OsString::from));
    }
    a.push(format!("out.{target}").into());
    a
}

pub fn convert(ctx: &JobCtx, svc: &Services, input: &Path, target: &str, work: &Path) -> Result<PathBuf, JobError> {
    let ext = input.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    std::fs::copy(input, work.join(format!("in.{ext}")))?;
    let config = svc.magick_config_dir()?;
    let spec = ProcessSpec {
        exe: svc.engines.resolve("magick")?,
        args: args(&ext, target),
        cwd: work.to_path_buf(),
        env: vec![
            ("MAGICK_CONFIGURE_PATH".into(), config.into_os_string()),
            ("MAGICK_TEMPORARY_PATH".into(), work.as_os_str().to_owned()),
        ],
    };
    process::run(spec, |_| {}, ctx.cancel_token()).map_err(|e| match e {
        process::ProcessError::Failed { .. } => JobError::Failed("ImageMagick no ha podido leer o convertir esta imagen.".into()),
        other => other.into(),
    })?;
    Ok(work.join(format!("out.{target}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_frame_only_for_still_targets() {
        assert_eq!(args("gif", "png")[0], "in.gif[0]");
        assert_eq!(args("gif", "webp")[0], "in.gif");
        assert_eq!(args("png", "jpg")[0], "in.png");
    }

    #[test]
    fn icons_are_capped_at_256() {
        let a = args("png", "ico");
        assert!(a.contains(&OsString::from("256x256>")));
        assert_eq!(a.last().unwrap(), "out.ico");
    }
}
