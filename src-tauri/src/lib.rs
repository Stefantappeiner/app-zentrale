// HTT Büro – Backend
// Einstellungen, Datenkern-Dateien mit Sperre, Dateien und Links öffnen. Die Befehle der Module stehen in modul.rs.

mod modul;

use serde_json::Value;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

// ---------------------------------------------------------------- Einstellungen

fn config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let d = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Konfigurationsordner nicht gefunden: {e}"))?;
    std::fs::create_dir_all(&d).map_err(|e| format!("Ordner konnte nicht angelegt werden: {e}"))?;
    Ok(d)
}

#[tauri::command]
fn load_config(app: AppHandle) -> Result<Option<String>, String> {
    let p = config_dir(&app)?.join("apps.json");
    if !p.exists() {
        return Ok(None);
    }
    std::fs::read_to_string(&p)
        .map(Some)
        .map_err(|e| format!("Einstellungen konnten nicht gelesen werden: {e}"))
}

#[tauri::command]
fn save_config(app: AppHandle, data: String) -> Result<(), String> {
    serde_json::from_str::<Value>(&data).map_err(|e| format!("Ungültige Daten: {e}"))?;
    let dir = config_dir(&app)?;
    let p = dir.join("apps.json");
    if p.exists() {
        let _ = std::fs::copy(&p, dir.join("apps.backup.json"));
    }
    let tmp = dir.join("apps.json.tmp");
    std::fs::write(&tmp, data.as_bytes()).map_err(|e| format!("Speichern fehlgeschlagen: {e}"))?;
    modul::ersetzen(&tmp, &p).map_err(|e| format!("Speichern fehlgeschlagen: {e}"))
}

/// JSON-Datei sicher schreiben
#[tauri::command]
fn write_json_file(path: String, data: String) -> Result<(), String> {
    if !path.to_lowercase().ends_with(".json") {
        return Err("Nur .json-Dateien.".into());
    }
    if let Some(d) = std::path::Path::new(&path).parent() { let _ = std::fs::create_dir_all(d); }
    let tmp = format!("{path}.tmp");
    std::fs::write(&tmp, data.as_bytes()).map_err(|e| format!("Speichern fehlgeschlagen: {e}"))?;
    modul::ersetzen(Path::new(&tmp), Path::new(&path)).map_err(|e| { let _ = std::fs::remove_file(&tmp); format!("Speichern fehlgeschlagen: {e}") })
}

fn is_lock(path: &str) -> bool {
    let p = std::path::Path::new(path);
    p.extension().map(|e| e.eq_ignore_ascii_case("lock")).unwrap_or(false)
        && p.parent().and_then(|d| d.file_name()).map(|n| n.to_string_lossy().eq_ignore_ascii_case("_lock")).unwrap_or(false)
}

#[tauri::command]
fn write_lock(path: String, data: String) -> Result<(), String> {
    if !is_lock(&path) { return Err("Nur Sperrdateien.".into()); }
    if let Some(d) = std::path::Path::new(&path).parent() { let _ = std::fs::create_dir_all(d); }
    std::fs::write(&path, data.as_bytes()).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_lock(path: String) -> Result<String, String> {
    if !is_lock(&path) { return Err("Nur Sperrdateien.".into()); }
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn remove_lock(path: String) -> Result<(), String> {
    if !is_lock(&path) { return Err("Nur Sperrdateien.".into()); }
    std::fs::remove_file(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn self_exe() -> String {
    std::env::current_exe().map(|p| p.to_string_lossy().to_string()).unwrap_or_default()
}

#[tauri::command]
fn read_json_file(path: String) -> Result<String, String> {
    if !path.to_lowercase().ends_with(".json") {
        return Err("Nur .json-Dateien.".into());
    }
    std::fs::read_to_string(&path).map_err(|e| format!("Lesen fehlgeschlagen: {e}"))
}

// ---------------------------------------------------------------- Starten / Öffnen

#[tauri::command]
fn path_exists(path: String) -> bool {
    !path.trim().is_empty() && Path::new(path.trim()).exists()
}

#[tauri::command]
fn launch_path(app: AppHandle, path: String) -> Result<(), String> {
    let p = path.trim().trim_matches('"').to_string();
    if !Path::new(&p).exists() {
        return Err(format!("Datei nicht gefunden: {p}"));
    }
    app.opener()
        .open_path(p, None::<&str>)
        .map_err(|e| format!("Starten fehlgeschlagen: {e}"))
}

#[tauri::command]
fn open_url(app: AppHandle, url: String) -> Result<(), String> {
    let u = url.trim();
    let lower = u.to_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://")) {
        return Err("Nur Adressen mit http:// oder https:// sind erlaubt.".into());
    }
    app.opener()
        .open_url(u, None::<&str>)
        .map_err(|e| format!("Öffnen fehlgeschlagen: {e}"))
}

#[tauri::command]
fn reveal_path(app: AppHandle, path: String) -> Result<(), String> {
    let p = path.trim().trim_matches('"').to_string();
    if !Path::new(&p).exists() {
        return Err(format!("Nicht gefunden: {p}"));
    }
    app.opener()
        .reveal_item_in_dir(p)
        .map_err(|e| format!("Ordner konnte nicht geöffnet werden: {e}"))
}

// ---------------------------------------------------------------- Start

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Nur ein HTT Büro gleichzeitig: ein zweiter Start holt das offene Fenster nach vorne (muss als erstes Plugin stehen)
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init()) // Geoportal Südtirol für den Dachplaner (Adressen in capabilities/default.json)
        .invoke_handler(tauri::generate_handler![
            modul::list_dir, modul::read_text, modul::write_text, modul::write_b64, modul::read_b64,
            modul::make_dir, modul::move_file, modul::copy_file, modul::remove_backup, modul::open_path,
            modul::ocr_image, modul::save_pdf, modul::save_pdf_html, modul::pdf_zusammenfuegen, modul::mappe_tmpdir, modul::desktop_verknuepfung, modul::copy_dir, modul::spiegeln, modul::sicherung_pruefen, modul::list_subdirs, modul::remove_sicherung_dir,
            load_config,
            save_config,
            write_json_file,
            read_json_file,
            write_lock,
            read_lock,
            remove_lock,
            self_exe,
            path_exists,
            launch_path,
            open_url,
            reveal_path
        ])
        .run(tauri::generate_context!())
        .expect("Fehler beim Starten von HTT Büro");
}
