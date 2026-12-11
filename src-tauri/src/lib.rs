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

/// Eventos de Enviar hacia la ventana.
struct SendEvents(tauri::AppHandle);

impl send::service::Events for SendEvents {
    fn devices(&self, devices: Vec<send::client::Device>) {
        if let Some(state) = self.0.try_state::<AppState>() {
            if let Some(s) = state.send.as_ref() {
                let _ = self.0.emit("send-devices", commands::device_views(s, devices));
            }
        }
    }
    fn incoming(&self, req: &send::server::IncomingRequest) {
        let _ = self.0.emit("send-incoming", req);
        if let Some(w) = self.0.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
    }
    fn received(&self, path: &std::path::Path) {
        let _ = self.0.emit("send-received", path);
    }
}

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
            let send = send::service::SendService::new(&paths.root, settings.device_alias.clone(), settings.always_receive, std::sync::Arc::new(SendEvents(app.handle().clone())))
                .map(std::sync::Arc::new)
                .ok();
            if let (Some(s), true) = (send.clone(), settings.always_receive) {
                tauri::async_runtime::spawn(async move { s.set_active(None, Some(true)).await });
            }
            app.manage(AppState { svc, settings: Mutex::new(settings.clone()), last_update: Mutex::new(None), send });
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
            commands::send_status,
            commands::send_activate,
            commands::send_scan,
            commands::send_add_ip,
            commands::send_files,
            commands::send_answer,
            commands::send_reveal,
        ])
        .build(tauri::generate_context!())
        .expect("no se pudo iniciar la aplicación");

    app.run(|app, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(state) = app.try_state::<AppState>() {
                state.svc.queue.cancel_all();
                state.svc.pdf.stop();
                if let Some(s) = state.send.clone() {
                    tauri::async_runtime::block_on(s.shutdown());
                }
                std::thread::sleep(std::time::Duration::from_millis(300));
                temp::purge(&state.svc.paths);
            }
        }
    });
}
