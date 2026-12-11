pub mod commands;
pub mod convert;
pub mod download;
pub mod jobs;
pub mod manifest;
pub mod output;
pub mod paths;
pub mod pdf;
pub mod send;
pub mod services;
pub mod settings;
pub mod temp;

use commands::AppState;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

pub fn run() {
    let paths = paths::AppPaths::from_env();
    for dir in [&paths.root, &paths.temp, &paths.logs] {
        let _ = std::fs::create_dir_all(dir);
    }
    let settings = settings::Settings::load(&paths.settings_file());

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(move |app| {
            // Solo la primera instancia llega aquí: es seguro vaciar los temporales.
            temp::purge(&paths);
            let handle = app.handle().clone();
            let queue = jobs::JobQueue::new(2, move |view| {
                let _ = handle.emit("job-changed", view);
            });
            let svc = services::Services::new(paths.clone(), queue);
            // El motor de PDF se para solo tras un rato sin uso.
            let pdf = svc.pdf.clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(std::time::Duration::from_secs(60));
                pdf.stop_if_idle(pdf::engine::IDLE_STOP);
            });
            app.manage(AppState { svc, settings: Mutex::new(settings.clone()), last_update: Mutex::new(None) });
            if settings.ytdlp_auto_update {
                let handle = app.handle().clone();
                std::thread::spawn(move || commands::run_ytdlp_update(&handle));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::convert_targets,
            commands::convert_start,
            commands::job_list,
            commands::job_cancel,
            commands::open_folder,
            commands::settings_get,
            commands::settings_set,
            commands::download_probe,
            commands::download_start,
            commands::ytdlp_status,
            commands::ytdlp_check_now,
            commands::engine_versions,
            commands::pdf_start,
            commands::read_pdf,
        ])
        .build(tauri::generate_context!())
        .expect("no se pudo iniciar la aplicación");

    app.run(|app, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(state) = app.try_state::<AppState>() {
                state.svc.queue.cancel_all();
                state.svc.pdf.stop();
                std::thread::sleep(std::time::Duration::from_millis(300));
                temp::purge(&state.svc.paths);
            }
        }
    });
}
