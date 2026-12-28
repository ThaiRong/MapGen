use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

const AUTOSAVE_NAME: &str = "autosave.mapkg";
pub const PLAYER_WINDOW_LABEL: &str = "player";

/// Окно игрока (итерация 8): окно объявлено в tauri.conf.json и живёт
/// всю сессию (скрыто по умолчанию) — окна, созданные на лету через
/// WebviewWindowBuilder, в dev-режиме на Windows не загружают вебвью
/// (белый экран). Переключатель: показать/скрыть.
#[tauri::command]
pub fn toggle_player_window(app: AppHandle) -> Result<bool, String> {
    if let Some(window) = app.get_webview_window(PLAYER_WINDOW_LABEL) {
        if window.is_visible().unwrap_or(false) {
            window
                .hide()
                .map_err(|e| format!("Не удалось скрыть окно игрока: {e}"))?;
            return Ok(false);
        }
        window
            .show()
            .map_err(|e| format!("Не удалось показать окно игрока: {e}"))?;
        let _ = window.set_focus();
        return Ok(true);
    }
    // Запасной путь для старых конфигураций: создать окно на лету.
    let url = WebviewUrl::App("index.html#player".into());
    WebviewWindowBuilder::new(&app, PLAYER_WINDOW_LABEL, url)
        .title("MapGen — окно игрока")
        .inner_size(1024.0, 700.0)
        .min_inner_size(640.0, 420.0)
        .build()
        .map_err(|e| format!("Не удалось открыть окно игрока: {e}"))?;
    Ok(true)
}

/// Событие «окно игрока закрыто крестиком» — оно скрыто, а не уничтожено.
pub const PLAYER_HIDDEN_EVENT: &str = "player:hidden";

/// Сохранение PNG-экспорта (итерация 14.1): canvas.toDataURL → base64 →
/// бинарный файл по пути из диалога. Локальный файл, никакой сети.
#[tauri::command]
pub fn save_png(path: String, base64: String) -> Result<(), String> {
    let bytes = decode_base64(&base64).map_err(|e| format!("Не удалось декодировать PNG: {e}"))?;
    fs::write(&path, bytes).map_err(|e| format!("Не удалось записать файл: {e}"))
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    fn val(c: u8) -> Option<u32> {
        match c {
            b'A'..=b'Z' => Some((c - b'A') as u32),
            b'a'..=b'z' => Some((c - b'a' + 26) as u32),
            b'0'..=b'9' => Some((c - b'0' + 52) as u32),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len() * 3 / 4);
    let mut acc: u32 = 0;
    let mut nbits = 0u32;
    for &c in bytes {
        if c == b'=' || c == b'\n' || c == b'\r' {
            continue;
        }
        let v = val(c).ok_or_else(|| "недопустимый символ base64".to_string())?;
        acc = (acc << 6) | v;
        nbits += 6;
        if nbits >= 8 {
            nbits -= 8;
            out.push((acc >> nbits) as u8);
        }
    }
    Ok(out)
}

/// Открыто ли окно игрока (для индикации в интерфейсе мастера).
#[tauri::command]
pub fn player_window_open(app: AppHandle) -> bool {
    app.get_webview_window(PLAYER_WINDOW_LABEL).is_some()
}

/// Рассылка снимка проекции окну игрока (итерация 8). Мастер передаёт
/// готовый JSON-полезной нагрузки; основной процесс рассылает его всем
/// окнам событием. Надёжнее, чем emit из JS-контекста окна в окно:
/// доставку гарантирует ядро Tauri, а не межпроцессный IPC вебвью.
pub const PLAYER_FEED_EVENT: &str = "player:feed";

#[tauri::command]
pub fn player_feed_send(app: AppHandle, payload: serde_json::Value) -> Result<(), String> {
    app.emit(PLAYER_FEED_EVENT, payload)
        .map_err(|e| format!("Не удалось отправить снимок окну игрока: {e}"))
}

/* ---------- Библиотека профилей: ~/.mapgen/profiles ---------- */

fn profiles_dir() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or("Не удалось определить домашнюю папку")?;
    let dir = home.join(".mapgen").join("profiles");
    fs::create_dir_all(&dir).map_err(|e| format!("Не удалось создать папку профилей: {e}"))?;
    Ok(dir)
}

