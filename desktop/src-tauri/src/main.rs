// Thin shell: windows load the hosted app (see tauri.conf.json). No business logic, no IPC exposed to remote content.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running TradeGate");
}
