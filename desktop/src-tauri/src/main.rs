#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::sync::Mutex;
use tauri::{Emitter, Manager, RunEvent, State};
use tauri_plugin_fs::FsExt;

/// Files macOS asked MarkDo to open (double-click, Open With, drop on the Dock icon).
/// They wait here until the page takes them, so a file that launched the app is not lost
/// before the page is ready.
#[derive(Default)]
struct Opened(Mutex<Vec<String>>);

#[tauri::command]
fn take_opened(state: State<Opened>) -> Vec<String> {
    std::mem::take(&mut *state.0.lock().unwrap())
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(Opened::default())
        .invoke_handler(tauri::generate_handler![take_opened])
        .build(tauri::generate_context!())
        .expect("error while building MarkDo");

    app.run(|handle, event| {
        if let RunEvent::Opened { urls } = event {
            let mut paths = Vec::new();
            for url in urls {
                if let Ok(path) = url.to_file_path() {
                    /* a file chosen outside the dialog is not in the read/write scope yet */
                    let _ = handle.fs_scope().allow_file(&path);
                    paths.push(path.to_string_lossy().into_owned());
                }
            }
            if !paths.is_empty() {
                handle.state::<Opened>().0.lock().unwrap().extend(paths);
                let _ = handle.emit("markdo-opened", ());
            }
        }
    });
}
