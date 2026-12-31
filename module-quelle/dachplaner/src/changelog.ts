/** Änderungsprotokoll: neueste Version zuerst. Erste 3 Punkte erscheinen in der Update-Karte. */
export interface Release { v: string; date: string; items: [string, string][] }

export const CHANGELOG: Release[] = [
  { v: '0.22.0', date: '10.12.2026', items: [
    ['Tigo-Codes per Foto', 'beklebten Belegungsplan fotografieren und einlesen (Reiter Optimierung)'],
    ['Passmarken', 'im Belegungsplan für das Foto-Einlesen, Ausgabe → Darstellung'],
    ['Tigo-Nummern', 'im Belegungsplan ein-/ausblendbar, Liste als Excel'],
  ] },
  { v: '0.21.0', date: '10.12.2026', items: [
    ['Montagesätze', 'Material je Eindeckung selbst zusammenstellen (Datenbank → Montage)'],
    ['Dachfläche', 'Montagesatz automatisch über die Eindeckung, je Fläche änderbar'],
    ['Materialliste', 'nach Dachfläche oder zusammengefasst'],
  ] },
  { v: '0.20.1', date: '10.12.2026', items: [
    ['String-Beschriftung', 'aneinandergrenzende Felder zählen als ein Block: ein Etikett pro String, nur am Außenrand'],
  ] },
  { v: '0.20.0', date: '10.12.2026', items: [
    ['String-Beschriftung', 'jeder String im Belegungs- und Stringplan beschriftet (Name, Module, WR-Eingang)'],
    ['Ein String im Feld', 'Etikett am Stringanfang mit Führungslinie'],
    ['Mehrere Strings im Feld', 'Klammer am Feldrand zeigt die Aufteilung'],
  ] },
  { v: '0.19.1', date: '09.12.2026', items: [
    ['Neuer Name', 'PhotoVolt · by HTT'],
    ['Startanimation', 'schneller (ca. 1,3 s), in den Einstellungen Aus / Schnell / Normal'],
  ] },
  { v: '0.19.0', date: '09.12.2026', items: [
    ['Einstellungen', 'Zahnrad oben rechts, z. B. Exportordner Desktop, Vorgaben für neue Pläne'],
    ['Startanimation', 'abschaltbar in den Einstellungen'],
    ['Updates', 'laden im Hintergrund, statt das Programm zu sperren'],
  ] },
  { v: '0.18.0', date: '09.12.2026', items: [
    ['Rechte Leiste', 'aufklappbare Abschnitte mit Kurzinfo'],
    ['Ausgabe', 'Materialliste im eigenen Fenster'],
    ['Dokumente', 'neue Kategorie Batteriespeicher'],
  ] },
  { v: '0.17.0', date: '08.12.2026', items: [
    ['Titelblatt', 'mit Übersicht und allen Firmendaten'],
    ['Inhaltsverzeichnis', 'anklickbar, mit PDF-Lesezeichen'],
  ] },
  { v: '0.16.0', date: '07.12.2026', items: [
    ['Zusatzdokumente', 'Abnahme, Messprotokolle, Konformitäten, SPI-Test mit exportieren'],
  ] },
  { v: '0.15.0', date: '06.12.2026', items: [
    ['Stringplan', 'als eigener Plan'],
    ['Export', 'Auswahl was exportiert wird, Materialliste als XML'],
  ] },
  { v: '0.14.0', date: '05.12.2026', items: [
    ['Optimierung', 'Tigo TS4 mit CCA und TAP in der Materialliste'],
  ] },
];

export function releaseOf(v: string) { return CHANGELOG.find(r => r.v === v); }