fn index_path(dir: &Path) -> PathBuf {
    dir.join("index.json")
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ProfileMeta {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub updated_at: f64,
}

#[derive(serde::Serialize, serde::Deserialize, Default)]
struct ProfileIndex {
    #[serde(default)]
    profiles: Vec<ProfileMeta>,
}

/// Сканирует папку профилей и перестраивает индекс (id + name из файлов).
fn rebuild_index(dir: &Path) -> Result<ProfileIndex, String> {
    let mut index = ProfileIndex::default();
    let entries = fs::read_dir(dir).map_err(|e| format!("Не удалось прочитать папку профилей: {e}"))?;
    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        if path.file_name().and_then(|n| n.to_str()) == Some("index.json") {
            continue;
        }
        let contents = match fs::read_to_string(&path) {
            Ok(c) => c,
            Err(_) => continue,
        };
        let parsed: serde_json::Value = match serde_json::from_str(&contents) {
            Ok(v) => v,
            Err(_) => continue, // битый файл — индекс не строим, UI пометит при чтении
        };
        let id = parsed.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let name = parsed.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let updated_at = parsed
            .get("updatedAt")
            .and_then(|v| v.as_f64())
            .unwrap_or(0.0);
        if !id.is_empty() {
            index.profiles.push(ProfileMeta { id, name, updated_at });
        }
    }
    index.profiles.sort_by(|a, b| b.updated_at.total_cmp(&a.updated_at));
    if let Ok(text) = serde_json::to_string_pretty(&index) {
        let _ = fs::write(index_path(dir), text);
    }
    Ok(index)
}

#[tauri::command]
pub fn profile_list() -> Result<Vec<ProfileMeta>, String> {
    let dir = profiles_dir()?;
    let index_file = index_path(&dir);
    if index_file.exists() {
        if let Ok(text) = fs::read_to_string(&index_file) {
            if let Ok(index) = serde_json::from_str::<ProfileIndex>(&text) {
                // Проверяем, что файлы на месте; иначе пересборка.
                let alive: Vec<ProfileMeta> = index
                    .profiles
                    .into_iter()
                    .filter(|p| dir.join(format!("{}.json", p.id)).exists())
                    .collect();
                if !alive.is_empty() || dir.join("index.json").exists() {
                    return Ok(alive);
                }
            }
        }
    }
    rebuild_index(&dir).map(|i| i.profiles)
}

#[tauri::command]
pub fn profile_read(id: String) -> Result<String, String> {
    let dir = profiles_dir()?;
    fs::read_to_string(dir.join(format!("{id}.json"))).map_err(|e| format!("Не удалось прочитать профиль: {e}"))
}

#[tauri::command]
pub fn profile_write(id: String, contents: String) -> Result<(), String> {
    let dir = profiles_dir()?;
    // Валидация JSON до записи.
    serde_json::from_str::<serde_json::Value>(&contents).map_err(|e| format!("Профиль не является JSON: {e}"))?;
    write_via_tmp(&dir.join(format!("{id}.json")), &contents)?;
    let _ = rebuild_index(&dir);
    Ok(())
}

#[tauri::command]
pub fn profile_delete(id: String) -> Result<(), String> {
    let dir = profiles_dir()?;
    let path = dir.join(format!("{id}.json"));
    match fs::remove_file(&path) {
        Ok(()) => {
            let _ = rebuild_index(&dir);
            Ok(())
        }
        Err(e) if e.kind() == ErrorKind::NotFound => Err("Профиль не найден".to_string()),
        Err(e) => Err(format!("Не удалось удалить профиль: {e}")),
    }
}

/// Запись через временный файл: исходный файл остаётся целым,
/// пока новое содержимое полностью не записано.
fn write_via_tmp(path: &Path, contents: &str) -> Result<(), String> {
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, contents).map_err(|e| format!("Не удалось записать временный файл: {e}"))?;
    if path.exists() {
        fs::remove_file(path).map_err(|e| format!("Не удалось заменить старый файл: {e}"))?;
    }
    fs::rename(&tmp, path).map_err(|e| format!("Не удалось завершить сохранение: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn save_project(path: String, contents: String) -> Result<(), String> {
    write_via_tmp(Path::new(&path), &contents)
}

#[tauri::command]
pub fn load_project(path: String) -> Result<String, String> {
    fs::read_to_string(&path)
        .map_err(|e| format!("Не удалось прочитать файл: {e}"))
}

fn autosave_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join(AUTOSAVE_NAME))
        .map_err(|e| format!("Не удалось определить папку данных приложения: {e}"))
}

