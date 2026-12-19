//! Comandos que llama la interfaz. Nunca reciben rutas libres para ejecutar o abrir:
//! abrir carpeta usa el id de un trabajo y sus salidas registradas.
use crate::convert::{self, catalog};
use crate::jobs::{JobId, JobView};
use crate::services::Services;
use crate::settings::Settings;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::State;

pub struct AppState {
    pub svc: Services,
    pub settings: Mutex<Settings>,
    pub last_update: Mutex<Option<crate::download::update::UpdateOutcome>>,
    /// `None` si no se pudo crear la identidad del equipo.
    pub send: Option<std::sync::Arc<crate::send::service::SendService>>,
    /// Instalación de componentes en curso (para cancelarla).
    pub setup: Mutex<Option<tokio_util::sync::CancellationToken>>,
    /// Utilidades se está preparando a partir del instalador.
    pub utilities_preparing: std::sync::Arc<std::sync::atomic::AtomicBool>,
    /// Última comprobación de versiones nuevas de Toolbox.
    pub app_update: Mutex<Option<crate::app_update::Check>>,
    /// Se está descargando una versión nueva de Toolbox.
    pub app_updating: std::sync::atomic::AtomicBool,
}

/// Abre el Explorador: con `select`, mostrando el archivo seleccionado; si no, la carpeta o el archivo
/// con su programa predeterminado. Las comillas no pueden aparecer en un nombre de Windows.
fn explorer(target: &std::path::Path, select: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let shown = target.to_string_lossy().trim_start_matches(r"\\?\").to_string();
        let mut cmd = std::process::Command::new(r"C:\Windows\explorer.exe");
        if select {
            cmd.raw_arg(format!("/select,\"{shown}\""));
        } else {
            cmd.raw_arg(format!("\"{shown}\""));
        }
        cmd.spawn().map(|_| ()).map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        let _ = (target, select);
        Err("Solo disponible en Windows.".into())
    }
}

fn ext_of(p: &str) -> String {
    PathBuf::from(p).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase()
}

#[tauri::command]
pub fn convert_targets(paths: Vec<String>) -> Vec<catalog::Target> {
    let exts: Vec<String> = paths.iter().map(|p| ext_of(p)).collect();
    catalog::common_targets(&exts)
}

#[tauri::command]
pub fn convert_start(state: State<AppState>, paths: Vec<String>, target_ext: String, out_dir: Option<String>) -> Result<Vec<JobId>, String> {
    let out_dir = out_dir.map(PathBuf::from).or_else(|| state.settings.lock().unwrap().output_dir.clone());
    paths
        .into_iter()
        .map(|p| convert::submit(&state.svc, PathBuf::from(p), &target_ext, out_dir.clone()).map_err(|e| e.to_string()))
        .collect()
}

#[tauri::command]
pub fn job_list(state: State<AppState>) -> Vec<JobView> {
    state.svc.queue.list()
}

#[tauri::command]
pub fn job_cancel(state: State<AppState>, id: JobId) {
    state.svc.queue.cancel(id);
}

fn job_output(state: &AppState, id: JobId, index: usize) -> Result<PathBuf, String> {
    let job = state.svc.queue.get(id).ok_or("Ese trabajo ya no está en la lista.")?;
    if job.state != crate::jobs::JobState::Done {
        return Err("El trabajo no ha terminado.".into());
    }
    job.outputs.get(index).filter(|p| p.exists()).cloned().ok_or_else(|| "El archivo ya no existe: lo has movido o borrado.".into())
}

/// Muestra en el Explorador el primer resultado del trabajo `id`.
#[tauri::command]
pub fn open_folder(state: State<AppState>, id: JobId) -> Result<(), String> {
    explorer(&job_output(&state, id, 0)?, true)
}

/// Muestra en su carpeta el resultado `index` del trabajo `id`.
#[tauri::command]
pub fn job_reveal(state: State<AppState>, id: JobId, index: usize) -> Result<(), String> {
    explorer(&job_output(&state, id, index)?, true)
}

