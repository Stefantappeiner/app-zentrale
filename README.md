# App-Zentrale

Windows-App zum Verwalten eigener und fremder Apps an einem Ort:

- **GitHub-Apps** (z. B. DiCo Manager, Jahresbilanz, Hydraulikschema): installierte Version vs. neueste Veröffentlichung, Installieren und Aktualisieren mit einem Klick
- **Web-Apps / Links**: öffnen im Standard-Browser
- **Windows-Programme**: starten, Version anzeigen, deinstallieren
- Kategorien, Favoriten, Notizen, Suche (Strg+F), F5 = alles neu prüfen
- Reiter „Installierte Programme“: alle Programme des PCs, zu „Meine Apps“ hinzufügen oder deinstallieren
- Export/Import der App-Liste (z. B. für einen zweiten PC)
- Die App-Zentrale aktualisiert sich selbst (wie DiCo Manager und Jahresbilanz)

Die App-Liste liegt unter `%APPDATA%\com.stefantappeiner.appzentrale\apps.json` (mit Sicherung `apps.backup.json`).

## Neue Version veröffentlichen
1. Version in `src-tauri/tauri.conf.json` erhöhen (z. B. 1.0.1).
2. Änderung auf `main` hochladen – der Build startet automatisch und legt Tag und Release selbst an.
3. Installierte App-Zentralen bieten das Update beim nächsten Start an.

## Einmalig einrichten (GitHub → Settings → Secrets and variables → Actions)
- `TAURI_SIGNING_PRIVATE_KEY` = Inhalt der Datei `app-zentrale.key` (NICHT ins Repository hochladen)
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` wird nicht gebraucht (Schlüssel hat kein Passwort) – nicht anlegen

## Hinweise
- GitHub-Apps müssen **öffentlich** sein und ein Release mit `.exe`- oder `.msi`-Installer haben.
- „Ohne Rückfragen installieren“ nutzt `/S` (NSIS/Tauri) bzw. `/passive` (MSI). Für fremde Installer anderer Bauart das Häkchen entfernen.
- Programme, die „für alle Benutzer“ installiert sind, fragen beim Deinstallieren nach Administratorrechten.
