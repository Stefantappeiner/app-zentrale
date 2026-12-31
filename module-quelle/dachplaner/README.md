# PV-Dachplaner

Desktop-Programm zum Zeichnen von 2D-Dachplänen für Photovoltaik- und Solaranlagen,
mit Feldern für 2 × 2 cm QR-Aufkleber pro Modul. Unterlagen: Orthofoto und Katastermappe
des Geoportals Südtirol.

## Installieren

Installer: https://github.com/DarkG4m3r/pv-dachplaner-updates/releases/latest
(`PV-Dachplaner_…_x64-setup.exe`). Danach aktualisiert sich das Programm beim Start selbst.

Projekte liegen unter `Dokumente\PV-Dachplaner\Projekte`, ein Ordner pro Projekt
(`projekt.json`). Firmendaten liegen in den App-Einstellungen.

## Neue Version veröffentlichen

Version in `package.json`, `src-tauri/tauri.conf.json` und `src-tauri/Cargo.toml` erhöhen und
auf `main` pushen. GitHub baut den Installer, signiert ihn und veröffentlicht ihn im öffentlichen
Repo `pv-dachplaner-updates`. Ohne Versionserhöhung wird nichts gebaut.

Benötigte Secrets in diesem Repo: `TAURI_SIGNING_PRIVATE_KEY` (Signaturschlüssel, gut aufbewahren –
ohne ihn können keine Updates mehr signiert werden) und `UPDATES_TOKEN` (Zugriffsschlüssel mit
Schreibrecht auf `pv-dachplaner-updates`).

## Entwickeln

```
npm install
npm run tauri dev     # Desktop-Fenster mit Live-Reload (Rust + Node nötig)
npm run dev           # nur im Browser, Speicher im localStorage
```

Aufbau: Vite + TypeScript + OpenLayers, verpackt mit Tauri 2.

- `src/platform.ts` – Dateien, Dialoge, Netz
- `src/map/geo.ts` – Kartendienste (WMS Orthofoto, WFS Kataster), Parzellensuche
- `src/drawing/` – Datenmodell, Darstellung und Werkzeuge der Zeichnung
- `src/output/sheet.ts` – Planblatt als SVG in mm (Vorschau und PDF über svg2pdf)
- `src/views/` – Projektliste, Editor und Planausgabe

## Stand

- [x] Schritt 1: Projektverwaltung, JSON-Austausch, Firmendaten, Karte mit Orthofoto und Kataster, Parzellensuche
- [x] Schritt 2: Zeichnen (Dachlinien, Dachflächen mit Neigung, Modulfelder, Einzelmodule, Kamine, Strings)
- [x] Schritt 3: PDF-Ausgabe mit Plankopf, Logo, Legende und automatischem Maßstab (A-, B-, C-Formate)