/// Abre el resultado `index` del trabajo `id` con su programa predeterminado.
#[tauri::command]
pub fn job_open(state: State<AppState>, id: JobId, index: usize) -> Result<(), String> {
    explorer(&job_output(&state, id, index)?, false)
}

/// Quita de la lista un trabajo terminado, o todos los terminados.
#[tauri::command]
pub fn job_dismiss(state: State<AppState>, id: Option<JobId>) {
    state.svc.queue.dismiss(id);
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    path: String,
    name: String,
    size: Option<u64>,
    is_file: bool,
}

/// Tamaño y nombre de archivos elegidos, para mostrarlos en la lista.
#[tauri::command(async)]
pub fn file_info(paths: Vec<String>) -> Vec<FileInfo> {
    paths
        .into_iter()
        .take(5000)
        .map(|p| {
            let meta = std::fs::metadata(&p).ok();
            let name = std::path::Path::new(&p).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| p.clone());
            FileInfo { is_file: meta.as_ref().is_some_and(|m| m.is_file()), size: meta.filter(|m| m.is_file()).map(|m| m.len()), name, path: p }
        })
        .collect()
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    version: String,
    data_dir: PathBuf,
    downloads_dir: Option<PathBuf>,
}

#[tauri::command]
pub fn app_info(app: AppHandle, state: State<AppState>) -> AppInfo {
    AppInfo { version: app.package_info().version.to_string(), data_dir: state.svc.paths.root.clone(), downloads_dir: app.path().download_dir().ok() }
}

/// Abre una de las carpetas de la app: "data", "output" (la de resultados) o "receive" (lo recibido).
#[tauri::command]
pub fn open_dir(app: AppHandle, state: State<AppState>, which: String) -> Result<(), String> {
    let s = state.settings.lock().unwrap().clone();
    let downloads = app.path().download_dir().ok();
    let dir = match which.as_str() {
        "data" => Some(state.svc.paths.root.clone()),
        "output" => s.output_dir.or(downloads),
        "receive" => s.receive_dir.or(downloads),
        _ => None,
    }
    .ok_or("Carpeta desconocida.")?;
    if !dir.is_dir() {
        return Err("Esa carpeta no existe.".into());
    }
    explorer(&dir, false)
}

// ---- Componentes y cortafuegos ----
use crate::setup;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupStatus {
    components: Vec<setup::ComponentStatus>,
    installing: bool,
    firewall: bool,
}

#[tauri::command(async)]
pub fn setup_status(state: State<'_, AppState>) -> SetupStatus {
    let app_exe = std::env::current_exe().unwrap_or_default();
    SetupStatus {
        components: setup::status(&state.svc.engines),
        installing: state.setup.lock().unwrap().is_some(),
        firewall: crate::firewall::is_applied(&state.svc.paths.root, &state.svc.engines, &app_exe),
    }
}

