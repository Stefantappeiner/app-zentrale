// HTT Büro – Befehle für die eingebauten Module (aus dem Angebots-Assistenten übernommen)
// Dateizugriff, Bilder, Texterkennung und PDF; dazu PDF aus HTML für Module im Rahmen.

use std::path::{Path, PathBuf};

fn err<E: std::fmt::Display>(was: &str) -> impl Fn(E) -> String + '_ {
    move |e| format!("{was}: {e}")
}

/// Dateinamen (nur Dateien) in einem Ordner
#[tauri::command]
pub fn list_dir(dir: String) -> Result<Vec<String>, String> {
    let mut v = Vec::new();
    for e in std::fs::read_dir(&dir).map_err(err("Ordner nicht lesbar"))? {
        let e = e.map_err(err("Ordner nicht lesbar"))?;
        if e.file_type().map(|t| t.is_file()).unwrap_or(false) {
            v.push(e.file_name().to_string_lossy().to_string());
        }
    }
    v.sort();
    Ok(v)
}


#[tauri::command]
pub fn read_text(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(err("Datei nicht lesbar"))
}

/// Schreibt sicher: erst in .tmp, dann umbenennen (keine halben Dateien bei Absturz)
#[tauri::command]
pub fn write_text(path: String, data: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if let Some(d) = p.parent() {
        std::fs::create_dir_all(d).map_err(err("Ordner konnte nicht angelegt werden"))?;
    }
    let tmp = p.with_extension("tmp");
    std::fs::write(&tmp, data.as_bytes()).map_err(err("Speichern fehlgeschlagen"))?;
    std::fs::rename(&tmp, &p).map_err(err("Speichern fehlgeschlagen"))
}

/// Bild (Base64) sicher als Datei schreiben
#[tauri::command]
pub fn write_b64(path: String, data: String) -> Result<(), String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data.as_bytes()).map_err(err("Bild ungültig"))?;
    let p = PathBuf::from(&path);
    if let Some(d) = p.parent() {
        std::fs::create_dir_all(d).map_err(err("Ordner konnte nicht angelegt werden"))?;
    }
    let tmp = p.with_extension("tmp");
    std::fs::write(&tmp, &bytes).map_err(err("Bild speichern fehlgeschlagen"))?;
    std::fs::rename(&tmp, &p).map_err(err("Bild speichern fehlgeschlagen"))
}

/// Bild als Base64 lesen
#[tauri::command]
pub fn read_b64(path: String) -> Result<String, String> {
    use base64::Engine;
    let b = std::fs::read(&path).map_err(err("Bild nicht lesbar"))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(b))
}

#[tauri::command]
pub fn make_dir(path: String) -> Result<(), String> {
    std::fs::create_dir_all(&path).map_err(err("Ordner konnte nicht angelegt werden"))
}

