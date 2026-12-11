#![cfg(feature = "engine-tests")]
mod common;
use common::*;
use local_toolbox_lib::convert;
use local_toolbox_lib::jobs::JobState;

#[test]
fn mp4_to_mp3_with_hostile_name_keeps_original() {
    let svc = services();
    let dir = tempfile::tempdir().unwrap();
    let input = dir.path().join("-ñ 100% [0] 🎵.mp4");
    run(&tool(&svc, "ffmpeg"), &["-v", "error", "-f", "lavfi", "-i", "testsrc=d=2:s=160x120", "-f", "lavfi", "-i", "sine=d=2",
        "-c:v", "libx264", "-c:a", "aac", "-shortest", "clip.mp4"], dir.path());
    std::fs::rename(dir.path().join("clip.mp4"), &input).unwrap();
    let before = sha(&input);

    let id = convert::submit(&svc, input.clone(), "mp3", None).unwrap();
    let v = wait(&svc, id);
    assert_eq!(v.state, JobState::Done, "{:?}", v.error);
    let out = dir.path().join("-ñ 100% [0] 🎵.mp3");
    assert_eq!(v.outputs, vec![out.clone()]);
    assert!(std::fs::metadata(&out).unwrap().len() > 1000);
    assert_eq!(sha(&input), before, "el original no cambia");
}

#[test]
fn second_conversion_gets_a_new_name() {
    let svc = services();
    let dir = tempfile::tempdir().unwrap();
    run(&tool(&svc, "ffmpeg"), &["-v", "error", "-f", "lavfi", "-i", "sine=d=1", "a.wav"], dir.path());
    std::fs::write(dir.path().join("a.mp3"), b"no tocar").unwrap();
    let v = wait(&svc, convert::submit(&svc, dir.path().join("a.wav"), "mp3", None).unwrap());
    assert_eq!(v.state, JobState::Done, "{:?}", v.error);
    assert_eq!(std::fs::read(dir.path().join("a.mp3")).unwrap(), b"no tocar");
    assert!(dir.path().join("a (2).mp3").is_file());
}

#[test]
fn silent_video_to_mp3_explains_and_leaves_nothing() {
    let svc = services();
    let dir = tempfile::tempdir().unwrap();
    run(&tool(&svc, "ffmpeg"), &["-v", "error", "-f", "lavfi", "-i", "testsrc=d=1:s=64x64", "-c:v", "libx264", "mudo.mp4"], dir.path());
    let v = wait(&svc, convert::submit(&svc, dir.path().join("mudo.mp4"), "mp3", None).unwrap());
    assert_eq!(v.state, JobState::Failed);
    assert_eq!(v.error.as_deref(), Some("Este archivo no tiene audio."));
    assert!(!dir.path().join("mudo.mp3").exists());
}

#[test]
fn output_folder_is_respected() {
    let svc = services();
    let dir = tempfile::tempdir().unwrap();
    let out = tempfile::tempdir().unwrap();
    run(&tool(&svc, "ffmpeg"), &["-v", "error", "-f", "lavfi", "-i", "testsrc=d=1:s=64x64", "-c:v", "libx264", "v.mp4"], dir.path());
    let v = wait(&svc, convert::submit(&svc, dir.path().join("v.mp4"), "gif", Some(out.path().to_path_buf())).unwrap());
    assert_eq!(v.state, JobState::Done, "{:?}", v.error);
    assert!(out.path().join("v.gif").is_file());
}

#[test]
fn cancel_stops_ffmpeg_and_removes_output() {
    let svc = services();
    let dir = tempfile::tempdir().unwrap();
    run(&tool(&svc, "ffmpeg"), &["-v", "error", "-f", "lavfi", "-i", "testsrc2=d=40:s=1280x720", "-c:v", "libx264", "-preset", "ultrafast", "long.mp4"], dir.path());
    let id = convert::submit(&svc, dir.path().join("long.mp4"), "webm", None).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(1500));
    svc.queue.cancel(id);
    let v = wait(&svc, id);
    assert_eq!(v.state, JobState::Cancelled);
    assert!(!dir.path().join("long.webm").exists());
}

#[test]
fn unsupported_target_is_rejected_up_front() {
    let svc = services();
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("a.wav"), b"x").unwrap();
    assert!(convert::submit(&svc, dir.path().join("a.wav"), "docx", None).is_err());
    assert!(convert::submit(&svc, dir.path().join("no-existe.wav"), "mp3", None).is_err());
}