/// Descarga e instala los motores de estos componentes. Informa con el evento `setup-progress`.
#[tauri::command(async)]
pub fn setup_install(app: AppHandle, state: State<'_, AppState>, components: Vec<String>) -> Result<usize, String> {
    let cancel = {
        let mut slot = state.setup.lock().unwrap();
        if slot.is_some() {
            return Err("Ya se están instalando componentes.".into());
        }
        let c = tokio_util::sync::CancellationToken::new();
        *slot = Some(c.clone());
        c
    };
    let emit_app = app.clone();
    let result = setup::install(&state.svc.engines, &components, &setup::HttpFetch, &cancel, &move |p| {
        let _ = emit_app.emit("setup-progress", p);
    });
    *state.setup.lock().unwrap() = None;
    result.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn setup_cancel(state: State<AppState>) {
    if let Some(c) = state.setup.lock().unwrap().as_ref() {
        c.cancel();
    }
}

/// Pide permiso de administrador (aviso de Windows) y aplica las reglas del cortafuegos.
#[tauri::command(async)]
pub fn firewall_apply(state: State<'_, AppState>) -> Result<bool, String> {
    crate::firewall::apply_elevated()?;
    let app_exe = std::env::current_exe().unwrap_or_default();
    Ok(crate::firewall::is_applied(&state.svc.paths.root, &state.svc.engines, &app_exe))
}

#[tauri::command]
pub fn settings_get(state: State<AppState>) -> Settings {
    state.settings.lock().unwrap().clone()
}

#[tauri::command]
pub fn settings_set(state: State<AppState>, settings: Settings) -> Result<(), String> {
    settings.save(&state.svc.paths.settings_file()).map_err(|e| e.to_string())?;
    if let Some(send) = state.send.clone() {
        let (alias, always) = (settings.device_alias.clone(), settings.always_receive);
        tauri::async_runtime::spawn(async move {
            send.set_alias(&alias).await;
            send.set_active(None, Some(always)).await;
        });
    }
    *state.settings.lock().unwrap() = settings;
    Ok(())
}

// ---- Descargar y yt-dlp ----
use crate::download::{self, args::Choice, update::{GithubSource, UpdateOutcome, YtdlpStore}, MediaInfo};
use tauri::{AppHandle, Emitter, Manager};

fn default_out(app: &AppHandle, state: &AppState) -> PathBuf {
    state
        .settings
        .lock()
        .unwrap()
        .output_dir
        .clone()
        .or_else(|| app.path().download_dir().ok())
        .unwrap_or_else(|| state.svc.paths.root.clone())
}

#[tauri::command(async)]
pub fn download_probe(state: State<'_, AppState>, url: String) -> Result<MediaInfo, String> {
    download::probe(&state.svc, &url)
}

#[tauri::command]
pub fn download_start(app: AppHandle, state: State<AppState>, url: String, title: String, choice: Choice, out_dir: Option<String>) -> Result<JobId, String> {
    let dir = out_dir.map(PathBuf::from).unwrap_or_else(|| default_out(&app, &state));
    download::submit(&state.svc, &url, &title, choice, dir)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YtdlpStatus {
    version: String,
    last: Option<UpdateOutcome>,
    log: Vec<serde_json::Value>,
}

#[tauri::command]
pub fn ytdlp_status(state: State<AppState>) -> YtdlpStatus {
    let store = YtdlpStore::new(&state.svc);
    let mut log = store.log_entries();
    log.reverse();
    log.truncate(20);
    YtdlpStatus { version: store.current_version(), last: state.last_update.lock().unwrap().clone(), log }
}

/// Comprueba si hay versión nueva. Solo se llama al arrancar (si está activado) o al pulsar el botón.
pub fn run_ytdlp_update(app: &AppHandle) -> UpdateOutcome {
    let state = app.state::<AppState>();
    let enabled = state.settings.lock().unwrap().ytdlp_auto_update;
    let outcome = YtdlpStore::new(&state.svc).check_and_install(&GithubSource, enabled);
    *state.last_update.lock().unwrap() = Some(outcome.clone());
    let _ = app.emit("ytdlp-update", &outcome);
    outcome
}

#[tauri::command(async)]
pub fn ytdlp_check_now(app: AppHandle) -> UpdateOutcome {
    run_ytdlp_update(&app)
}

/// Busca una versión nueva de Toolbox en sus Releases de GitHub.
#[tauri::command(async)]
pub fn app_update_check(app: AppHandle) -> crate::app_update::Check {
    let check = crate::app_update::check(&app.package_info().version.to_string());
    *app.state::<AppState>().app_update.lock().unwrap() = Some(check.clone());
    check
}

#[derive(Clone, serde::Serialize)]
pub struct AppUpdateProgress {
    done: u64,
    total: u64,
}

/// Descarga la versión nueva, comprueba su huella y la instala encima: la app se cierra y el
/// instalador la vuelve a abrir. Ajustes y componentes se conservan.
#[tauri::command(async)]
pub fn app_update_install(app: AppHandle) -> Result<(), String> {
    use std::sync::atomic::Ordering;
    let state = app.state::<AppState>();
    let release = match state.app_update.lock().unwrap().clone() {
        Some(crate::app_update::Check::Available { release, .. }) => release,
        _ => return Err("No hay ninguna versión nueva pendiente. Pulsa «Buscar actualizaciones».".into()),
    };
    if state.app_updating.swap(true, Ordering::SeqCst) {
        return Err("La actualización ya se está descargando.".into());
    }
    let result = (|| {
        let sums = crate::app_update::fetch_sums(&release).map_err(|e| e.to_string())?;
        let dir = std::env::temp_dir().join("Toolbox-update");
        let emit = app.clone();
        let installer = crate::app_update::download(&release, &sums, &dir, &crate::setup::HttpFetch, &tokio_util::sync::CancellationToken::new(), &mut |done, total| {
            let _ = emit.emit("app-update-progress", AppUpdateProgress { done, total });
        })
        .map_err(|e| e.to_string())?;
        crate::app_update::launch(&installer).map_err(|e| format!("No se ha podido abrir el instalador: {e}"))
    })();
    if result.is_err() {
        state.app_updating.store(false, Ordering::SeqCst);
        return result;
    }
    // El instalador espera a que la app se cierre; luego la vuelve a abrir.
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(800));
        handle.exit(0);
    });
    Ok(())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineInfo {
    id: String,
    version: String,
    license: String,
    installed: bool,
}

