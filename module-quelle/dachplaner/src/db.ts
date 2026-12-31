/**
 * Hinterlegte Daten: Wechselrichter, PV-Module, Montagesystem (Würth).
 * Liegt lokal als datenbank.json und kann als Datei weitergegeben werden.
 */

/** Hinterlegtes Datenblatt (PDF im Programmordner „datenblaetter“). */
export interface SheetRef { file: string; name: string; size: number }

export interface InverterModel {
  id: string;
  datenblatt?: SheetRef;
  hersteller: string;
  modell: string;
  hybrid: boolean;
  /** 1 = einphasig, 3 = dreiphasig */
  phasen: 1 | 3;
  /** AC-Nennleistung in kW */
  kw: number;
  mppt: number;
  /** Max. DC-Eingangsspannung in V */
  udcMax: number;
  /** MPP-Spannungsbereich (Volllast) in V */
  mppMin: number;
  mppMax: number;
  /** Max. Eingangsstrom je MPPT in A (Liste je Eingang, sonst gleicher Wert für alle) */
  imax: number[];
  /** Feste Grenzwerte (Module je String), ersetzen die Berechnung */
  fixMin?: number;
  fixMax?: number;
  notiz?: string;
}

export interface PvModuleModel {
  id: string;
  datenblatt?: SheetRef;
  hersteller: string;
  modell: string;
  wp: number;
  /** Maße in mm */
  breite: number;
  laenge: number;
  voc: number;
  vmp: number;
  isc: number;
  imp: number;
  /** Temperaturkoeffizient Voc in %/K (negativ) */
  tkVoc: number;
  /** Temperaturkoeffizient Pmax in %/K (für Vmp bei Wärme) */
  tkP: number;
}

/** Leistungsoptimierer je Modul (z. B. Tigo TS4). */
export interface OptimizerModel {
  id: string;
  datenblatt?: SheetRef;
  hersteller: string;
  modell: string;
  /** Max. Modulleistung in W */
  pmax: number;
  /** Max. Eingangsspannung (Voc bei tiefster Temperatur) in V */
  umax: number;
  /** Max. Eingangsstrom Imp / Isc in A */
  imp: number;
  isc: number;
  artnr?: string;
}

export type ArticleKey =
  | 'cca' | 'tap' | 'schiene' | 'verbinder' | 'haken' | 'befestigung' | 'endklemme' | 'mittelklemme' | 'endkappe'
  | 'schrauben' | 'kabel' | 'stecker' | 'erdklemme' | 'erdkabel';

export interface Article { name: string; hersteller: string; artnr: string; einheit: string; datenblatt?: SheetRef }

/** Bezugsgröße einer Position im Montagesatz. */
export type Bezug = 'modul' | 'reihe' | 'befest' | 'schiene' | 'schieneM' | 'stoss' | 'ende' | 'endklemme' | 'mittelklemme' | 'flaeche' | 'anlage';
export const BEZUG: [Bezug, string][] = [
  ['modul', 'Modul'], ['reihe', 'Modulreihe'], ['befest', 'Befestigungspunkte'], ['schiene', 'Schienenstücke'],
  ['schieneM', 'Meter Schiene'], ['stoss', 'Schienenstöße'], ['ende', 'Schienenenden'], ['endklemme', 'Endklemmen'],
  ['mittelklemme', 'Mittelklemmen'], ['flaeche', 'Dachfläche'], ['anlage', 'Anlage (pauschal)'],
];
export interface SetItem { id: string; name: string; hersteller: string; artnr: string; einheit: string; bezug: Bezug; faktor: number; reserve: number; datenblatt?: SheetRef }
/** Eindeckung: Material-ID der Dachfläche oder 'carport' für Carport / Überdachung. */
export interface MountSet { id: string; name: string; eindeckungen: string[]; schienenLaenge: number; hakenAbstand: number; ueberstand: number; items: SetItem[] }

