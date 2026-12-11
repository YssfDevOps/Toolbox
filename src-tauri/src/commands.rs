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

/// Muestra en el Explorador el primer resultado del trabajo `id`.
#[tauri::command]
pub fn open_folder(state: State<AppState>, id: JobId) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let job = state.svc.queue.get(id).ok_or("Trabajo desconocido")?;
    let target = job.outputs.first().filter(|p| p.exists()).ok_or("El resultado ya no existe")?;
    // Las comillas no pueden aparecer en un nombre de archivo de Windows.
    std::process::Command::new(r"C:\Windows\explorer.exe")
        .raw_arg(format!("/select,\"{}\"", target.display()))
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn settings_get(state: State<AppState>) -> Settings {
    state.settings.lock().unwrap().clone()
}

#[tauri::command]
pub fn settings_set(state: State<AppState>, settings: Settings) -> Result<(), String> {
    settings.save(&state.svc.paths.settings_file()).map_err(|e| e.to_string())?;
    *state.settings.lock().unwrap() = settings;
    Ok(())
}