#[tauri::command]
pub fn engine_versions(state: State<AppState>) -> Vec<EngineInfo> {
    let e = &state.svc.engines;
    e.entries()
        .iter()
        .map(|x| EngineInfo {
            id: x.id.clone(),
            version: if x.id == "yt-dlp" { YtdlpStore::new(&state.svc).current_version() } else { x.version.clone() },
            license: x.license.clone(),
            installed: x.tools().all(|t| e.resolve(t).is_ok()),
        })
        .collect()
}

// ---- PDF ----
use crate::pdf::ops::{self as pdf_ops, PdfOp};

#[tauri::command]
pub fn pdf_start(state: State<AppState>, paths: Vec<String>, op: PdfOp, out_dir: Option<String>, name: Option<String>) -> Result<JobId, String> {
    let out_dir = out_dir.map(PathBuf::from).or_else(|| state.settings.lock().unwrap().output_dir.clone());
    pdf_ops::submit(&state.svc, paths.into_iter().map(PathBuf::from).collect(), op, out_dir, name).map_err(|e| e.to_string())
}

/// Nombre que tendrá el resultado de unir estos PDF (el usuario puede cambiarlo).
#[tauri::command]
pub fn pdf_merged_name(paths: Vec<String>) -> String {
    let v: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    if v.is_empty() { String::new() } else { pdf_ops::merged_stem(&v) }
}

/// Bytes de un PDF elegido por el usuario, para miniaturas y Comparar. Solo `.pdf` y hasta 300 MB.
#[tauri::command(async)]
pub fn read_pdf(path: String) -> Result<tauri::ipc::Response, String> {
    let p = PathBuf::from(&path);
    if !p.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf")) {
        return Err("Solo se pueden abrir archivos PDF.".into());
    }
    let meta = std::fs::metadata(&p).map_err(|_| "No se encuentra el archivo.".to_string())?;
    if !meta.is_file() || meta.len() > 300 * 1024 * 1024 {
        return Err("El PDF es demasiado grande para mostrarlo.".into());
    }
    std::fs::read(&p).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

// ---- Enviar ----
use crate::send::client::{self as send_client, Device, SendOutcome};
use crate::send::service::{SendService, SendStatus};
use std::sync::Arc;

fn send_svc(state: &AppState) -> Result<Arc<SendService>, String> {
    state.send.clone().ok_or_else(|| "Enviar no está disponible: no se pudo crear la identidad del equipo.".into())
}

/// Dispositivo tal como lo ve la interfaz: con aviso si su huella cambió desde la última vez.
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceView {
    #[serde(flatten)]
    pub device: Device,
    pub fingerprint_changed: bool,
}