export interface Mount {
  /** Standardlänge der Montageschiene in mm */
  schienenLaenge: number;
  /** Max. Abstand der Dachhaken in mm */
  hakenAbstand: number;
  /** Überstand der Schiene über das Modulende in mm */
  ueberstand: number;
  /** Kabelweg vom Dach zum Wechselrichter in m (je Leitung) */
  kabelweg: number;
  /** Zuschlag Kabel in % */
  kabelZuschlag: number;
  /** Schrauben je Dachhaken */
  schraubenJeHaken: number;
  /** Tiefste / höchste Zelltemperatur für die Stringgrenzen in °C */
  tMin: number;
  tMax: number;
  artikel: Record<ArticleKey, Article>;
  /** Montagesätze je Eindeckung (Schienen, Haken, Klemmen …). */
  saetze: MountSet[];
}

export const ALL_COVERINGS = ['none', 'ziegel', 'schiefer', 'schindel', 'blech-grau', 'blech-anthrazit', 'blech-rot', 'flach', 'gruen'];

/** Montagesätze aus den bisherigen Einzelartikeln (gleiche Mengen wie vor Version 0.21). */
export function setsFromArticles(m: Pick<Mount, 'artikel' | 'schienenLaenge' | 'hakenAbstand' | 'ueberstand' | 'schraubenJeHaken'>): MountSet[] {
  const it = (k: ArticleKey, bezug: Bezug, faktor = 1): SetItem => {
    const a = m.artikel[k];
    return { id: k, name: a.name, hersteller: a.hersteller, artnr: a.artnr, einheit: a.einheit, bezug, faktor, reserve: 0, datenblatt: a.datenblatt };
  };
  const base = { schienenLaenge: m.schienenLaenge, hakenAbstand: m.hakenAbstand, ueberstand: m.ueberstand };
  const common = [it('schiene', 'schiene'), it('verbinder', 'stoss'), it('endklemme', 'endklemme'), it('mittelklemme', 'mittelklemme'), it('endkappe', 'ende'), it('erdklemme', 'reihe', 2)];
  return [
    { id: 'standard', name: 'Standard', eindeckungen: [...ALL_COVERINGS], ...base,
      items: [it('haken', 'befest'), it('schrauben', 'befest', m.schraubenJeHaken), ...common] },
    { id: 'carport', name: 'Carport / Überdachung', eindeckungen: ['carport'], ...base,
      items: [it('befestigung', 'befest'), it('schrauben', 'befest', m.schraubenJeHaken), ...common.map(x => ({ ...x, id: x.id + '-c' }))] },
  ];
}

/** Montagesatz für eine Dachfläche: eigene Wahl, sonst über Dachtyp bzw. Eindeckung, sonst erster Satz. */
export function setFor(m: Mount, area: { type?: string; material?: string; mountSet?: string } | undefined): MountSet {
  const byId = area?.mountSet && m.saetze.find(x => x.id === area.mountSet);
  if (byId) return byId;
  const carport = area && (area.type === 'carport' || area.type === 'ueberdachung');
  const key = carport ? 'carport' : (area?.material ?? 'none');
  return m.saetze.find(x => x.eindeckungen.includes(key)) ?? m.saetze.find(x => x.eindeckungen.includes(area?.material ?? 'none'))
    ?? m.saetze.find(x => x.eindeckungen.includes('none')) ?? m.saetze[0];
}

export interface Database {
  version: 1;
  wechselrichter: InverterModel[];
  module: PvModuleModel[];
  optimierer: OptimizerModel[];
  montage: Mount;
}

export const ARTICLE_ORDER: ArticleKey[] = [
  'schiene', 'verbinder', 'haken', 'befestigung', 'schrauben', 'endklemme', 'mittelklemme', 'endkappe',
  'kabel', 'stecker', 'erdklemme', 'erdkabel', 'cca', 'tap',
];

