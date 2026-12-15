// App-Zentrale – Backend
// Liest installierte Programme aus der Windows-Registry, lädt Installer von GitHub,
// installiert/deinstalliert Programme und startet Apps oder Web-Links.

mod modul;

use serde::Serialize;
use serde_json::{json, Value};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Instant;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_opener::OpenerExt;

// ---------------------------------------------------------------- Einstellungen / App-Liste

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
        .map_err(|e| format!("App-Liste konnte nicht gelesen werden: {e}"))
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
    std::fs::rename(&tmp, &p).map_err(|e| format!("Speichern fehlgeschlagen: {e}"))
}

/// Export/Import der App-Liste (nur .json-Dateien, Pfad kommt aus dem Speichern/Öffnen-Dialog)
#[tauri::command]
fn write_json_file(path: String, data: String) -> Result<(), String> {
    if !path.to_lowercase().ends_with(".json") {
        return Err("Nur .json-Dateien.".into());
    }
    if let Some(d) = std::path::Path::new(&path).parent() { let _ = std::fs::create_dir_all(d); }
    let tmp = format!("{path}.tmp");
    std::fs::write(&tmp, data.as_bytes()).map_err(|e| format!("Speichern fehlgeschlagen: {e}"))?;
    std::fs::rename(&tmp, &path).map_err(|e| { let _ = std::fs::remove_file(&tmp); format!("Speichern fehlgeschlagen: {e}") })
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

// ---------------------------------------------------------------- Installierte Programme (Registry)

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct InstalledProgram {
    key: String,
    name: String,
    version: String,
    publisher: String,
    install_location: String,
    display_icon: String,
    uninstall_string: String,
    quiet_uninstall_string: String,
    install_date: String,
    scope: String,
}

#[cfg(windows)]
fn read_installed() -> Vec<InstalledProgram> {
    use winreg::enums::*;
    use winreg::RegKey;
    const UNINST: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
    const UNINST32: &str = r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall";
    let roots = [
        (HKEY_CURRENT_USER, UNINST, "Nur für mich"),
        (HKEY_LOCAL_MACHINE, UNINST, "Alle Benutzer"),
        (HKEY_LOCAL_MACHINE, UNINST32, "Alle Benutzer (32-Bit)"),
    ];
    let mut out: Vec<InstalledProgram> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for (hive, path, scope) in roots {
        let Ok(base) = RegKey::predef(hive).open_subkey_with_flags(path, KEY_READ) else {
            continue;
        };
        for sub in base.enum_keys().flatten() {
            let Ok(k) = base.open_subkey_with_flags(&sub, KEY_READ) else {
                continue;
            };
            let s = |n: &str| k.get_value::<String, _>(n).unwrap_or_default().trim().to_string();
            let name = s("DisplayName");
            if name.is_empty() {
                continue;
            }
            if k.get_value::<u32, _>("SystemComponent").unwrap_or(0) == 1 {
                continue;
            }
            if !s("ParentKeyName").is_empty() {
                continue;
            }
            let rel = s("ReleaseType").to_lowercase();
            if rel.contains("update") || rel.contains("hotfix") {
                continue;
            }
            let uninstall = s("UninstallString");
            let version = s("DisplayVersion");
            if !seen.insert(format!("{}|{}", name.to_lowercase(), version)) {
                continue;
            }
            out.push(InstalledProgram {
                key: format!("{scope}\\{sub}"),
                name,
                version,
                publisher: s("Publisher"),
                install_location: s("InstallLocation"),
                display_icon: s("DisplayIcon"),
                uninstall_string: uninstall,
                quiet_uninstall_string: s("QuietUninstallString"),
                install_date: s("InstallDate"),
                scope: scope.to_string(),
            });
        }
    }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

#[cfg(not(windows))]
fn read_installed() -> Vec<InstalledProgram> {
    Vec::new()
}

#[tauri::command]
async fn list_installed() -> Vec<InstalledProgram> {
    tauri::async_runtime::spawn_blocking(read_installed)
        .await
        .unwrap_or_default()
}

// ---------------------------------------------------------------- Prozesse starten und warten

#[allow(dead_code)]
fn ps_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

/// Windows-Kommandozeilen-Quoting für ein einzelnes Argument
fn win_arg(a: &str) -> String {
    if a.is_empty() {
        return "\"\"".into();
    }
    if a.contains(' ') || a.contains('\t') {
        format!("\"{}\"", a.replace('"', "\\\""))
    } else {
        a.to_string()
    }
}

/// Startet ein Programm über PowerShell Start-Process (Windows fragt bei Bedarf
/// selbst nach Administratorrechten) und wartet nur auf genau diesen Prozess.
#[cfg(windows)]
fn run_and_wait(exe: &str, args: &str) -> Result<i32, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let arglist = if args.trim().is_empty() {
        String::new()
    } else {
        format!(" -ArgumentList {}", ps_quote(args.trim()))
    };
    let script = format!(
        "try {{ $p = Start-Process -FilePath {}{} -PassThru -ErrorAction Stop; $null = $p.Handle; $p.WaitForExit(); exit $p.ExitCode }} catch {{ [Console]::Error.WriteLine($_.Exception.Message); exit 9999 }}",
        ps_quote(exe),
        arglist
    );
    let out = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script.as_str()])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("PowerShell konnte nicht gestartet werden: {e}"))?;
    let code = out.status.code().unwrap_or(-1);
    if code == 9999 {
        let msg = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let lower = msg.to_lowercase();
        if lower.contains("abgebrochen") || lower.contains("canceled") || lower.contains("cancelled") {
            return Err("Vorgang abgebrochen (Administratorrechte wurden nicht erteilt).".into());
        }
        return Err(if msg.is_empty() { "Programm konnte nicht gestartet werden.".into() } else { msg });
    }
    Ok(code)
}

