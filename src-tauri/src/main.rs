mod commands;

use tauri::{Emitter, Manager};

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::save_project,
            commands::load_project,
            commands::save_autosave,
            commands::load_autosave,
            commands::profile_list,
            commands::profile_read,
            commands::profile_write,
            commands::profile_delete,
            commands::toggle_player_window,
            commands::player_window_open,
            commands::player_feed_send,
            commands::save_png,
            commands::reference_list,
            commands::reference_import_folder,
            commands::reference_download,
            commands::reference_delete,
            commands::reference_read_image,
            commands::reference_read_file,
        ])
        .setup(|app| {
            if let Ok(dir) = app.path().app_data_dir() {
                std::fs::create_dir_all(&dir)?;
            }
            // Крестик окна игрока не уничтожает его (пересоздание окна
            // на лету в dev не загружает вебвью) — только скрывает.
            if let Some(player) = app.get_webview_window(commands::PLAYER_WINDOW_LABEL) {
                let hidden_emitter = app.handle().clone();
                let player_hide = player.clone();
                player.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = player_hide.hide();
                        let _ = hidden_emitter.emit(commands::PLAYER_HIDDEN_EVENT, ());
                    }
                });
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("не удалось запустить приложение");
}