export function defaultMount(): Mount {
  return {
    schienenLaenge: 4400, hakenAbstand: 1200, ueberstand: 100, kabelweg: 20, kabelZuschlag: 10, schraubenJeHaken: 2,
    tMin: -20, tMax: 70,
    artikel: {
      schiene: { name: 'Montageschiene', hersteller: 'Würth', artnr: '', einheit: 'Stk' },
      verbinder: { name: 'Schienenverbinder', hersteller: 'Würth', artnr: '', einheit: 'Stk' },
      haken: { name: 'Dachhaken', hersteller: 'Würth', artnr: '', einheit: 'Stk' },
      befestigung: { name: 'Befestigung Carport', hersteller: 'Würth', artnr: '', einheit: 'Stk' },
      schrauben: { name: 'Holzbauschraube', hersteller: 'Würth', artnr: '', einheit: 'Stk' },
      endklemme: { name: 'Endklemme', hersteller: 'Würth', artnr: '', einheit: 'Stk' },
      mittelklemme: { name: 'Mittelklemme', hersteller: 'Würth', artnr: '', einheit: 'Stk' },
      endkappe: { name: 'Endkappe Schiene', hersteller: 'Würth', artnr: '', einheit: 'Stk' },
      kabel: { name: 'Solarkabel 6 mm²', hersteller: '', artnr: '', einheit: 'm' },
      stecker: { name: 'MC4-Steckerpaar', hersteller: '', artnr: '', einheit: 'Paar' },
      erdklemme: { name: 'Erdungsklemme', hersteller: 'Würth', artnr: '', einheit: 'Stk' },
      erdkabel: { name: 'Erdungsleitung 16 mm²', hersteller: '', artnr: '', einheit: 'm' },
      cca: { name: 'CCA Steuergerät (Optimierer)', hersteller: 'Tigo', artnr: '', einheit: 'Stk' },
      tap: { name: 'TAP Funkempfänger (Optimierer)', hersteller: 'Tigo', artnr: '', einheit: 'Stk' },
    },
    saetze: [],
  };
}

/** Werte aus den Datenblättern der Hersteller (Stand 2026). Bitte vor Verwendung prüfen. */
export function defaultInverters(): InverterModel[] {
  const fr = (id: string, kw: number, mppMin: number): InverterModel => ({
    id, hersteller: 'Fronius', modell: `Symo GEN24 ${kw.toFixed(1)} Plus`, hybrid: true, phasen: 3, kw, mppt: 2,
    udcMax: 1000, mppMin, mppMax: 800, imax: [25, 12.5],
  });
  return [
    { id: 'fr-primo-gen24-6-plus', hersteller: 'Fronius', modell: 'Primo GEN24 6.0 Plus', hybrid: true, phasen: 1, kw: 6, mppt: 2, udcMax: 600, mppMin: 230, mppMax: 480, imax: [22, 12] },
    fr('fr-symo-gen24-6-plus', 6, 174),
    fr('fr-symo-gen24-8-plus', 8, 224),
    fr('fr-symo-gen24-10-plus', 10, 278),
    { id: 'hw-6ktl-l1', hersteller: 'Huawei', modell: 'SUN2000-6KTL-L1', hybrid: true, phasen: 1, kw: 6, mppt: 2, udcMax: 600, mppMin: 90, mppMax: 560, imax: [12.5] },
    ...[5, 6, 8, 10].map(kw => ({
      id: `hw-${kw}ktl-m1`, hersteller: 'Huawei', modell: `SUN2000-${kw}KTL-M1`, hybrid: true, phasen: 3 as const, kw, mppt: 2,
      udcMax: 1100, mppMin: 140, mppMax: 980, imax: [13.5], notiz: 'High Current Version',
    })),
  ];
}

export function defaultModules(): PvModuleModel[] {
  return [
    { id: 'muster-430', hersteller: 'Muster', modell: 'Glas-Glas 430 Wp (bitte anpassen)', wp: 430, breite: 1134, laenge: 1722, voc: 38.9, vmp: 32.3, isc: 14.0, imp: 13.3, tkVoc: -0.25, tkP: -0.30 },
    { id: 'muster-500', hersteller: 'Muster', modell: 'Glas-Glas 500 Wp (bitte anpassen)', wp: 500, breite: 1134, laenge: 1954, voc: 45.0, vmp: 37.6, isc: 14.0, imp: 13.3, tkVoc: -0.25, tkP: -0.30 },
  ];
}