#[cfg(not(windows))]
fn run_and_wait(exe: &str, args: &str) -> Result<i32, String> {
    Err(format!("Nur unter Windows verfügbar ({exe} {args})"))
}

/// %SystemRoot% usw. auflösen
fn expand_env(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        if let Some(end) = after.find('%') {
            let var = &after[..end];
            match std::env::var(var) {
                Ok(v) if !var.is_empty() => out.push_str(&v),
                _ => {
                    out.push('%');
                    out.push_str(var);
                    out.push('%');
                }
            }
            rest = &after[end + 1..];
        } else {
            out.push('%');
            rest = after;
        }
    }
    out.push_str(rest);
    out
}

/// Zerlegt eine Befehlszeile aus der Registry in Programm und Argumente
fn split_command(cmd: &str) -> (String, String) {
    let c = expand_env(cmd.trim());
    if let Some(stripped) = c.strip_prefix('"') {
        if let Some(end) = stripped.find('"') {
            return (stripped[..end].to_string(), stripped[end + 1..].trim().to_string());
        }
    }
    let lower = c.to_lowercase();
    if let Some(i) = lower.find(".exe") {
        let cut = i + 4;
        return (c[..cut].trim().to_string(), c[cut..].trim().to_string());
    }
    (c, String::new())
}

// ---------------------------------------------------------------- Deinstallieren

#[tauri::command]
async fn uninstall_program(uninstall_string: String, quiet_uninstall_string: String, quiet: bool) -> Result<i32, String> {
    let cmd = if quiet && !quiet_uninstall_string.trim().is_empty() {
        quiet_uninstall_string
    } else {
        uninstall_string
    };
    if cmd.trim().is_empty() {
        return Err("Für dieses Programm ist kein Deinstallationsbefehl hinterlegt.".into());
    }
    let (exe, mut args) = split_command(&cmd);
    let exe_name = Path::new(&exe)
        .file_name()
        .map(|f| f.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    if exe_name.starts_with("msiexec") {
        // MSI: /I{GUID} (Reparatur) durch /X{GUID} (Entfernen) ersetzen
        args = args.replacen("/I{", "/X{", 1).replacen("/i{", "/X{", 1);
        if !args.to_lowercase().contains("/x") {
            return Err("Unbekannter MSI-Befehl – bitte über Windows-Einstellungen deinstallieren.".into());
        }
    }
    tauri::async_runtime::spawn_blocking(move || run_and_wait(&exe, &args))
        .await
        .map_err(|e| e.to_string())?
}

// ---------------------------------------------------------------- GitHub

fn valid_repo(repo: &str) -> bool {
    let parts: Vec<&str> = repo.split('/').collect();
    parts.len() == 2
        && parts.iter().all(|p| {
            !p.is_empty() && *p != "." && *p != ".." && p.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
        })
}

fn http() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("App-Zentrale (Tauri)")
        .build()
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn github_latest(repo: String) -> Result<Value, String> {
    let repo = repo.trim().to_string();
    if !valid_repo(&repo) {
        return Err("Repository bitte als Besitzer/Name angeben, z. B. Stefantappeiner/dico-manager".into());
    }
    let url = format!("https://api.github.com/repos/{repo}/releases/latest");
    let resp = http()?
        .get(&url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Keine Verbindung zu GitHub: {e}"))?;
    let status = resp.status();
    if status.as_u16() == 404 {
        return Err("Keine Veröffentlichung gefunden (Repository privat, falsch geschrieben oder ohne Release).".into());
    }
    if status.as_u16() == 403 || status.as_u16() == 429 {
        return Err("GitHub-Abfragelimit erreicht – bitte in einer Stunde erneut versuchen.".into());
    }
    if !status.is_success() {
        return Err(format!("GitHub antwortet mit Fehler {status}"));
    }
    let v: Value = resp.json().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))?;
    let assets: Vec<Value> = v["assets"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .map(|a| {
            json!({
                "name": a["name"],
                "size": a["size"],
                "url": a["browser_download_url"],
            })
        })
        .collect();
    Ok(json!({
        "tag": v["tag_name"],
        "name": v["name"],
        "body": v["body"],
        "htmlUrl": v["html_url"],
        "publishedAt": v["published_at"],
        "assets": assets,
    }))
}

fn safe_file_name(n: &str) -> String {
    let s: String = n
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || "._-".contains(c) { c } else { '_' })
        .collect();
    if s.is_empty() { "installer.exe".into() } else { s }
}