/// Verschiebt eine Datei in einen Ordner (legt ihn an; vorhandene Datei bekommt Zusatz)
#[tauri::command]
pub fn move_file(from: String, to_dir: String) -> Result<(), String> {
    let src = PathBuf::from(&from);
    std::fs::create_dir_all(&to_dir).map_err(err("Ordner konnte nicht angelegt werden"))?;
    let name = src.file_name().ok_or("Ungültiger Dateiname")?.to_string_lossy().to_string();
    let mut dst = Path::new(&to_dir).join(&name);
    let mut n = 1;
    while dst.exists() {
        dst = Path::new(&to_dir).join(format!("{n}_{name}"));
        n += 1;
    }
    if std::fs::rename(&src, &dst).is_err() {
        std::fs::copy(&src, &dst).map_err(err("Verschieben fehlgeschlagen"))?;
        std::fs::remove_file(&src).map_err(err("Verschieben fehlgeschlagen"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn copy_file(from: String, to: String) -> Result<(), String> {
    if let Some(d) = Path::new(&to).parent() {
        std::fs::create_dir_all(d).map_err(err("Ordner konnte nicht angelegt werden"))?;
    }
    std::fs::copy(&from, &to).map(|_| ()).map_err(err("Kopieren fehlgeschlagen"))
}

/// Löscht nur alte Sicherungsdateien (.json im Ordner „sicherung“ oder „Angebots-Assistent_Sicherung_…“) – nie etwas anderes
#[tauri::command]
pub fn remove_backup(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    let ok_dir = p.ancestors().skip(1).any(|d| d.file_name().map(|n| n.to_string_lossy().to_lowercase() == "sicherung").unwrap_or(false))
        || p.file_name().map(|n| n.to_string_lossy().starts_with("Angebots-Assistent_Sicherung_")).unwrap_or(false);
    let ok_ext = path.to_lowercase().ends_with(".json");
    if !ok_dir || !ok_ext {
        return Err("Nur alte Sicherungen dürfen gelöscht werden.".into());
    }
    std::fs::remove_file(p).map_err(err("Löschen fehlgeschlagen"))
}


/// Öffnet eine Datei oder einen Ordner mit dem Standardprogramm (Explorer, PDF-Anzeige …)
#[tauri::command]
pub fn open_path(path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer")
            .arg(&path)
            .creation_flags(0x08000000)
            .spawn()
            .map(|_| ())
            .map_err(err("Öffnen fehlgeschlagen"))
    }
    #[cfg(not(windows))]
    {
        std::process::Command::new("xdg-open").arg(&path).spawn().map(|_| ()).map_err(err("Öffnen fehlgeschlagen"))
    }
}

// ------------------------------------------------------------------ Texterkennung (OCR)

#[cfg(windows)]
fn ocr_bytes(bytes: Vec<u8>) -> Result<String, String> {
    use windows::Graphics::Imaging::BitmapDecoder;
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};
    let e = |e: windows::core::Error| format!("Texterkennung: {}", e.message());
    let stream = InMemoryRandomAccessStream::new().map_err(e)?;
    let w = DataWriter::CreateDataWriter(&stream).map_err(e)?;
    w.WriteBytes(&bytes).map_err(e)?;
    w.StoreAsync().map_err(e)?.join().map_err(e)?;
    w.FlushAsync().map_err(e)?.join().map_err(e)?;
    w.DetachStream().map_err(e)?;
    stream.Seek(0).map_err(e)?;
    let dec = BitmapDecoder::CreateAsync(&stream).map_err(e)?.join().map_err(e)?;
    let bmp = dec.GetSoftwareBitmapAsync().map_err(e)?.join().map_err(e)?;
    let engine = OcrEngine::TryCreateFromUserProfileLanguages()
        .map_err(|_| "Keine Windows-Sprache für die Texterkennung installiert".to_string())?;
    let res = engine.RecognizeAsync(&bmp).map_err(e)?.join().map_err(e)?;
    let lines = res.Lines().map_err(e)?;
    let mut out = String::new();
    for i in 0..lines.Size().map_err(e)? {
        out.push_str(&lines.GetAt(i).map_err(e)?.Text().map_err(e)?.to_string());
        out.push('\n');
    }
    Ok(out)
}

#[cfg(not(windows))]
fn ocr_bytes(_bytes: Vec<u8>) -> Result<String, String> {
    Err("Texterkennung gibt es nur unter Windows".into())
}

#[tauri::command]
pub async fn ocr_image(data_url: String) -> Result<String, String> {
    use base64::Engine;
    let b64 = data_url.split(',').nth(1).ok_or("Ungültiges Bild")?.to_string();
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64).map_err(err("Ungültiges Bild"))?;
    tauri::async_runtime::spawn_blocking(move || ocr_bytes(bytes)).await.map_err(err("Texterkennung"))?
}

// ------------------------------------------------------------------ PDF direkt speichern

/// Speichert die aktuelle Druckansicht (@media print) als PDF – über WebView2 PrintToPdf
#[tauri::command]
pub async fn save_pdf(window: tauri::WebviewWindow, path: String, breite: Option<f64>, hoehe: Option<f64>) -> Result<(), String> {
    let (bw, bh) = (breite.unwrap_or(8.27), hoehe.unwrap_or(11.69));
    if let Some(d) = Path::new(&path).parent() {
        std::fs::create_dir_all(d).map_err(err("Ordner konnte nicht angelegt werden"))?;
    }
    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    #[cfg(windows)]
    {
        let p = path.clone();
        let tx2 = tx.clone();
        window
            .with_webview(move |wv| {
                if let Err(e) = unsafe { pdf_windows(wv, &p, tx2.clone(), bw, bh) } {
                    let _ = tx2.send(Err(e));
                }
            })
            .map_err(err("PDF"))?;
    }
    #[cfg(not(windows))]
    {
        let _ = (&window, bw, bh);
        let _ = tx.send(Err("PDF-Speichern gibt es nur unter Windows".into()));
    }
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(std::time::Duration::from_secs(60)).unwrap_or(Err("PDF: Zeitüberschreitung".into()))
    })
    .await
    .map_err(err("PDF"))?
}

