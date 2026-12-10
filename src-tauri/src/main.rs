// Evita que se abra una consola junto a la ventana en la versión final.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    local_toolbox_lib::run()
}