pub fn device_views(send: &SendService, list: Vec<Device>) -> Vec<DeviceView> {
    list.into_iter()
        .map(|d| DeviceView { fingerprint_changed: send.known_fingerprint(&d.alias).is_some_and(|k| !k.eq_ignore_ascii_case(&d.fingerprint)), device: d })
        .collect()
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SendStatusView {
    #[serde(flatten)]
    pub status: SendStatus,
    pub devices: Vec<DeviceView>,
}

#[tauri::command]
pub async fn send_status(state: State<'_, AppState>) -> Result<SendStatusView, String> {
    let send = send_svc(&state)?;
    let mut status = send.status().await;
    let devices = device_views(&send, std::mem::take(&mut status.devices));
    Ok(SendStatusView { status, devices })
}

/// La pestaña Enviar se abre o se cierra.
#[tauri::command]
pub async fn send_activate(state: State<'_, AppState>, open: bool) -> Result<(), String> {
    send_svc(&state)?.set_active(Some(open), None).await;
    Ok(())
}

#[tauri::command]
pub async fn send_scan(state: State<'_, AppState>) -> Result<(), String> {
    send_svc(&state)?.scan().await;
    Ok(())
}

#[tauri::command]
pub async fn send_add_ip(state: State<'_, AppState>, ip: String) -> Result<Device, String> {
    send_svc(&state)?.add_ip(&ip).await
}

/// Envía archivos a un dispositivo de la lista (se identifica por su huella).
#[tauri::command]
pub fn send_files(state: State<AppState>, fingerprint: String, paths: Vec<String>) -> Result<JobId, String> {
    let send = send_svc(&state)?;
    let device = send.devices.list().into_iter().find(|d| d.fingerprint == fingerprint).ok_or("Ese dispositivo ya no está en la lista.")?;
    let files: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    if files.is_empty() || files.iter().any(|p| !p.is_file()) {
        return Err("Elige archivos que existan.".into());
    }
    let title = if files.len() == 1 {
        format!("{} → {}", files[0].file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), device.alias)
    } else {
        format!("{} archivos → {}", files.len(), device.alias)
    };
    Ok(state.svc.queue.submit(
        "send",
        title,
        Box::new(move |ctx| {
            let ours = send.info();
            let progress = ctx.progress_fn();
            let cb: Arc<dyn Fn(u64, u64) + Send + Sync> = Arc::new(move |done, total| progress(done as f32 / total.max(1) as f32));
            let r = tauri::async_runtime::block_on(send_client::send(&device, &ours, files, ctx.cancel_token(), cb));
            match r {
                Ok(SendOutcome::Sent(_)) | Ok(SendOutcome::NothingNeeded) => {
                    if device.verified {
                        send.remember(&device.alias, &device.fingerprint);
                    }
                    Ok(())
                }
                Err(crate::send::SendError::Cancelled) => Err(crate::jobs::JobError::Cancelled),
                Err(e) => Err(crate::jobs::JobError::Failed(e.to_string())),
            }
        }),
    ))
}

/// Respuesta a una solicitud entrante. Los archivos se guardan en la carpeta de recepción.
#[tauri::command]
pub fn send_answer(app: AppHandle, state: State<AppState>, id: u64, accept: bool, file_ids: Vec<String>) -> Result<(), String> {
    let dir = state
        .settings
        .lock()
        .unwrap()
        .receive_dir
        .clone()
        .or_else(|| app.path().download_dir().ok())
        .unwrap_or_else(|| state.svc.paths.root.join("Recibidos"));
    send_svc(&state)?.answer(id, accept, file_ids, dir)
}

/// Muestra en el Explorador un archivo recibido (solo dentro de la carpeta de recepción).
#[tauri::command]
pub fn send_reveal(app: AppHandle, state: State<AppState>, path: String) -> Result<(), String> {
    let dir = state.settings.lock().unwrap().receive_dir.clone().or_else(|| app.path().download_dir().ok()).ok_or("Sin carpeta")?;
    let p = std::fs::canonicalize(&path).map_err(|_| "El archivo ya no existe")?;
    let d = std::fs::canonicalize(&dir).map_err(|e| e.to_string())?;
    if !p.starts_with(&d) || !p.is_file() {
        return Err("Solo se pueden mostrar archivos recibidos.".into());
    }
    explorer(&p, true)
}

