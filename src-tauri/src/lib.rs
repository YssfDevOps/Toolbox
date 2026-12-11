pub mod manifest;
pub mod paths;
pub mod settings;

pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar la aplicación");
}
