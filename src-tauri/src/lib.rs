pub mod app_update;
pub mod commands;
pub mod convert;
pub mod download;
pub mod firewall;
pub mod jobs;
pub mod manifest;
pub mod output;
pub mod paths;
pub mod pdf;
pub mod send;
pub mod services;
pub mod settings;
pub mod setup;
pub mod temp;
pub mod utilities;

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

/// Solo la ventana principal habla con el backend: Utilidades (o cualquier otra vista) recibe un rechazo.
fn ipc_gate(handler: impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static) -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    move |invoke| {
        if invoke.message.webview().label() != "main" {
            invoke.resolver.reject("No permitido desde esta ventana.");
            return true;
        }
        handler(invoke)
    }
}

/// Argumentos de WebView2 de la compilación de auditoría: los de siempre más la depuración remota en loopback.
#[cfg(feature = "inapp-audit")]
pub fn audit_browser_args() -> String {
    let port = std::env::var("LT_AUDIT_PORT").ok().and_then(|p| p.parse::<u16>().ok()).unwrap_or(9301);
    format!("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={port} --remote-debugging-address=127.0.0.1")
}

fn context() -> tauri::Context<tauri::Wry> {
    #[allow(unused_mut)]
    let mut ctx = tauri::generate_context!();
    #[cfg(feature = "inapp-audit")]
    for w in ctx.config_mut().app.windows.iter_mut() {
        w.additional_browser_args = Some(audit_browser_args());
    }
    ctx
}

pub fn run() {
    let paths = paths::AppPaths::from_env();
    for dir in [&paths.root, &paths.temp, &paths.logs] {
        let _ = std::fs::create_dir_all(dir);
    }
    let settings = settings::Settings::load(&paths.settings_file());
    let utilities_root = paths.root.join("utilities");

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        // Recuerda el tamaño, la posición y si la ventana estaba maximizada.
        .plugin(tauri_plugin_window_state::Builder::default().with_denylist(&[utilities::WINDOW]).build())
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
            // Utilidades viene comprimido con el instalador: se prepara en segundo plano la primera vez.
            let preparing = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
            if let Ok(zip) = app.path().resource_dir().map(|d| d.join("resources").join("utilities.zip")) {
                if zip.is_file() {
                    let (flag, target) = (preparing.clone(), paths.root.join("utilities"));
                    flag.store(true, std::sync::atomic::Ordering::SeqCst);
                    std::thread::spawn(move || {
                        let _ = utilities::ensure_from_bundle(&zip, &target);
                        flag.store(false, std::sync::atomic::Ordering::SeqCst);
                    });
                }
            }
            app.manage(AppState {
                svc,
                settings: Mutex::new(settings.clone()),
                last_update: Mutex::new(None),
                send,
                setup: Mutex::new(None),
                utilities_preparing: preparing,
                app_update: Mutex::new(None),
                app_updating: std::sync::atomic::AtomicBool::new(false),
            });
            if settings.ytdlp_auto_update {
                let handle = app.handle().clone();
                std::thread::spawn(move || commands::run_ytdlp_update(&handle));
            }
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol(utilities::SCHEME, {
            let root = utilities_root;
            move |ctx, request, responder| {
                // Solo la ventana de Utilidades puede cargar este origen.
                if ctx.webview_label() != utilities::WINDOW {
                    responder.respond(tauri::http::Response::builder().status(403).body(Vec::new()).unwrap());
                    return;
                }
                let root = root.clone();
                std::thread::spawn(move || responder.respond(utilities::respond(&root, request.method().as_str(), request.uri().path())));
            }
        })
        .invoke_handler(ipc_gate(tauri::generate_handler![
            commands::convert_targets,
            commands::convert_start,
            commands::job_list,
            commands::job_cancel,
            commands::open_folder,
            commands::job_reveal,
            commands::job_open,
            commands::job_dismiss,
            commands::file_info,
            commands::app_info,
            commands::open_dir,
            commands::setup_status,
            commands::setup_install,
            commands::setup_cancel,
            commands::firewall_apply,
            commands::pdf_merged_name,
            commands::settings_get,
            commands::settings_set,
            commands::download_probe,
            commands::download_start,
            commands::ytdlp_status,
            commands::ytdlp_check_now,
            commands::app_update_check,
            commands::app_update_install,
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
            commands::utilities_status,
            commands::utilities_open,
        ]))
        .build(context())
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