#[tauri::command]
async fn install_from_url(app: AppHandle, id: String, url: String, file_name: String, silent: bool) -> Result<i32, String> {
    if !url.to_lowercase().starts_with("https://") {
        return Err("Nur sichere Download-Adressen (https) sind erlaubt.".into());
    }
    let name = safe_file_name(&file_name);
    let lower = name.to_lowercase();
    if !(lower.ends_with(".exe") || lower.ends_with(".msi")) {
        return Err("Es können nur .exe- oder .msi-Installer ausgeführt werden.".into());
    }
    let dir = std::env::temp_dir().join("app-zentrale");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(&name);

    let mut resp = http()?
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Download fehlgeschlagen: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Download fehlgeschlagen: {e}"))?;
    let total = resp.content_length().unwrap_or(0);
    let mut file = std::fs::File::create(&path).map_err(|e| format!("Datei konnte nicht angelegt werden: {e}"))?;
    let mut done: u64 = 0;
    let mut last = Instant::now();
    while let Some(chunk) = resp.chunk().await.map_err(|e| format!("Download abgebrochen: {e}"))? {
        file.write_all(&chunk).map_err(|e| e.to_string())?;
        done += chunk.len() as u64;
        if last.elapsed().as_millis() > 150 {
            last = Instant::now();
            let _ = app.emit("az-progress", json!({ "id": id, "phase": "download", "done": done, "total": total }));
        }
    }
    file.flush().map_err(|e| e.to_string())?;
    drop(file);
    let _ = app.emit("az-progress", json!({ "id": id, "phase": "install", "done": done, "total": total }));

    let p = path.to_string_lossy().to_string();
    let (exe, args) = if lower.ends_with(".msi") {
        let mode = if silent { "/passive" } else { "" };
        ("msiexec.exe".to_string(), format!("/i {} {}", win_arg(&p), mode))
    } else {
        (p.clone(), if silent { "/S".to_string() } else { String::new() })
    };
    let result = tauri::async_runtime::spawn_blocking(move || run_and_wait(&exe, &args))
        .await
        .map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(&path);
    result
}

// ---------------------------------------------------------------- Start

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            modul::list_dir, modul::read_text, modul::write_text, modul::write_b64, modul::read_b64,
            modul::make_dir, modul::move_file, modul::copy_file, modul::remove_backup, modul::open_path,
            modul::ocr_image, modul::save_pdf, modul::save_pdf_html, modul::desktop_verknuepfung, modul::copy_dir, modul::list_subdirs, modul::remove_sicherung_dir,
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
            reveal_path,
            list_installed,
            uninstall_program,
            github_latest,
            install_from_url
        ])
        .run(tauri::generate_context!())
        .expect("Fehler beim Starten der App-Zentrale");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn split() {
        assert_eq!(
            split_command(r#""C:\Program Files\X\uninstall.exe" /S"#),
            (r"C:\Program Files\X\uninstall.exe".into(), "/S".into())
        );
        assert_eq!(
            split_command("MsiExec.exe /I{ABC}"),
            ("MsiExec.exe".into(), "/I{ABC}".into())
        );
        assert_eq!(split_command(r"C:\a b\un.exe --x"), (r"C:\a b\un.exe".into(), "--x".into()));
        assert!(valid_repo("Stefantappeiner/dico-manager"));
        assert!(!valid_repo("a/b/c"));
        assert!(!valid_repo("../x"));
        assert_eq!(safe_file_name("App Setup (1).exe"), "App_Setup__1_.exe");
    }
}