#[tauri::command]
pub fn save_autosave(app: AppHandle, contents: String) -> Result<(), String> {
    let path = autosave_path(&app)?;
    write_via_tmp(&path, &contents)
}

#[tauri::command]
pub fn load_autosave(app: AppHandle) -> Result<Option<String>, String> {
    let path = autosave_path(&app)?;
    match fs::read_to_string(&path) {
        Ok(contents) => Ok(Some(contents)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Не удалось прочитать автосохранение: {e}")),
    }
}


/* ---------- Библиотека референс-паков: ~/.mapgen/references (ит.26, ТЗ §12) ---------- */

/// Allowlist дублирует src/core/pregen/sources.ts: проверка нужна и на
/// Rust-стороне — JS не доверяем (ТЗ §18, SSRF). Расширение — только
/// правкой кода с обоснованием в обоих местах.
const ALLOWED_DOWNLOAD_HOSTS: [&str; 2] = ["www.naturalearthdata.com", "naturalearth.s3.amazonaws.com"];
/// ТЗ §12: max_download_mb.
const MAX_DOWNLOAD_BYTES: u64 = 500 * 1024 * 1024;
/// Фикс F9: таймаут установления соединения и таймаут одного чтения.
const DOWNLOAD_CONNECT_TIMEOUT_SECS: u64 = 30;
const DOWNLOAD_READ_TIMEOUT_SECS: u64 = 120;

fn references_dir() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or("Не удалось определить домашнюю папку")?;
    let dir = home.join(".mapgen").join("references");
    fs::create_dir_all(&dir).map_err(|e| format!("Не удалось создать папку референсов: {e}"))?;
    Ok(dir)
}

/// id пака: [a-z0-9][a-z0-9-]{0,63} (как PACK_ID_RE в ядре).
fn valid_pack_id(id: &str) -> bool {
    let bytes = id.as_bytes();
    if bytes.is_empty() || bytes.len() > 64 {
        return false;
    }
    if !(bytes[0].is_ascii_lowercase() || bytes[0].is_ascii_digit()) {
        return false;
    }
    bytes.iter().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
}

/// Имя файла без разделителей и «..» — защита от path traversal.
fn safe_file_name(name: &str) -> Result<(), String> {
    if name.is_empty() || name.contains('/') || name.contains('\\') || name.contains("..") {
        return Err(format!("Небезопасное имя файла: {name}"));
    }
    Ok(())
}

fn slugify_pack_id(name: &str) -> String {
    let mut out = String::with_capacity(name.len());
    for ch in name.to_lowercase().chars() {
        if ch.is_ascii_lowercase() || ch.is_ascii_digit() {
            out.push(ch);
        } else if ch == '-' || ch == ' ' || ch == '_' || ch == '.' {
            if !out.ends_with('-') && !out.is_empty() {
                out.push('-');
            }
        }
    }
    let trimmed = out.trim_matches('-');
    let result = if trimmed.is_empty() { "pack" } else { trimmed };
    result.chars().take(64).collect()
}

