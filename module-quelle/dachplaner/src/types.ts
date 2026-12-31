import { Drawing, emptyDrawing, normalizeDrawing } from './drawing/model';
import type { OutputOptions } from './output/sheet';

/** Ein gespeichertes Projekt (wird als projekt.json abgelegt und als JSON versendet). */
export interface Project {
  /** Gedruckte Belegungspläne mit Passmarken (für das Einlesen der Tigo-Codes per Foto). */
  photoPrints?: PhotoPrint[];
  format: 'pv-dachplaner';
  version: 1;
  id: string;
  /** Projektnummer in HTT Büro (projekte.json). */
  projekt?: string;
  name: string;
  bauherr: string;
  gemeinde: string;
  kg: string;
  parzelle: string;
  createdAt: string;
  updatedAt: string;
  /** Kartenansicht in ETRS89 / UTM 32N (EPSG:25832). */
  view?: { center: [number, number]; resolution: number };
  /** Hervorgehobene Parzelle(n) des Projekts als GeoJSON-Features (EPSG:25832). */
  parcels: ParcelRef[];
  /** Zeichnung: Dachflächen, Linien, Öffnungen, Module. */
  drawing: Drawing;
  /** Zuletzt verwendete Einstellungen der Planausgabe. */
  output?: Partial<OutputOptions>;
  /** Zusatzdokumente (Abnahme, Messprotokolle …), Dateien im Projektordner „dokumente“. */
  docs?: ProjectDocs;
}

export interface DocItem {
  id: string;
  cat: string;
  /** Anzeigename (ursprünglicher Dateiname) */
  name: string;
  /** Datei im Projektordner „dokumente“ */
  file: string;
  size: number;
  pages?: number;
  /** Hochgeladen am (ISO) */
  date: string;
  /** Beim Export vorausgewählt */
  export: boolean;
  kind: 'pdf' | 'image';
}

export interface ProjectDocs { cats: { id: string; name: string; hint?: string }[]; items: DocItem[] }

export function defaultDocs(): ProjectDocs {
  return {
    cats: [
      { id: 'abnahme', name: 'Abnahme', hint: 'Abnahmeprotokoll, Übergabe an den Kunden' },
      { id: 'mess', name: 'Messprotokolle', hint: 'DC-Messung, Isolation, Erdung' },
      { id: 'konf', name: 'Konformitäten', hint: 'Konformitätserklärung (DiCo), CE, Zertifikate' },
      { id: 'spi', name: 'Test Netz- und Anlagenschutz', hint: 'Prüfung SPI / Netzüberwachung (CEI 0-21)' },
      { id: 'batterie', name: 'Batteriespeicher', hint: 'Datenblatt, Inbetriebnahme, Garantie, Seriennummern' },
      { id: 'sonst', name: 'Sonstiges', hint: 'z. B. Fotos, Wartungsvertrag' },
    ],
    items: [],
  };
}

export interface ParcelRef {
  label: string;
  kg: string;
  geometry: unknown; // GeoJSON-Geometrie
}

/** Firmendaten und Plankopf-Einstellungen. */
export interface Settings {
  firma: string;
  adresse: string;
  telefon: string;
  email: string;
  mwst: string;
  kuerzel: string;
  /** Logo als data-URL (PNG, JPG oder SVG). */
  logo?: string;
  plankopf: Record<PlankopfFeld, boolean>;
  /** Exportordner; leer = Desktop. */
  exportDir?: string;
  /** 'fragen': Speichern-Fenster startet im Exportordner · 'direkt': ohne Rückfrage dort speichern. */
  exportMode: 'fragen' | 'direkt';
  /** Export zusätzlich im Projektordner von HTT Büro ablegen (Standard: ja). */
  projAblage?: boolean;
  openAfterExport: boolean;
  /** Projektordner; leer = Dokumente\PV-Dachplaner\Projekte. */
  projectDir?: string;
  startAnim: boolean;
  /** Tempo der Startanimation. */
  splashSpeed: 'schnell' | 'normal';
  motion: 'normal' | 'reduziert';
  updateMode: 'auto' | 'melden';
  /** Zuletzt gesehene Version (für „Neu in …“). */
  seenVersion?: string;
  planDefaults: PlanDefaults;
}

export interface PlanDefaults {
  plannr: string; plannrStr: string; index: string;
  background: 'zart' | 'weiss'; overview: boolean;
  text: { legend: number; modules: number; labels: number };
  exportPick: { title: boolean; toc: boolean; belegung: boolean; string: boolean; matPdf: boolean; xlsx: boolean; xml: boolean; sheets: boolean };
}

export const defaultPlanDefaults = (): PlanDefaults => ({
  plannr: 'PV-01', plannrStr: 'PV-02', index: 'A', background: 'zart', overview: true,
  text: { legend: 2.5, modules: 2.5, labels: 3.2 },
  exportPick: { title: false, toc: false, belegung: true, string: false, matPdf: false, xlsx: false, xml: false, sheets: true },
});

export type PlankopfFeld =
  | 'projekt' | 'bauherr' | 'ort' | 'planinhalt' | 'massstab' | 'datum' | 'gezeichnet' | 'module';

export const PLANKOPF_FELDER: [PlankopfFeld, string][] = [
  ['projekt', 'Projekt'],
  ['bauherr', 'Bauherr'],
  ['ort', 'Gemeinde · KG · Parzelle'],
  ['planinhalt', 'Planinhalt'],
  ['massstab', 'Maßstab · Format'],
  ['datum', 'Datum · Plan-Nr. · Index'],
  ['gezeichnet', 'gezeichnet'],
  ['module', 'Module gesamt'],
];

export function defaultSettings(): Settings {
  return {
    firma: '', adresse: '', telefon: '', email: '', mwst: '', kuerzel: '',
    plankopf: Object.fromEntries(PLANKOPF_FELDER.map(([k]) => [k, true])) as Settings['plankopf'],
    exportMode: 'fragen', openAfterExport: false, startAnim: true, splashSpeed: 'schnell', motion: 'normal', updateMode: 'auto',
    planDefaults: defaultPlanDefaults(),
  };
}

export function newProject(data: Pick<Project, 'name' | 'bauherr' | 'gemeinde' | 'kg' | 'parzelle'> & { projekt?: string }): Project {
  const now = new Date().toISOString();
  return {
    format: 'pv-dachplaner', version: 1, id: crypto.randomUUID(), ...data,
    createdAt: now, updatedAt: now, parcels: [],
    drawing: emptyDrawing(),
  };
}

/** Prüft eine eingelesene Datei und ergänzt fehlende Felder. */
export function parseProject(text: string): Project {
  let raw: any;
  try { raw = JSON.parse(text); } catch { throw new Error('Die Datei ist kein gültiges JSON.'); }
  if (!raw || raw.format !== 'pv-dachplaner') throw new Error('Die Datei ist kein PV-Dachplaner-Projekt.');
  if (raw.version > 1) throw new Error('Das Projekt stammt aus einer neueren Programmversion. Bitte Programm aktualisieren.');
  const base = newProject({ name: 'Projekt', bauherr: '', gemeinde: '', kg: '', parzelle: '' });
  return { ...base, ...raw, drawing: normalizeDrawing(raw.drawing), parcels: raw.parcels ?? [] };
}

export interface PhotoPrint { id: string; date: string; format: string; W: number; H: number; stickers: { key: string; x: number; y: number; s: number }[] }
