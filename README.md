# HTT Büro

Windows-App für den Betrieb: Projekte, Angebote und Rechnungen, Kunden, Lager, DiCo, Pläne, POS und Jahresbilanz in einem Programm.

- `src/index.html`, `planung.js`, `pruefhandy.js`, `anleitung.js`: Rahmen mit Seitenleiste, Heute, Planung, Prüflisten, Anleitung, Einstellungen, Datensicherung
- `src/module/`: alle Module (Angebote, DiCo, Hydraulikschema, Stromlaufplan, Jahresbilanz, POS, Elektroplan, Badplaner, Dachplaner). Sie werden direkt hier bearbeitet; die früheren Einzel-Repositories sind stillgelegt
- `module-quelle/dachplaner/`: Quellcode des Dachplaners (PV-Dachplaner 0.22.0). Nach Änderungen dort `npm ci && npx tsc --noEmit && npx vite build`; das Ergebnis landet fertig in `src/module/dachplaner/` und wird mit hochgeladen. Anbindung an HTT Büro: `src/htt/`
- `src/start.js`: Startbild mit Firmenlogo
- gemeinsame Teile: `_shim.js` (Zugriff auf Windows), `_htt.js` (Datenkern), `_normen.js` (Norm-Vorgaben), `_plan.js`/`_plan.css` (Elektroplan und Badplaner), `_vendor/` (Excel-Leser). DiCo zeichnet direkt mit dem Stromlaufplan-Modul (`?embed=1`)
- `normen.json`: Normenliste für DiCo, wird beim Start abgerufen
- `tests/`: automatische Tests, `python3 tests/test_buero.py [modul]`
- Handy-Seite: entsteht bei jedem Release aus dem Angebots-Modul (`.github/workflows/handy.yml`)
- `src-tauri/`: Windows-Teil (Dateien, PDF, Texterkennung, Update)

Alle Daten liegen im Ordner „HTT-Daten“ (einstellbar unter Einstellungen → Datensicherung), die Programm-Einstellungen in `%APPDATA%\com.stefantappeiner.appzentrale\apps.json`.

## Neue Version veröffentlichen
1. `python3 tests/test_buero.py` – alles muss OK sein.
2. Version in `src-tauri/tauri.conf.json`, `package.json` und `src-tauri/Cargo.toml` erhöhen.
3. Auf `main` hochladen – erst laufen die Tests, danach legt der Build Tag und Release selbst an. HTT Büro bietet das Update beim nächsten Start an.

## Einmalig einrichten (GitHub → Settings → Secrets and variables → Actions)
- `TAURI_SIGNING_PRIVATE_KEY` = Inhalt der Schlüsseldatei (NICHT ins Repository hochladen)