fn encode_base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let v = (b0 << 16) | (b1 << 8) | b2;
        out.push(ALPHABET[(v >> 18) as usize & 63] as char);
        out.push(ALPHABET[(v >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { ALPHABET[(v >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { ALPHABET[v as usize & 63] as char } else { '=' });
    }
    out
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReferencePackEntry {
    id: String,
    /// None — манифест не читается/не JSON: UI помечает пак повреждённым.
    manifest: Option<String>,
}

#[tauri::command]
pub fn reference_list() -> Result<Vec<ReferencePackEntry>, String> {
    let dir = references_dir()?;
    let mut out = Vec::new();
    let entries = fs::read_dir(&dir).map_err(|e| format!("Не удалось прочитать папку референсов: {e}"))?;
    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let id = entry.file_name().to_string_lossy().to_string();
        if !valid_pack_id(&id) {
            continue;
        }
        let manifest = fs::read_to_string(path.join("manifest.json"))
            .ok()
            .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok().map(|_| text));
        out.push(ReferencePackEntry { id, manifest });
    }
    out.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(out)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReferenceImportResult {
    id: String,
    manifest: String,
    warning: Option<String>,
}

/// Рекурсивное копирование без следования по симлинкам; files — пути
/// скопированных файлов относительно корня пака (разделитель «/»).
fn copy_dir_recursive(src: &Path, dst: &Path, files: &mut Vec<String>, rel: &Path) -> Result<(), String> {
    let entries = fs::read_dir(src).map_err(|e| format!("Не удалось прочитать папку: {e}"))?;
    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        let ftype = entry.file_type().map_err(|e| e.to_string())?;
        if ftype.is_symlink() {
            continue; // симлинки не копируем (безопасность)
        }
        let child_rel = rel.join(entry.file_name());
        let dst_path = dst.join(&child_rel);
        if ftype.is_dir() {
            fs::create_dir_all(&dst_path).map_err(|e| format!("Не удалось создать папку: {e}"))?;
            copy_dir_recursive(&entry.path(), &dst_path, files, &child_rel)?;
        } else if ftype.is_file() {
            fs::copy(entry.path(), &dst_path).map_err(|e| format!("Не удалось скопировать файл: {e}"))?;
            files.push(child_rel.to_string_lossy().replace('\\', "/"));
        }
    }
    Ok(())
}

#[tauri::command]
pub fn reference_import_folder(path: String) -> Result<ReferenceImportResult, String> {
    let src = PathBuf::from(&path);
    if !src.is_dir() {
        return Err("Выбранный путь не является папкой".to_string());
    }
    let mut warning: Option<String> = None;
    let mut manifest_value: serde_json::Value = match fs::read_to_string(src.join("manifest.json")) {
        Ok(text) => {
            let value: serde_json::Value =
                serde_json::from_str(&text).map_err(|e| format!("manifest.json не является JSON: {e}"))?;
            let id = value.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if !valid_pack_id(&id) {
                return Err("id пака в manifest.json некорректен (a-z0-9-)".to_string());
            }
            value
        }
        Err(_) => {
            let folder_name = src.file_name().and_then(|n| n.to_str()).unwrap_or("pack");
            let id = slugify_pack_id(folder_name);
            warning = Some(format!("В папке нет manifest.json: создан черновой манифест для «{id}», укажите лицензию"));
            serde_json::json!({
                "id": id,
                "name": folder_name,
                "version": "1.0.0",
                "kind": "style",
                "licenseNote": "",
                "attribution": "",
                "homepage": "",
                "files": [],
                "source": { "type": "folder" },
                "sizeHintBytes": null,
            })
        }
    };
    let id = manifest_value["id"].as_str().unwrap_or_default().to_string();
    let dst = references_dir()?.join(&id);
    if dst.exists() {
        return Err(format!("Пак «{id}» уже установлен"));
    }
    fs::create_dir_all(&dst).map_err(|e| format!("Не удалось создать папку пака: {e}"))?;
    let mut files: Vec<String> = Vec::new();
    copy_dir_recursive(&src, &dst, &mut files, Path::new(""))?;
    // kind по факту для чернового манифеста; у существующего — сохраняем.
    if warning.is_some() {
        let has_images = files.iter().any(|f| {
            let lower = f.to_ascii_lowercase();
            lower.ends_with(".png") || lower.ends_with(".jpg") || lower.ends_with(".jpeg")
        });
        manifest_value["kind"] = serde_json::json!(if has_images { "style" } else { "structure" });
    }
    manifest_value["files"] = serde_json::json!(files);
    let pretty = serde_json::to_string_pretty(&manifest_value).map_err(|e| e.to_string())?;
    write_via_tmp(&dst.join("manifest.json"), &pretty)?;
    Ok(ReferenceImportResult { id, manifest: pretty, warning })
}

/// Скачивание пака: ЕДИНСТВЕННАЯ сетевая операция приложения, только
/// по явной кнопке пользователя (ТЗ §12). Проверки allowlist/https/
/// credentials повторяются здесь — JS не доверяем (ТЗ §18, SSRF).
#[tauri::command]
pub fn reference_download(app: AppHandle, manifest_json: String) -> Result<String, String> {
    let mut manifest: serde_json::Value =
        serde_json::from_str(&manifest_json).map_err(|e| format!("Манифест не является JSON: {e}"))?;
    let id = manifest.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
    if !valid_pack_id(&id) {
        return Err("id пака некорректен".to_string());
    }
    let url = manifest.pointer("/source/url").and_then(|v| v.as_str()).unwrap_or("").to_string();
    if url.is_empty() {
        return Err("В манифесте нет source.url".to_string());
    }
    let parsed = url::Url::parse(&url).map_err(|_| "URL не разбирается".to_string())?;
    if parsed.scheme() != "https" {
        return Err("Разрешён только https".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("URL с credentials запрещён".to_string());
    }
    let host = parsed.host_str().unwrap_or("");
    if !ALLOWED_DOWNLOAD_HOSTS.contains(&host) {
        return Err(format!("Хост «{host}» вне allowlist (ТЗ §12)"));
    }
    // Фикс F9: раздельные таймауты вместо общего — общий таймаут убивал
    // устойчивые медленные скачивания больших паков (style-пак NE2 ~194 МБ
    // при лимите 60 с требовал >3,2 МБ/с). timeout_read — таймаут ОДНОГО
    // чтения: живое соединение не обрывается, зависшее — отваливается.
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(std::time::Duration::from_secs(DOWNLOAD_CONNECT_TIMEOUT_SECS))
        .timeout_read(std::time::Duration::from_secs(DOWNLOAD_READ_TIMEOUT_SECS))
        .build();
    let size_hint = manifest
        .get("sizeHintBytes")
        .and_then(|v| v.as_u64())
        .map(|b| format!(" (размер ~{} МБ)", b / (1024 * 1024)))
        .unwrap_or_default();
    let response = agent.get(&url).call().map_err(|e| {
        format!(
            "Скачивание не удалось: {e}. Соединение слишком медленное или прервано{size_hint}; \
             попробуйте позже или добавьте пак папкой вручную"
        )
    })?;
    // Фикс F11/F12: прогресс скачивания — события в UI по мере чтения тела.
    // totalBytes — из Content-Length (может отсутствовать → null).
    let total_bytes: Option<u64> = response
        .header("Content-Length")
        .and_then(|v| v.parse::<u64>().ok());
    let emit_progress = |downloaded: u64| {
        let _ = app.emit(
            "reference-download://progress",
            serde_json::json!({ "id": id, "downloadedBytes": downloaded, "totalBytes": total_bytes }),
        );
    };
    // Фикс F12: потоковая запись на диск вместо буфера в памяти.
    // Раньше весь пак (до 500 МБ по лимиту) копился в Vec<u8> — лишний
    // пик RAM, а снаружи было не видно, идёт ли загрузка. Теперь чанки
    // сразу пишутся в .download-{id}/payload.part: файл растёт на глазах,
    // память не тратится. Прогресс эмитим каждые ~256 КБ, чтобы бар
    // «ожил» даже на медленном канале (~0,5 МБ/с).
    let dir = references_dir()?;
    let tmp = dir.join(format!(".download-{id}"));
    if tmp.exists() {
        fs::remove_dir_all(&tmp).map_err(|e| format!("Не удалось очистить временную папку: {e}"))?;
    }
    fs::create_dir_all(&tmp).map_err(|e| format!("Не удалось создать временную папку: {e}"))?;
    let download_result = (|| -> Result<Vec<String>, String> {
        let part_path = tmp.join("payload.part");
        use std::io::Read;
        let mut reader = response.into_reader().take(MAX_DOWNLOAD_BYTES + 1);
        let mut last_emit: u64 = 0;
        emit_progress(0);
        let downloaded = stream_response_to_file(&mut reader, &part_path, &mut |n| {
            if n - last_emit >= 256 * 1024 {
                emit_progress(n);
                last_emit = n;
            }
        })?;
        emit_progress(downloaded);
        if downloaded > MAX_DOWNLOAD_BYTES {
            return Err("Превышен лимит скачивания 500 МБ (ТЗ §12)".to_string());
        }
        let file_name = parsed
            .path_segments()
            .and_then(|segments| segments.filter(|s| !s.is_empty()).next_back())
            .unwrap_or("pack.bin")
            .to_string();
        let mut files: Vec<String> = Vec::new();
        if file_name.to_ascii_lowercase().ends_with(".zip") {
            let part = fs::File::open(&part_path)
                .map_err(|e| format!("Не удалось открыть скачанный архив: {e}"))?;
            extract_zip(part, &tmp, &mut files)?;
            fs::remove_file(&part_path).map_err(|e| format!("Не удалось удалить временный файл: {e}"))?;
        } else {
            safe_file_name(&file_name)?;
            fs::rename(&part_path, tmp.join(&file_name))
                .map_err(|e| format!("Не удалось записать файл: {e}"))?;
            files.push(file_name);
        }
        Ok(files)
    })();
    let files = match download_result {
        Ok(files) => files,
        Err(e) => {
            // Фикс F12: не оставляем брошенные .download-* после ошибки.
            let _ = fs::remove_dir_all(&tmp);
            return Err(e);
        }
    };
    manifest["files"] = serde_json::json!(files);
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    manifest["source"]["downloadedAt"] = serde_json::json!(now.to_string());
    let pretty = serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?;
    write_via_tmp(&tmp.join("manifest.json"), &pretty)?;
    let dst = dir.join(&id);
    if dst.exists() {
        fs::remove_dir_all(&dst).map_err(|e| format!("Не удалось заменить старую версию пака: {e}"))?;
    }
    fs::rename(&tmp, &dst).map_err(|e| format!("Не удалось завершить установку пака: {e}"))?;
    Ok(pretty)
}

/// Распаковка zip с защитой от zip-slip (enclosed_name отсекает «..»
/// и абсолютные пути). Плоские и вложенные файлы сохраняют структуру.
/// Фикс F12: потоковая запись тела ответа в файл чанками по 256 КБ.
/// on_progress вызывается после каждого записанного чанка с суммарным
/// числом байт. Возвращает итоговый размер.
fn stream_response_to_file(
    reader: &mut impl std::io::Read,
    part_path: &Path,
    on_progress: &mut dyn FnMut(u64),
) -> Result<u64, String> {
    use std::io::Write;
    let mut part = fs::File::create(part_path)
        .map_err(|e| format!("Не удалось создать временный файл: {e}"))?;
    let mut chunk = [0u8; 262144];
    let mut downloaded: u64 = 0;
    loop {
        let n = reader
            .read(&mut chunk)
            .map_err(|e| format!("Ошибка чтения ответа: {e}"))?;
        if n == 0 {
            break;
        }
        part.write_all(&chunk[..n])
            .map_err(|e| format!("Не удалось записать временный файл: {e}"))?;
        downloaded += n as u64;
        on_progress(downloaded);
    }
    Ok(downloaded)
}

fn extract_zip<R: std::io::Read + std::io::Seek>(reader: R, dst: &Path, files: &mut Vec<String>) -> Result<(), String> {
    let mut archive = zip::ZipArchive::new(reader).map_err(|e| format!("Архив не читается: {e}"))?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| format!("Запись архива повреждена: {e}"))?;
        let Some(rel) = entry.enclosed_name() else {
            continue;
        };
        let out_path = dst.join(&rel);
        if entry.is_dir() {
            fs::create_dir_all(&out_path).map_err(|e| format!("Не удалось создать папку: {e}"))?;
            continue;
        }
        if let Some(parent) = out_path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Не удалось создать папку: {e}"))?;
        }
        let mut out = fs::File::create(&out_path).map_err(|e| format!("Не удалось создать файл: {e}"))?;
        std::io::copy(&mut entry, &mut out).map_err(|e| format!("Ошибка распаковки: {e}"))?;
        files.push(rel.to_string_lossy().replace('\\', "/"));
    }
    if files.is_empty() {
        return Err("Архив пуст или не содержит безопасных имён".to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn reference_delete(id: String) -> Result<(), String> {
    if !valid_pack_id(&id) {
        return Err("id пака некорректен".to_string());
    }
    let path = references_dir()?.join(&id);
    match fs::remove_dir_all(&path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Err("Пак не найден".to_string()),
        Err(e) => Err(format!("Не удалось удалить пак: {e}")),
    }
}

#[derive(serde::Serialize)]
pub struct ReferenceImagePayload {
    base64: String,
    mime: String,
}

/// Чтение изображения пака для AI-пайплайна: только .png/.jpg/.jpeg,
/// плоское имя без разделителей (path traversal отклоняется).
#[tauri::command]
pub fn reference_read_image(pack_id: String, file_name: String) -> Result<ReferenceImagePayload, String> {
    if !valid_pack_id(&pack_id) {
        return Err("id пака некорректен".to_string());
    }
    safe_file_name(&file_name)?;
    let mime = match file_name.rsplit('.').next().map(|ext| ext.to_ascii_lowercase()) {
        Some(ext) if ext == "png" => "image/png",
        Some(ext) if ext == "jpg" || ext == "jpeg" => "image/jpeg",
        _ => return Err("Читаются только .png/.jpg/.jpeg".to_string()),
    };
    let bytes = fs::read(references_dir()?.join(&pack_id).join(&file_name))
        .map_err(|e| format!("Не удалось прочитать файл: {e}"))?;
    Ok(ReferenceImagePayload { base64: encode_base64(&bytes), mime: mime.to_string() })
}

/// ТЗ §12: лимит одного структурного файла (50 МБ).
const MAX_REFERENCE_FILE_BYTES: u64 = 50 * 1024 * 1024;

#[derive(serde::Serialize)]
pub struct ReferenceFilePayload {
    base64: String,
}

/// Чтение структурных данных пака (итерация 27): только разрешённые
/// расширения, плоское имя без разделителей (path traversal
/// отклоняется), лимит 50 МБ.
#[tauri::command]
pub fn reference_read_file(pack_id: String, file_name: String) -> Result<ReferenceFilePayload, String> {
    if !valid_pack_id(&pack_id) {
        return Err("id пака некорректен".to_string());
    }
    safe_file_name(&file_name)?;
    let ext = file_name.rsplit('.').next().map(|e| e.to_ascii_lowercase());
    let allowed = matches!(
        ext.as_deref(),
        Some("shp") | Some("shx") | Some("dbf") | Some("prj") | Some("json") | Some("geojson") | Some("txt") | Some("csv")
    );
    if !allowed {
        return Err("Читаются только .shp/.shx/.dbf/.prj/.json/.geojson/.txt/.csv".to_string());
    }
    let bytes = fs::read(references_dir()?.join(&pack_id).join(&file_name))
        .map_err(|e| format!("Не удалось прочитать файл: {e}"))?;
    if bytes.len() as u64 > MAX_REFERENCE_FILE_BYTES {
        return Err("Файл больше 50 МБ".to_string());
    }
    Ok(ReferenceFilePayload { base64: encode_base64(&bytes) })
}


// Фикс F12: сетевой тест потокового скачивания. Помечен #[ignore] —
// запускается вручную: cargo test -- --ignored. Ходит в реальную сеть
// (малый пак Natural Earth, ~3 МБ) и доказывает, что скачивание
// через тот же ureq-агент идёт, файл пишется на диск, прогресс
// монотонно растёт.
#[cfg(test)]
mod download_tests {
    use super::*;

    #[test]
    #[ignore = "сетевой тест: реальное скачивание малого пака Natural Earth"]
    fn streams_small_pack_to_disk() {
        let agent = ureq::AgentBuilder::new()
            .timeout_connect(std::time::Duration::from_secs(DOWNLOAD_CONNECT_TIMEOUT_SECS))
            .timeout_read(std::time::Duration::from_secs(DOWNLOAD_READ_TIMEOUT_SECS))
            .build();
        let response = agent
            .get("https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_coastline.zip")
            .call()
            .expect("скачивание не удалось");
        let dir = std::env::temp_dir().join("mapgen-download-test");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("временная папка не создана");
        let part_path = dir.join("payload.part");
        let mut progress_calls: Vec<u64> = vec![0];
        let mut reader = response.into_reader();
        let downloaded = stream_response_to_file(&mut reader, &part_path, &mut |n| {
            progress_calls.push(n);
        })
        .expect("потоковая запись не удалась");
        assert!(downloaded > 1_000_000, "пак подозрительно мал: {downloaded}");
        let size = fs::metadata(&part_path).expect("payload.part отсутствует").len();
        assert_eq!(size, downloaded, "размер на диске не совпал с прогрессом");
        for w in progress_calls.windows(2) {
            assert!(w[1] > w[0], "прогресс не монотонен: {progress_calls:?}");
        }
        println!("скачано {downloaded} байт, вызовов прогресса: {}", progress_calls.len());
        let _ = fs::remove_dir_all(&dir);
    }
}
