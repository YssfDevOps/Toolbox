//! Documentos: pandoc para formatos de marcado y LibreOffice para ofimática.
use crate::jobs::process::{self, ProcessSpec};
use crate::jobs::{JobCtx, JobError};
use crate::services::Services;
use std::ffi::OsString;
use std::path::{Path, PathBuf};

pub fn pandoc_from(ext: &str) -> &'static str {
    match ext {
        "html" | "htm" => "html",
        "epub" => "epub",
        "tex" => "latex",
        _ => "markdown",
    }
}

pub fn pandoc_to(target: &str) -> (&'static str, bool) {
    match target {
        "md" => ("gfm", false),
        "html" => ("html5", true),
        "docx" => ("docx", false),
        "odt" => ("odt", false),
        "epub" => ("epub3", false),
        "rtf" => ("rtf", true),
        "txt" => ("plain", false),
        "tex" => ("latex", true),
        _ => ("plain", false),
    }
}

pub fn pandoc_args(src_ext: &str, target: &str) -> Vec<OsString> {
    let (to, standalone) = pandoc_to(target);
    let mut a: Vec<OsString> = vec!["--sandbox".into(), "-f".into(), pandoc_from(src_ext).into(), "-t".into(), to.into()];
    if standalone {
        a.push("--standalone".into());
    }
    if target == "epub" {
        a.extend(["--metadata", "title=Documento"].map(OsString::from));
    }
    a.extend(["-o".into(), format!("out.{target}").into(), format!("in.{src_ext}").into()]);
    a
}

/// URL `file:///` con los caracteres no seguros codificados, para `-env:UserInstallation`.
pub fn file_url(path: &Path) -> String {
    let s = path.to_string_lossy().replace('\\', "/");
    let mut out = String::from("file:///");
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'/' | b':' | b'-' | b'.' | b'_' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

pub fn soffice_args(src_ext: &str, target: &str, work: &Path) -> Vec<OsString> {
    let filter = match (src_ext, target) {
        (_, "csv") => "csv:Text - txt - csv (StarCalc):44,34,76,1",
        (_, "txt") => "txt:Text (encoded):UTF8",
        _ => target,
    };
    let mut a: Vec<OsString> = vec![
        "--headless".into(), "--norestore".into(), "--nolockcheck".into(), "--nodefault".into(), "--nologo".into(),
        format!("-env:UserInstallation={}", file_url(&work.join("profile"))).into(),
    ];
    if src_ext == "csv" {
        a.push("--infilter=CSV:44,34,76,1".into());
    }
    a.extend(["--convert-to".into(), filter.into(), "--outdir".into(), work.join("out").into_os_string(), format!("in.{src_ext}").into()]);
    a
}

pub fn convert(ctx: &JobCtx, svc: &Services, input: &Path, target: &str, work: &Path, libreoffice: bool) -> Result<PathBuf, JobError> {
    let ext = input.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    std::fs::copy(input, work.join(format!("in.{ext}")))?;
    let (exe, args, out) = if libreoffice {
        (svc.engines.resolve("soffice")?, soffice_args(&ext, target, work), work.join("out").join(format!("in.{target}")))
    } else {
        (svc.engines.resolve("pandoc")?, pandoc_args(&ext, target), work.join(format!("out.{target}")))
    };
    let spec = ProcessSpec { exe, args, cwd: work.to_path_buf(), env: vec![] };
    process::run(spec, |_| {}, ctx.cancel_token())?;
    if !out.is_file() {
        return Err(JobError::Failed("El conversor terminó sin producir el archivo. ¿Está dañado o protegido?".into()));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pandoc_runs_sandboxed_with_neutral_names() {
        let a = pandoc_args("md", "docx");
        assert_eq!(a[0], "--sandbox");
        assert!(a.ends_with(&["-o".into(), "out.docx".into(), "in.md".into()]));
    }

    #[test]
    fn libreoffice_profile_url_is_encoded() {
        assert_eq!(file_url(Path::new(r"C:\Users\José M\p")), "file:///C:/Users/Jos%C3%A9%20M/p");
    }

    #[test]
    fn csv_keeps_utf8_and_commas() {
        let a = soffice_args("xlsx", "csv", Path::new(r"C:\t"));
        assert!(a.contains(&OsString::from("csv:Text - txt - csv (StarCalc):44,34,76,1")));
    }
}