#[cfg(windows)]
unsafe fn pdf_windows(
    wv: tauri::webview::PlatformWebview,
    path: &str,
    tx: std::sync::mpsc::Sender<Result<(), String>>,
    bw: f64,
    bh: f64,
) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use webview2_com::PrintToPdfCompletedHandler;
    use windows::core::{Interface, HSTRING};
    let e = |e: windows::core::Error| format!("PDF: {}", e.message());
    let core = wv.controller().CoreWebView2().map_err(e)?;
    let core7: ICoreWebView2_7 = core.cast().map_err(e)?;
    let env6: ICoreWebView2Environment6 = wv.environment().cast().map_err(e)?;
    let set = env6.CreatePrintSettings().map_err(e)?;
    set.SetShouldPrintBackgrounds(true).map_err(e)?;
    set.SetShouldPrintHeaderAndFooter(false).map_err(e)?;
    set.SetMarginTop(0.0).map_err(e)?;
    set.SetMarginBottom(0.0).map_err(e)?;
    set.SetMarginLeft(0.0).map_err(e)?;
    set.SetMarginRight(0.0).map_err(e)?;
    set.SetPageWidth(bw).map_err(e)?;
    set.SetPageHeight(bh).map_err(e)?;
    let handler = PrintToPdfCompletedHandler::create(Box::new(move |hr, ok| {
        let _ = tx.send(if hr.is_ok() && ok { Ok(()) } else { Err("PDF konnte nicht gespeichert werden (Datei geöffnet?)".into()) });
        Ok(())
    }));
    core7.PrintToPdf(&HSTRING::from(path), &set, &handler).map_err(e)
}


/// PDF für ein Modul im Rahmen: die Druckansicht des Moduls wird in einem unsichtbaren
/// Hilfsfenster geladen und dort mit WebView2 als PDF gespeichert (sonst würde der ganze Rahmen gedruckt).
#[tauri::command]
pub async fn save_pdf_html(app: tauri::AppHandle, html: String, path: String, breite: Option<f64>, hoehe: Option<f64>) -> Result<(), String> {
    use tauri::{WebviewUrl, WebviewWindowBuilder};
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let w = WebviewWindowBuilder::new(&app, format!("druck{ms}"), WebviewUrl::App("module/_druck.html".into()))
        .title("PDF")
        .inner_size(900.0, 1200.0)
        .position(-30000.0, -30000.0)
        .decorations(false)
        .skip_taskbar(true)
        .focused(false)
        .visible(true)
        .build()
        .map_err(err("PDF-Fenster"))?;
    let warte = |ms: u64| tauri::async_runtime::spawn_blocking(move || std::thread::sleep(std::time::Duration::from_millis(ms)));
    let _ = warte(800).await;
    let js = format!("document.open();document.write({});document.close();", serde_json::to_string(&html).map_err(err("PDF"))?);
    let r = match w.eval(&js) {
        Ok(_) => {
            let _ = warte(1200).await;
            save_pdf(w.clone(), path, breite, hoehe).await
        }
        Err(e) => Err(format!("PDF: {e}")),
    };
    let _ = w.destroy();
    r
}

/// Verknüpfung „HTT Büro“ auf dem Desktop anlegen (falls noch keine da ist). Rückgabe: "neu" oder "da".
#[tauri::command]
pub fn desktop_verknuepfung(name: String, auffrischen: Option<bool>) -> Result<String, String> {
    #[cfg(windows)]
    {
        use base64::Engine;
        use std::os::windows::process::CommandExt;
        let exe = std::env::current_exe().map_err(err("Programmpfad"))?;
        let dir = exe.parent().map(|d| d.to_path_buf()).unwrap_or_default();
        let f = auffrischen.unwrap_or(false);
        // Logo als eigene Datei mit Versionsnummer im Namen: Windows kennt den Pfad noch nicht und zeigt sicher das neue Symbol
        let mut ico = exe.to_string_lossy().to_string() + ",0";
        if f {
            let neu = dir.join(format!("logo-{}.ico", env!("CARGO_PKG_VERSION")));
            if let Ok(rd) = std::fs::read_dir(&dir) {
                for e in rd.flatten() {
                    let n = e.file_name().to_string_lossy().to_string();
                    if n.starts_with("logo-") && n.ends_with(".ico") && e.path() != neu { let _ = std::fs::remove_file(e.path()); }
                }
            }
            if std::fs::write(&neu, include_bytes!("../icons/icon.ico")).is_ok() { ico = neu.to_string_lossy().to_string() + ",0"; }
        }
        let q = |s: &str| format!("'{}'", s.replace('\'', "''"));
        let ps = format!(
            "$d=[Environment]::GetFolderPath('Desktop');$l=Join-Path $d ({n}+'.lnk');$f={f};$sh=New-Object -ComObject WScript.Shell;if((Test-Path $l) -and -not $f){{'da'}}else{{if(Test-Path $l){{Remove-Item $l -Force}};$s=$sh.CreateShortcut($l);$s.TargetPath={t};$s.WorkingDirectory={w};$s.IconLocation={i};$s.Save();if($f){{try{{Get-ChildItem -Path ([Environment]::GetFolderPath('Programs')) -Recurse -Filter ({n}+'.lnk') -ErrorAction SilentlyContinue|ForEach-Object{{$x=$sh.CreateShortcut($_.FullName);$x.IconLocation={i};$x.Save()}}}}catch{{}};try{{Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\\ie4uinit.exe') -ArgumentList '-show' -WindowStyle Hidden -Wait}}catch{{}}}};'neu'}}",
            n = q(&name), t = q(&exe.to_string_lossy()), w = q(&dir.to_string_lossy()), i = q(&ico), f = if f { "$true" } else { "$false" }
        );
        let utf16: Vec<u8> = ps.encode_utf16().flat_map(|c| c.to_le_bytes()).collect();
        let enc = base64::engine::general_purpose::STANDARD.encode(utf16);
        let out = std::process::Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-EncodedCommand", &enc])
            .creation_flags(0x0800_0000)
            .output()
            .map_err(err("Verknüpfung"))?;
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    }
    #[cfg(not(windows))]
    {
        let _ = (name, auffrischen);
        Err("Nur unter Windows".into())
    }
}

