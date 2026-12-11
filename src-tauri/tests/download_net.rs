#![cfg(feature = "engine-tests")]
//! Usa la red: solo se ejecuta con LT_NET_TESTS=1. Vídeo CC BY de la Blender Foundation.
mod common;
use common::*;
use local_toolbox_lib::download::{self, args::{Choice, Format}};
use local_toolbox_lib::jobs::JobState;

const URL: &str = "https://www.youtube.com/watch?v=aqz-KE-bpKQ";

fn enabled() -> bool {
    std::env::var("LT_NET_TESTS").as_deref() == Ok("1")
}

#[test]
fn probe_then_mp4_480_and_mp3() {
    if !enabled() {
        return;
    }
    let svc = services();
    let info = download::probe(&svc, URL).expect("probe");
    assert!(info.title.contains("Big Buck Bunny"), "{}", info.title);
    assert!(info.heights.contains(&480), "{:?}", info.heights);
    let dir = tempfile::tempdir().unwrap();
    for (format, ext) in [(Format::Mp4, "mp4"), (Format::Mp3, "mp3")] {
        let id = download::submit(&svc, URL, &info.title, Choice { format, max_height: Some(480) }, dir.path().to_path_buf()).unwrap();
        let v = wait(&svc, id);
        assert_eq!(v.state, JobState::Done, "{ext}: {:?}", v.error);
        let out = &v.outputs[0];
        assert_eq!(out.extension().unwrap(), ext);
        assert!(std::fs::metadata(out).unwrap().len() > 1_000_000);
    }
    let probe = std::process::Command::new(tool(&svc, "ffprobe"))
        .args(["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=height,codec_name", "-of", "csv=p=0"])
        .arg(std::fs::read_dir(dir.path()).unwrap().flatten().map(|e| e.path()).find(|p| p.extension().unwrap() == "mp4").unwrap())
        .output().unwrap();
    let s = String::from_utf8_lossy(&probe.stdout);
    assert!(s.contains("480"), "{s}");
}

#[test]
fn private_or_bad_links_explain() {
    if !enabled() {
        return;
    }
    let svc = services();
    let e = download::probe(&svc, "https://example.org/no-es-un-video").unwrap_err();
    assert!(!e.is_empty() && !e.contains("yt-dlp no se ha podido leer"), "{e}");
}