// ---- Utilidades ----
use crate::utilities;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UtilitiesStatus {
    /// Commit de OpenJellyKit compilado, o `None` si falta compilarlo.
    pub commit: Option<String>,
    /// Se está preparando a partir del instalador (unos segundos, solo la primera vez).
    pub preparing: bool,
}

#[tauri::command]
pub fn utilities_status(state: State<AppState>) -> UtilitiesStatus {
    UtilitiesStatus {
        commit: utilities::installed(&state.svc.paths.root.join("utilities")),
        preparing: state.utilities_preparing.load(std::sync::atomic::Ordering::SeqCst),
    }
}

/// Abre (o trae al frente) la ventana de Utilidades. No tiene ninguna capacidad de Tauri.
/// Es asíncrono: crear una ventana desde un comando síncrono bloquea el hilo principal en Windows.
#[tauri::command]
pub async fn utilities_open(app: AppHandle, state: State<'_, AppState>, path: Option<String>) -> Result<(), String> {
    let root = state.svc.paths.root.join("utilities");
    if utilities::installed(&root).is_none() {
        return Err(if state.utilities_preparing.load(std::sync::atomic::Ordering::SeqCst) { "Utilidades se está preparando. Espera unos segundos.".into() } else { "Utilidades no está incluido en esta versión de la app.".into() });
    }
    // Solo rutas de herramientas que existen: /categoría/herramienta/.
    let path = match path {
        Some(p) if p.len() < 120 && p.starts_with('/') && p.ends_with('/') && p.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'/') && utilities::resolve(&root, &p).is_some() => p,
        Some(_) => return Err("Esa herramienta no existe en Utilidades.".into()),
        None => "/".into(),
    };
    let target: tauri::Url = format!("{}://localhost{path}", utilities::SCHEME).parse().unwrap();
    if let Some(w) = app.get_webview_window(utilities::WINDOW) {
        let _ = w.unminimize();
        if path != "/" {
            let mut nav = w.url().map_err(|e| e.to_string())?;
            nav.set_path(&path);
            let _ = w.navigate(nav);
        }
        return w.set_focus().map_err(|e| e.to_string());
    }
    let url = tauri::WebviewUrl::CustomProtocol(target);
    let nav_app = app.clone();
    let new_app = app.clone();
    let builder = tauri::WebviewWindowBuilder::new(&app, utilities::WINDOW, url);
    #[cfg(feature = "inapp-audit")]
    let builder = builder.additional_browser_args(&crate::audit_browser_args());
    builder
        .title("Utilidades · Toolbox")
        .inner_size(1200.0, 820.0)
        .min_inner_size(640.0, 480.0)
        .on_navigation(move |u| {
            let own = matches!(u.host_str(), Some(h) if h == format!("{}.localhost", utilities::SCHEME) || h == "localhost") && (u.scheme() == "http" || u.scheme() == utilities::SCHEME);
            if !own {
                offer_external(&nav_app, u.as_str());
            }
            own
        })
        .on_new_window(move |u, _| {
            offer_external(&new_app, u.as_str());
            tauri::webview::NewWindowResponse::Deny
        })
        .build()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Un enlace externo de Utilidades solo se abre en el navegador del sistema si el usuario lo confirma.
fn offer_external(app: &AppHandle, url: &str) {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
    let Some(link) = utilities::external_link(url) else { return };
    let parent = app.get_webview_window(utilities::WINDOW);
    let mut d = app.dialog().message(format!("¿Abrir este enlace en el navegador?\n\n{link}")).title("Enlace externo").buttons(MessageDialogButtons::OkCancelCustom("Abrir".into(), "Cancelar".into()));
    if let Some(w) = parent.as_ref() {
        d = d.parent(w);
    }
    d.show(move |ok| {
        if ok {
            // La URL ya está validada y normalizada; va como un único argumento, sin shell.
            let _ = std::process::Command::new(r"C:\Windows\explorer.exe").arg(&link).spawn();
        }
    });
}