/// Ordner rekursiv kopieren (für die Jahres-Sicherung). `ohne`: Namen von Unterordnern der obersten Ebene, die übersprungen werden.
#[tauri::command]
pub fn copy_dir(from: String, to: String, ohne: Vec<String>) -> Result<u32, String> {
    fn kopiere(a: &Path, b: &Path, n: &mut u32) -> Result<(), String> {
        std::fs::create_dir_all(b).map_err(err("Ordner konnte nicht angelegt werden"))?;
        for e in std::fs::read_dir(a).map_err(err("Ordner nicht lesbar"))? {
            let e = e.map_err(err("Ordner nicht lesbar"))?;
            let p = e.path();
            let z = b.join(e.file_name());
            if p.is_dir() {
                kopiere(&p, &z, n)?;
            } else {
                std::fs::copy(&p, &z).map_err(err("Kopieren fehlgeschlagen"))?;
                *n += 1;
            }
        }
        Ok(())
    }
    let a = PathBuf::from(&from);
    let b = PathBuf::from(&to);
    std::fs::create_dir_all(&b).map_err(err("Ordner konnte nicht angelegt werden"))?;
    let mut n = 0u32;
    for e in std::fs::read_dir(&a).map_err(err("Ordner nicht lesbar"))? {
        let e = e.map_err(err("Ordner nicht lesbar"))?;
        let name = e.file_name().to_string_lossy().to_string();
        if ohne.iter().any(|x| x.eq_ignore_ascii_case(&name)) { continue; }
        let p = e.path();
        if p.is_dir() { kopiere(&p, &b.join(&name), &mut n)?; } else { std::fs::copy(&p, b.join(&name)).map_err(err("Kopieren fehlgeschlagen"))?; n += 1; }
    }
    Ok(n)
}

/// Unterordner eines Ordners (Namen)
#[tauri::command]
pub fn list_subdirs(dir: String) -> Result<Vec<String>, String> {
    let mut v = Vec::new();
    for e in std::fs::read_dir(&dir).map_err(err("Ordner nicht lesbar"))? {
        let e = e.map_err(err("Ordner nicht lesbar"))?;
        if e.path().is_dir() { v.push(e.file_name().to_string_lossy().to_string()); }
    }
    v.sort();
    Ok(v)
}

/// Alte Tagessicherung löschen – nur Ordner „…\sicherung\taeglich\<Datum>“ oder „HTT-Sicherung <Datum>“
#[tauri::command]
pub fn remove_sicherung_dir(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    let name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let eltern = p.parent().and_then(|d| d.file_name()).map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    let datum = name.chars().rev().take(10).collect::<String>().chars().rev().collect::<String>();
    let ist_datum = datum.len() == 10 && datum.chars().enumerate().all(|(i, c)| if i == 4 || i == 7 { c == '-' } else { c.is_ascii_digit() });
    let vorne: String = name.chars().take(10).collect();
    let vor_datum = vorne.len() == 10 && vorne.chars().enumerate().all(|(i, c)| if i == 4 || i == 7 { c == '-' } else { c.is_ascii_digit() });
    let ok = (ist_datum && ((eltern == "taeglich" && name.len() == 10) || name.starts_with("HTT-Sicherung ")))
        || (eltern == "vor-rueckholung" && vor_datum && name.len() == 15);
    if !ok { return Err("Nur alte Tagessicherungen dürfen gelöscht werden.".into()); }
    std::fs::remove_dir_all(&p).map_err(err("Löschen fehlgeschlagen"))
}