/** Tigo TS4-A-O laut Datenblatt (700 W: Rev. 1.4, 725 W: 2025). */
export function defaultOptimizers(): OptimizerModel[] {
  return [
    { id: 'tigo-ts4-a-o-700', hersteller: 'Tigo', modell: 'TS4-A-O 700 W', pmax: 700, umax: 80, imp: 15, isc: 20 },
    { id: 'tigo-ts4-a-o-725', hersteller: 'Tigo', modell: 'TS4-A-O 725 W', pmax: 725, umax: 80, imp: 16, isc: 22 },
  ];
}

export function defaultDatabase(): Database {
  const montage = defaultMount();
  montage.saetze = setsFromArticles(montage);
  return { version: 1, wechselrichter: defaultInverters(), module: defaultModules(), optimierer: defaultOptimizers(), montage };
}

export function normalizeDatabase(raw: any): Database {
  const def = defaultDatabase();
  if (!raw || typeof raw !== 'object') return def;
  const m = { ...def.montage, ...(raw.montage ?? {}) };
  m.artikel = { ...def.montage.artikel };
  for (const k of ARTICLE_ORDER) {
    const a = raw.montage?.artikel?.[k];
    if (!a) continue;
    const next = { ...def.montage.artikel[k], ...a };
    // ältere Datenbank: Hersteller stand im Namen („Würth Dachhaken“)
    if (a.hersteller === undefined) {
      const mm = String(a.name ?? '').match(/^Würth\s+(.*)$/);
      next.hersteller = mm ? 'Würth' : '';
      if (mm) next.name = mm[1];
    }
    m.artikel[k] = next;
  }
  // Montagesätze: neu ab 0.21, aus den bisherigen Artikeln übernehmen
  m.saetze = Array.isArray(raw.montage?.saetze) && raw.montage.saetze.length ? raw.montage.saetze : setsFromArticles(m);
  return {
    version: 1,
    wechselrichter: Array.isArray(raw.wechselrichter) ? raw.wechselrichter : def.wechselrichter,
    module: Array.isArray(raw.module) ? raw.module : def.module,
    optimierer: Array.isArray(raw.optimierer) ? raw.optimierer : def.optimierer,
    montage: m,
  };
}

export const invName = (m: { hersteller: string; modell: string }) => `${m.hersteller} ${m.modell}`;

export function imaxOf(inv: InverterModel, mppt: number) {
  return inv.imax[mppt] ?? inv.imax[inv.imax.length - 1] ?? Infinity;
}

export interface StringLimits { min: number; max: number; imax: number; fixed: boolean; vocCold: number; vmpHot: number }

/**
 * Grenzwerte (Module je String) für einen MPPT:
 * max = Udc max / Voc bei tMin, min = MPP min / Vmp bei tMax.
 */
export function stringLimits(inv: InverterModel, mod: PvModuleModel | null | undefined, mount: Mount, mppt: number): StringLimits | null {
  const imax = imaxOf(inv, mppt);
  if (inv.fixMin || inv.fixMax) return { min: inv.fixMin ?? 1, max: inv.fixMax ?? 99, imax, fixed: true, vocCold: 0, vmpHot: 0 };
  if (!mod) return null;
  const vocCold = mod.voc * (1 + (mod.tkVoc / 100) * (mount.tMin - 25));
  const vmpHot = mod.vmp * (1 + (mod.tkP / 100) * (mount.tMax - 25));
  return {
    min: Math.ceil(inv.mppMin / vmpHot),
    max: Math.floor(inv.udcMax / vocCold),
    imax, fixed: false, vocCold, vmpHot,
  };
}

/** Alle Datenblätter der Datenbank (Datei → Verweis). */
export function allSheets(db: Database): SheetRef[] {
  const out = new Map<string, SheetRef>();
  for (const x of [...db.wechselrichter, ...db.module, ...db.optimierer, ...Object.values(db.montage.artikel), ...db.montage.saetze.flatMap(x => x.items)]) if (x.datenblatt) out.set(x.datenblatt.file, x.datenblatt);
  return [...out.values()];
}
