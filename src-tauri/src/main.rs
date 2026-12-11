// Evita que se abra una consola junto a la ventana en la versión final.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Relanzada como administrador solo para crear las reglas del cortafuegos.
    if std::env::args().any(|a| a == toolbox_lib::firewall::CLI_FLAG) {
        std::process::exit(toolbox_lib::firewall::cli());
    }
    toolbox_lib::run()
}
