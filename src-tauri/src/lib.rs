pub mod convert;
pub mod jobs;
pub mod manifest;
pub mod output;
pub mod paths;
pub mod services;
pub mod settings;
pub mod temp;

pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar la aplicación");
}
