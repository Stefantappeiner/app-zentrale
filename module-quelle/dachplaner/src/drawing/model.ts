/**
 * Datenmodell der Zeichnung und Geometrie-Hilfen.
 * Alle Koordinaten in Metern, ETRS89 / UTM 32N (EPSG:25832), also echte Grundriss-Koordinaten.
 * Module werden in echter Größe angegeben und in Fallrichtung projiziert (× cos Neigung).
 */

import type { InverterModel, PvModuleModel, OptimizerModel } from '../db';

export type XY = [number, number];
export type Kind = 'pv' | 'sol';
export type RoofType = 'haus' | 'carport' | 'ueberdachung';
export const ROOF_TYPES: [RoofType, string][] = [['haus', 'Hausdach'], ['carport', 'Carport'], ['ueberdachung', 'Überdachung']];

export type NumPattern = 'click' | 'snake' | 'rows';
export type Corner = 'tl' | 'tr' | 'bl' | 'br';

/** Angelegter String mit Nummerierung und Wechselrichter-Eingang. */
export interface StrDef {
  name: string;
  kind: Kind;
  /** erste Nummer (Standard 1) */
  start?: number;
  pattern?: NumPattern;
  corner?: Corner;
  reverse?: boolean;
  /** Wechselrichter der Anlage (ID) und MPPT-Eingang (0 = A) */
  inv?: string;
  mppt?: number;
}

/** Wechselrichter in der Anlage: Modell (Kopie aus der Datenbank) und Seriennummer. */
export interface InverterInst {
  id: string;
  name: string;
  model: InverterModel;
  serial: string;
}

export interface ModuleSpec {
  /** Modulbreite in mm (kurze Seite). */
  modW: number;
  /** Modullänge in mm (lange Seite). */
  modL: number;
  /** Hochformat: lange Seite in Fallrichtung. */
  portrait: boolean;
  /** Abstand zwischen Modulen in mm. */
  gap: number;
}

export interface RoofArea {
  id: string;
  name: string;
  ring: XY[];
  /** Dachneigung in Grad. */
  slope: number;
  /** Fallrichtung (bergab) als mathematischer Winkel in Radiant (0 = Ost, π/2 = Nord). */
  fall: number;
  /** Dacheindeckung (bestimmt die zarte Füllfarbe). */
  material?: MaterialId;
  /** Gesperrt: nicht verschiebbar, Form nicht änderbar, nicht löschbar. */
  locked?: boolean;
  /** Hausdach (Standard), Carport oder Überdachung. */
  type?: RoofType;
  /** Sparren: Abstand und erster Sparren ab linker Ortgangkante, in cm. */
  rafter?: { spacing: number; offset: number };
  /** Montagesatz (ID aus der Datenbank); leer = automatisch über die Eindeckung. */
  mountSet?: string;
}

export type MaterialId = 'none' | 'ziegel' | 'blech-grau' | 'blech-anthrazit' | 'blech-rot' | 'schiefer' | 'schindel' | 'flach' | 'gruen';

/** Dacheindeckungen mit zarten Farben: Füllung und Sparrenlinie. */
export const MATERIALS: { id: MaterialId; label: string; fill: string; line: string }[] = [
  { id: 'none', label: 'Ohne Angabe', fill: '#FFFFFF', line: '#B4BAB5' },
  { id: 'ziegel', label: 'Ziegel', fill: '#F3DDD3', line: '#D9B8AA' },
  { id: 'blech-grau', label: 'Blech grau', fill: '#E1E4E6', line: '#C5CACE' },
  { id: 'blech-anthrazit', label: 'Blech anthrazit', fill: '#D9DBDE', line: '#B5B9BE' },
  { id: 'blech-rot', label: 'Blech rot', fill: '#EFD9D4', line: '#CFA9A1' },
  { id: 'schiefer', label: 'Schiefer', fill: '#DEE2E8', line: '#B9C0CA' },
  { id: 'schindel', label: 'Holzschindel', fill: '#EDE3D3', line: '#D2C2A6' },
  { id: 'flach', label: 'Flachdach / Kies', fill: '#EEEAE0', line: '#D3CDBE' },
  { id: 'gruen', label: 'Gründach', fill: '#E3EDE0', line: '#BCCDB6' },
];

export function material(id: MaterialId | undefined) {
  return MATERIALS.find(m => m.id === id) ?? MATERIALS[0];
}

export interface RoofLine { id: string; coords: XY[] }
export interface Opening { id: string; ring: XY[] }

export interface ModuleField extends ModuleSpec {
  id: string;
  areaId: string | null;
  kind: Kind;
  string: string;
  /** Ecke oben links (bergauf, links von unten gesehen). */
  origin: XY;
  fall: number;
  slope: number;
  cols: number;
  rows: number;
  /** Entfernte Module als "reihe,spalte". */
  removed: string[];
}

export interface SingleModule extends ModuleSpec {
  id: string;
  areaId: string | null;
  kind: Kind;
  string: string;
  center: XY;
  fall: number;
  slope: number;
}

export interface Defaults extends ModuleSpec {
  kind: Kind;
  stringPv: string;
  stringSol: string;
}

export interface Drawing {
  /** Tigo-Codes je Modul (Schlüssel wie in der Nummerierung). */
  tigo?: Record<string, string>;
  /** Seriennummern der PV-Module je Modul. */
  serials?: Record<string, string>;
  /** Seriennummer per Strichcode-Foto bestätigt (Wert = bestätigte Nummer). */
  serialOk?: Record<string, string>;
  /** Hinweis „bitte prüfen“ zur Seriennummer. */
  serialNote?: Record<string, string>;
  areas: RoofArea[];
  lines: RoofLine[];
  openings: Opening[];
  fields: ModuleField[];
  singles: SingleModule[];
  defaults: Defaults;
  /** Selbst gewählte Stringfarben, Schlüssel "pv|S1". */
  colors?: Record<string, string>;
  /** Angelegte Strings (auch solche ohne Module). */
  strDefs?: StrDef[];
  /** Wechselrichter der Anlage. */
  inverters?: InverterInst[];
  /** Gewähltes PV-Modul (Kopie aus der Datenbank) für kWp und Stringgrenzen. */
  pvModule?: PvModuleModel;
  /** Gewählter Optimierer (Kopie aus der Datenbank). Ohne Auswahl: keine Optimierer. */
  optimizer?: OptimizerModel;
  /** PV-Module ohne Optimierer (Schlüssel wie bei assign). Standard: jedes PV-Modul hat einen. */
  optOff?: string[];
  /** Zuweisung je Modul (Schlüssel "feld:r,c" bzw. Einzelmodul-ID): String und Klick-Reihenfolge. s = '' heißt: kein String. */
  assign?: Record<string, { s: string; n: number }>;
}

export function emptyDrawing(): Drawing {
  return {
    areas: [], lines: [], openings: [], fields: [], singles: [],
    defaults: { kind: 'pv', stringPv: 'S1', stringSol: 'T1', modW: 1134, modL: 1722, portrait: true, gap: 20 },
  };
}

/** Ergänzt fehlende Teile (ältere Projektdateien). */
export function normalizeDrawing(raw: any): Drawing {
  const d = emptyDrawing();
  if (!raw || typeof raw !== 'object') return d;
  for (const k of ['areas', 'lines', 'openings', 'fields', 'singles'] as const) if (Array.isArray(raw[k])) (d as any)[k] = raw[k];
  d.defaults = { ...d.defaults, ...(raw.defaults ?? {}) };
  if (raw.colors && typeof raw.colors === 'object') d.colors = { ...raw.colors };
  if (Array.isArray(raw.strDefs)) d.strDefs = raw.strDefs;
  if (raw.assign && typeof raw.assign === 'object') d.assign = { ...raw.assign };
  if (Array.isArray(raw.inverters)) d.inverters = raw.inverters;
  if (raw.pvModule && typeof raw.pvModule === 'object') d.pvModule = raw.pvModule;
  if (raw.optimizer && typeof raw.optimizer === 'object') d.optimizer = raw.optimizer;
  if (Array.isArray(raw.optOff)) d.optOff = raw.optOff;
  if (raw.tigo && typeof raw.tigo === 'object') d.tigo = { ...raw.tigo };
  for (const k of ['serials', 'serialOk', 'serialNote'] as const) if (raw[k] && typeof raw[k] === 'object') d[k] = { ...raw[k] };
  return d;
}

export const uid = () => crypto.randomUUID().slice(0, 8);

// ---------- Vektoren ----------

export const add = (a: XY, b: XY): XY => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: XY, s: number): XY => [a[0] * s, a[1] * s];
export const dot = (a: XY, b: XY) => a[0] * b[0] + a[1] * b[1];
export const len = (a: XY) => Math.hypot(a[0], a[1]);
const rad = (deg: number) => (deg * Math.PI) / 180;

/** f = Fallrichtung (bergab), u = quer dazu (von unten gesehen nach rechts). */
export function axes(fall: number): { f: XY; u: XY } {
  const f: XY = [Math.cos(fall), Math.sin(fall)];
  return { f, u: [-f[1], f[0]] };
}

/** Grundrissmaße eines Moduls in Metern (projiziert). */
export function footprint(spec: ModuleSpec, slope: number) {
  const c = Math.cos(rad(slope));
  const along = (spec.portrait ? spec.modL : spec.modW) / 1000; // in Fallrichtung (wahre Länge)
  const across = (spec.portrait ? spec.modW : spec.modL) / 1000;
  return { su: across, sv: along * c, gu: spec.gap / 1000, gv: (spec.gap / 1000) * c };
}

function rect(o: XY, u: XY, f: XY, su: number, sv: number): XY[] {
  const a = o, b = add(o, mul(u, su)), c = add(b, mul(f, sv)), d = add(o, mul(f, sv));
  return [a, b, c, d, a];
}

export interface PlacedModule {
  key: string;
  r: number;
  c: number;
  ring: XY[];
  center: XY;
  removed: boolean;
}

export function fieldModules(fd: ModuleField): PlacedModule[] {
  const { f, u } = axes(fd.fall);
  const { su, sv, gu, gv } = footprint(fd, fd.slope);
  const removed = new Set(fd.removed);
  const out: PlacedModule[] = [];
  for (let r = 0; r < fd.rows; r++) for (let c = 0; c < fd.cols; c++) {
    const o = add(fd.origin, add(mul(u, c * (su + gu)), mul(f, r * (sv + gv))));
    out.push({
      key: `${fd.id}:${r},${c}`, r, c, ring: rect(o, u, f, su, sv),
      center: add(o, add(mul(u, su / 2), mul(f, sv / 2))), removed: removed.has(`${r},${c}`),
    });
  }
  return out;
}

export function singleRing(s: SingleModule): XY[] {
  const { f, u } = axes(s.fall);
  const { su, sv } = footprint(s, s.slope);
  const o = sub(s.center, add(mul(u, su / 2), mul(f, sv / 2)));
  return rect(o, u, f, su, sv);
}

/** Anzahl Spalten/Reihen, die in eine aufgezogene Strecke passen. */
export function fitCount(span: number, size: number, gap: number) {
  return Math.max(1, Math.floor((Math.abs(span) + gap) / (size + gap)));
}

// ---------- Nummerierung, Zählung, Maßstab ----------

export interface ModuleRef {
  key: string;
  kind: Kind;
  /** Wirksamer String ('' = keiner). */
  string: string;
  /** Klick-Reihenfolge bei ausdrücklicher Zuweisung, sonst null. */
  n: number | null;
  /** Reihenfolge im Feld (für Standard-Nummerierung). */
  order: number;
  center: XY;
  fieldId: string | null;
  fall: number;
  /** Modulhöhe im Grundriss (m), für die Reihenbildung */
  sv: number;
}

/** Alle Module mit ihrem wirksamen String. */
export function allModules(d: Drawing): ModuleRef[] {
  const out: ModuleRef[] = [];
  let order = 0;
  const eff = (key: string, def: string) => {
    const a = d.assign?.[key];
    return a ? { string: a.s, n: a.s ? a.n : null } : { string: def, n: null };
  };
  for (const fd of d.fields) {
    const sv = footprint(fd, fd.slope).sv;
    for (const m of fieldModules(fd)) {
      if (m.removed) continue;
      out.push({ key: m.key, kind: fd.kind, ...eff(m.key, fd.string), order: order++, center: m.center, fieldId: fd.id, fall: fd.fall, sv });
    }
  }
  for (const sg of d.singles) out.push({ key: sg.id, kind: sg.kind, ...eff(sg.id, sg.string), order: order++, center: sg.center, fieldId: null, fall: sg.fall, sv: footprint(sg, sg.slope).sv });
  return out;
}

/** Modulbeschriftungen "S1-01" je String: zuerst nach Klick-Reihenfolge, dann übrige in Feld-Reihenfolge. */
export function numbering(d: Drawing): Map<string, string> {
  const groups = new Map<string, ModuleRef[]>();
  for (const m of allModules(d)) {
    if (!m.string) continue;
    const k = `${m.kind}|${m.string}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(m);
  }
  const out = new Map<string, string>();
  for (const [k, list] of groups) {
    const [kind, name] = k.split('|') as [Kind, string];
    const def = strDef(d, kind, name);
    const sorted = orderModules(list, def);
    const start = def.start ?? 1;
    sorted.forEach((m, i) => out.set(m.key, `${m.string}-${String(i + start).padStart(2, '0')}`));
  }
  return out;
}

/** Einstellungen eines Strings (auch für Strings, die nur über Module bestehen). */
export function strDef(d: Drawing, kind: Kind, name: string): StrDef {
  return d.strDefs?.find(x => x.kind === kind && x.name === name) ?? { name, kind };
}

/** Einstellungen eines Strings ändern (legt den Eintrag bei Bedarf an). */
export function updateStrDef(d: Drawing, kind: Kind, name: string, patch: Partial<StrDef>) {
  const list = [...(d.strDefs ?? [])];
  const i = list.findIndex(x => x.kind === kind && x.name === name);
  if (i >= 0) list[i] = { ...list[i], ...patch };
  else list.push({ name, kind, ...patch });
  d.strDefs = list;
}

/** Reihenfolge der Module eines Strings nach Nummerierungsart. */
export function orderModules(list: ModuleRef[], def: StrDef): ModuleRef[] {
  const pat = def.pattern ?? 'click';
  let res: ModuleRef[];
  if (pat === 'click' || !list.length) {
    res = [...list].sort((a, b) => (a.n ?? 1e9) - (b.n ?? 1e9) || a.order - b.order);
  } else {
    // Lage im Dach: u nach rechts, v bergab (wie im gedrehten Plan)
    const { f, u } = axes(list[0].fall);
    const pts = list.map(m => ({ m, u: dot(m.center, u), v: dot(m.center, f) })).sort((a, b) => a.v - b.v);
    const tol = Math.max(0.1, Math.min(...list.map(m => m.sv)) * 0.5);
    const rows: (typeof pts)[] = [];
    for (const p of pts) {
      const row = rows[rows.length - 1];
      if (row && Math.abs(p.v - row[0].v) < tol) row.push(p); else rows.push([p]);
    }
    const corner = def.corner ?? 'tl';
    if (corner[0] === 'b') rows.reverse();
    const leftFirst = corner[1] === 'l';
    res = [];
    rows.forEach((row, i) => {
      const ltr = pat === 'snake' && i % 2 === 1 ? !leftFirst : leftFirst;
      row.sort((a, b) => (ltr ? a.u - b.u : b.u - a.u));
      res.push(...row.map(p => p.m));
    });
  }
  if (def.reverse) res.reverse();
  return res;
}

/** Wirksamer String eines Moduls. */
export function moduleString(d: Drawing, key: string, def: string): string {
  const a = d.assign?.[key];
  return a ? a.s : def;
}

export interface StringInfo { name: string; kind: Kind; count: number }

export function strings(d: Drawing): StringInfo[] {
  const m = new Map<string, StringInfo>();
  for (const def of d.strDefs ?? []) m.set(`${def.kind}|${def.name}`, { name: def.name, kind: def.kind, count: 0 });
  for (const mod of allModules(d)) {
    if (!mod.string) continue;
    const k = `${mod.kind}|${mod.string}`;
    const e = m.get(k) ?? { name: mod.string, kind: mod.kind, count: 0 };
    e.count++; m.set(k, e);
  }
  return [...m.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, 'de', { numeric: true }));
}

export function moduleCount(d: Drawing) {
  let pv = 0, sol = 0;
  for (const m of allModules(d)) if (m.kind === 'pv') pv++; else sol++;
  return { pv, sol, total: pv + sol };
}

/** Aufkleber 2 × 2 cm darf das Modul fast ganz füllen (je 0,5 mm Rand). */
export const STICKER_MM = 20;
export const STICKER_NEED_MM = 21;
/** Mindesthöhe des Streifens für die Modulnummer neben dem Aufkleber (mm auf Papier). */
const LABEL_STRIP_MM = 3.5;

export interface StickerLayout {
  ring: XY[];
  /** Punkt für die Modulnummer. */
  label: XY;
  /** Nummer liegt im Aufkleberfeld (kein freier Streifen). */
  labelInside: boolean;
}

/**
 * Lage des Aufkleberfelds (2 × 2 cm im Maßstab 1:denom) im Modul:
 * an der oberen bzw. linken Kante, die Nummer im verbleibenden Streifen.
 */
export function stickerLayout(center: XY, fall: number, su: number, sv: number, denom: number, stripMm = LABEL_STRIP_MM): StickerLayout {
  const { f, u } = axes(fall);
  const side = (STICKER_MM / 1000) * denom;
  const m = Math.max(0, Math.min((su - side) / 2, (sv - side) / 2));
  const restV = sv - side - m, restU = su - side - m;
  const strip = (stripMm / 1000) * denom;
  let c: XY = center, label: XY = center, inside = true;
  if (restV >= strip && restV >= restU) {
    // Feld oben (bergauf), Nummer darunter
    c = add(center, mul(f, -(sv / 2 - m - side / 2)));
    label = add(center, mul(f, sv / 2 - restV / 2));
    inside = false;
  } else if (restU >= strip) {
    // Feld links, Nummer rechts
    c = add(center, mul(u, -(su / 2 - m - side / 2)));
    label = add(center, mul(u, su / 2 - restU / 2));
    inside = false;
  }
  const h = side / 2;
  const ring: XY[] = [
    add(c, add(mul(u, -h), mul(f, -h))), add(c, add(mul(u, h), mul(f, -h))),
    add(c, add(mul(u, h), mul(f, h))), add(c, add(mul(u, -h), mul(f, h))),
  ];
  ring.push(ring[0]);
  return { ring, label: inside ? c : label, labelInside: inside };
}

/** Ausdehnung nur der Module (für den Planausschnitt). */
export function modulesExtent(d: Drawing): [number, number, number, number] | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const addP = (p: XY) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); };
  for (const fd of d.fields) for (const m of fieldModules(fd)) if (!m.removed) m.ring.forEach(addP);
  for (const s of d.singles) singleRing(s).forEach(addP);
  return isFinite(x0) ? [x0, y0, x1, y1] : null;
}
export const SCALES = [20, 25, 40, 50, 75, 100, 200];

/** Kleinster Maßstab (größte Maßstabszahl), bei dem jedes Modul ein Aufkleberfeld bekommt. */
export function outputScale(d: Drawing): { denom: number; minSideM: number } | null {
  let min = Infinity;
  const check = (spec: ModuleSpec, slope: number) => { const { su, sv } = footprint(spec, slope); min = Math.min(min, su, sv); };
  for (const fd of d.fields) if (fd.rows * fd.cols > fd.removed.length) check(fd, fd.slope);
  for (const s of d.singles) check(s, s.slope);
  if (!isFinite(min)) return null;
  const fits = SCALES.filter(n => (min * 1000) / n >= STICKER_NEED_MM);
  return { denom: fits.length ? fits[fits.length - 1] : SCALES[0], minSideM: min };
}

// ---------- Polygone ----------

export function centroid(ring: XY[]): XY {
  let x = 0, y = 0, n = 0;
  for (let i = 0; i < ring.length - 1; i++) { x += ring[i][0]; y += ring[i][1]; n++; }
  return [x / n, y / n];
}

export function pointInRing(p: XY, ring: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function areaAt(d: Drawing, p: XY): RoofArea | null {
  for (let i = d.areas.length - 1; i >= 0; i--) if (pointInRing(p, d.areas[i].ring)) return d.areas[i];
  return null;
}

function distToSeg(p: XY, a: XY, b: XY) {
  const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1)));
  return len(sub(p, add(a, mul(ab, t))));
}

/** Fallrichtung aus der angeklickten Traufkante: senkrecht zur Kante, vom Dach weg. */
export function fallFromEave(ring: XY[], p: XY): number {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const dd = distToSeg(p, ring[i], ring[i + 1]);
    if (dd < bestD) { bestD = dd; best = i; }
  }
  const a = ring[best], b = ring[best + 1];
  const e = sub(b, a);
  let n: XY = [e[1], -e[0]];
  const mid = mul(add(a, b), 0.5);
  if (dot(n, sub(mid, centroid(ring))) < 0) n = mul(n, -1);
  return Math.atan2(n[1], n[0]);
}

/** Himmelsrichtung der Fallrichtung, z. B. "Süd (180°)". */
export function compass(fall: number): string {
  const az = ((90 - (fall * 180) / Math.PI) % 360 + 360) % 360;
  const names = ['Nord', 'Nordost', 'Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest'];
  return `${names[Math.round(az / 45) % 8]} (${Math.round(az)}°)`;
}

/** Lage der Sparren quer zur Fallrichtung (Koordinate entlang u, in m). */
export function rafterPositions(area: RoofArea): number[] {
  const { u } = axes(area.fall);
  const us = area.ring.map(p => dot(p, u));
  const umin = Math.min(...us), umax = Math.max(...us);
  const sp = Math.max(0.2, (area.rafter?.spacing ?? 100) / 100);
  const off = (area.rafter?.offset ?? 0) / 100;
  const out: number[] = [];
  for (let t = umin + off; t <= umax + 1e-9; t += sp) out.push(t);
  return out;
}

/** Sparrenschraffur: Linien in Fallrichtung, auf die Dachfläche zugeschnitten. */
export function hatch(area: RoofArea): XY[][] {
  const { f, u } = axes(area.fall);
  const r = area.ring;
  const us = r.map(p => dot(p, u)), fs = r.map(p => dot(p, f));
  const out: XY[][] = [];
  for (const t of rafterPositions(area)) {
    // Schnitt der Geraden {p | dot(p,u)=t} mit allen Kanten, Parameter s = dot(p,f)
    const hits: number[] = [];
    for (let i = 0; i < r.length - 1; i++) {
      const u1 = us[i] - t, u2 = us[i + 1] - t;
      if ((u1 > 0) === (u2 > 0) || u1 === u2) continue;
      const k = u1 / (u1 - u2);
      hits.push(fs[i] + k * (fs[i + 1] - fs[i]));
    }
    hits.sort((a, b) => a - b);
    for (let i = 0; i + 1 < hits.length; i += 2) {
      out.push([add(mul(u, t), mul(f, hits[i])), add(mul(u, t), mul(f, hits[i + 1]))]);
    }
  }
  return out;
}

export function moveDrawingItem(d: Drawing, type: string, id: string, delta: XY) {
  const mv = (p: XY) => add(p, delta);
  if (type === 'area') {
    const a = d.areas.find(x => x.id === id); if (!a) return;
    a.ring = a.ring.map(mv);
    for (const fd of d.fields) if (fd.areaId === id) fd.origin = mv(fd.origin);
    for (const s of d.singles) if (s.areaId === id) s.center = mv(s.center);
  } else if (type === 'line') {
    const l = d.lines.find(x => x.id === id); if (l) l.coords = l.coords.map(mv);
  } else if (type === 'opening') {
    const o = d.openings.find(x => x.id === id); if (o) o.ring = o.ring.map(mv);
  } else if (type === 'field') {
    const fd = d.fields.find(x => x.id === id); if (fd) fd.origin = mv(fd.origin);
  } else if (type === 'single') {
    const s = d.singles.find(x => x.id === id); if (s) s.center = mv(s.center);
  }
}

export function deleteDrawingItem(d: Drawing, type: string, id: string) {
  const key = ({ area: 'areas', line: 'lines', opening: 'openings', field: 'fields', single: 'singles' } as const)[type as 'area'];
  if (!key) return;
  (d as any)[key] = (d as any)[key].filter((x: { id: string }) => x.id !== id);
  if (type === 'area') {
    // Module auf der Fläche bleiben erhalten, verlieren aber die Verknüpfung
    for (const fd of d.fields) if (fd.areaId === id) fd.areaId = null;
    for (const s of d.singles) if (s.areaId === id) s.areaId = null;
  }
}

/** Änderungen an Neigung/Fallrichtung einer Fläche an ihre Module weitergeben. */
export function syncAreaModules(d: Drawing, area: RoofArea) {
  for (const fd of d.fields) if (fd.areaId === area.id) { fd.slope = area.slope; fd.fall = area.fall; }
  for (const s of d.singles) if (s.areaId === area.id) { s.slope = area.slope; s.fall = area.fall; }
}

export function lineLength(coords: XY[]) {
  let l = 0;
  for (let i = 1; i < coords.length; i++) l += len(sub(coords[i], coords[i - 1]));
  return l;
}

export function ringArea(ring: XY[]) {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return Math.abs(a) / 2;
}

// ---------- Stringfarben ----------

const PV_COLORS = ['#2F6FD0', '#6A4FC8', '#0E8C8C', '#1F4E99', '#8E4FB8', '#3A8FD9', '#4B3B9E', '#0B6B77'];
const SOL_COLORS = ['#C8372D', '#A8432A', '#D2603A'];

export interface StringColor { stroke: string; fill: string }

export function tint(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const mix = (c: number) => Math.round(c * a + 255 * (1 - a));
  return `#${[mix(r), mix(g), mix(b)].map(v => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Auswahl für eigene Stringfarben. */
export const STRING_PALETTE = ['#2F6FD0', '#6A4FC8', '#0E8C8C', '#1F4E99', '#8E4FB8', '#E07B00', '#2E8B3E', '#5B6460', '#C8372D', '#B0063A'];

/** Farbe je String in Reihenfolge des Auftretens: PV in Blau-/Violett-/Türkistönen, Solar in Rottönen. */
export function stringColors(d: Drawing): Map<string, StringColor> {
  const out = new Map<string, StringColor>();
  const count = { pv: 0, sol: 0 };
  // Automatische Farbe nach Reihenfolge; eigene Farbe ersetzt sie, ohne die anderen zu verschieben
  for (const s of strings(d)) {
    const key = `${s.kind}|${s.name}`;
    if (out.has(key)) continue;
    const pal = s.kind === 'pv' ? PV_COLORS : SOL_COLORS;
    const c = d.colors?.[key] ?? pal[count[s.kind] % pal.length];
    count[s.kind]++;
    out.set(key, { stroke: c, fill: tint(c, 0.12) });
  }
  return out;
}

export function colorOf(colors: Map<string, StringColor>, kind: Kind, name: string): StringColor {
  return colors.get(`${kind}|${name}`) ?? (kind === 'pv' ? { stroke: '#2F6FD0', fill: '#E8F0FB' } : { stroke: '#C8372D', fill: '#FCEDEB' });
}

/** Außenrechteck eines Modulfelds. */
export function fieldOutline(fd: ModuleField): XY[] {
  const { f, u } = axes(fd.fall);
  const { su, sv, gu, gv } = footprint(fd, fd.slope);
  const w = fd.cols * (su + gu) - gu, hgt = fd.rows * (sv + gv) - gv;
  const o = fd.origin;
  return [o, add(o, mul(u, w)), add(add(o, mul(u, w)), mul(f, hgt)), add(o, mul(f, hgt)), o];
}

// ---------- Drehung ----------

export function rotatePoint(p: XY, ang: number, c: XY): XY {
  const cs = Math.cos(ang), sn = Math.sin(ang), x = p[0] - c[0], y = p[1] - c[1];
  return [c[0] + x * cs - y * sn, c[1] + x * sn + y * cs];
}

/** Gedrehte Kopie der Zeichnung (für den Plan: Traufe waagrecht). */
export function rotateDrawing(d: Drawing, ang: number, c: XY): Drawing {
  if (!ang) return d;
  const r = (p: XY) => rotatePoint(p, ang, c);
  return {
    ...d,
    areas: d.areas.map(a => ({ ...a, ring: a.ring.map(r), fall: a.fall + ang })),
    lines: d.lines.map(l => ({ ...l, coords: l.coords.map(r) })),
    openings: d.openings.map(o => ({ ...o, ring: o.ring.map(r) })),
    fields: d.fields.map(f => ({ ...f, origin: r(f.origin), fall: f.fall + ang })),
    singles: d.singles.map(s => ({ ...s, center: r(s.center), fall: s.fall + ang })),
  };
}

/** Drehwinkel, damit die Hauptfläche mit Modulen bergab nach unten zeigt. */
export function planRotation(d: Drawing): number {
  let best: { fall: number; n: number } | null = null;
  const byFall = new Map<number, number>();
  for (const fd of d.fields) {
    const k = Math.round(fd.fall * 1000) / 1000;
    byFall.set(k, (byFall.get(k) ?? 0) + fd.rows * fd.cols - fd.removed.length);
  }
  for (const s of d.singles) { const k = Math.round(s.fall * 1000) / 1000; byFall.set(k, (byFall.get(k) ?? 0) + 1); }
  for (const [fall, n] of byFall) if (!best || n > best.n) best = { fall, n };
  if (!best) { const a = d.areas[0]; if (!a) return 0; best = { fall: a.fall, n: 0 }; }
  let ang = -Math.PI / 2 - best.fall;
  while (ang > Math.PI) ang -= 2 * Math.PI;
  while (ang < -Math.PI) ang += 2 * Math.PI;
  return Math.abs(ang) < 0.002 ? 0 : ang;
}

// ---------- Kamine / Öffnungen (Rechteck mit Drehung) ----------

export interface OpeningGeom { center: XY; w: number; l: number; angle: number }

/** Mittelpunkt, Breite (entlang angle), Länge und Winkel (Radiant) aus dem Ring. */
export function openingGeom(ring: XY[]): OpeningGeom {
  const [a, b, , d] = ring;
  const c = centroid(ring);
  const ab = sub(b, a), ad = sub(d, a);
  return { center: c, w: len(ab), l: len(ad), angle: Math.atan2(ab[1], ab[0]) };
}

export function openingRing(g: OpeningGeom): XY[] {
  const e: XY = [Math.cos(g.angle), Math.sin(g.angle)], n: XY = [-e[1], e[0]];
  const hw = g.w / 2, hl = g.l / 2;
  const p = (s: number, t: number) => add(g.center, add(mul(e, s * hw), mul(n, t * hl)));
  const r: XY[] = [p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)];
  r.push(r[0]);
  return r;
}

/** Winkel, mit dem ein Kamin an der Traufe des Dachflügels ausgerichtet ist. */
export function areaAngle(a: RoofArea) {
  const { u } = axes(a.fall);
  return Math.atan2(u[1], u[0]);
}

// ---------- Strings bearbeiten (Reiter „Strings“) ----------

export function nextN(d: Drawing, name: string) {
  let max = 0;
  for (const a of Object.values(d.assign ?? {})) if (a.s === name) max = Math.max(max, a.n);
  // Module mit Standard-String zählen mit, damit neue hinten angehängt werden
  const plain = allModules(d).filter(m => m.string === name && m.n === null).length;
  return Math.max(max, plain) + 1;
}

/** Modul dem String zuweisen bzw. (bei gleichem String) entfernen. */
export function toggleAssign(d: Drawing, key: string, def: string, name: string) {
  d.assign = { ...(d.assign ?? {}) };
  if (moduleString(d, key, def) === name) d.assign[key] = { s: '', n: 0 };
  else d.assign[key] = { s: name, n: nextN(d, name) };
}

/** Mehrere Module (bereits sortiert) dem String anhängen. */
export function assignMany(d: Drawing, mods: ModuleRef[], name: string) {
  d.assign = { ...(d.assign ?? {}) };
  let n = nextN(d, name);
  for (const m of mods) if (m.string !== name) d.assign[m.key] = { s: name, n: n++ };
}

/** Nummern eines Strings nach Feld-Reihenfolge neu vergeben. */
export function renumber(d: Drawing, name: string) {
  d.assign = { ...(d.assign ?? {}) };
  let n = 1;
  for (const m of allModules(d).filter(m => m.string === name).sort((a, b) => a.order - b.order)) d.assign[m.key] = { s: name, n: n++ };
}

export function clearString(d: Drawing, name: string) {
  d.assign = { ...(d.assign ?? {}) };
  for (const m of allModules(d)) if (m.string === name) d.assign[m.key] = { s: '', n: 0 };
}

export function deleteString(d: Drawing, kind: Kind, name: string) {
  clearString(d, name);
  d.strDefs = (d.strDefs ?? []).filter(x => !(x.name === name && x.kind === kind));
  if (d.colors) { const c = { ...d.colors }; delete c[`${kind}|${name}`]; d.colors = c; }
}

export function renameString(d: Drawing, kind: Kind, from: string, to: string) {
  if (!to || from === to) return;
  d.strDefs = (d.strDefs ?? []).map(x => x.name === from && x.kind === kind ? { ...x, name: to } : x);
  const a = { ...(d.assign ?? {}) };
  for (const k of Object.keys(a)) if (a[k].s === from) a[k] = { ...a[k], s: to };
  d.assign = a;
  for (const fd of d.fields) if (fd.string === from && fd.kind === kind) fd.string = to;
  for (const sg of d.singles) if (sg.string === from && sg.kind === kind) sg.string = to;
  if (d.colors?.[`${kind}|${from}`]) { const c = { ...d.colors }; c[`${kind}|${to}`] = c[`${kind}|${from}`]; delete c[`${kind}|${from}`]; d.colors = c; }
}

export function addString(d: Drawing, kind: Kind): string {
  const prefix = kind === 'pv' ? 'S' : 'T';
  const used = new Set(strings(d).map(s => s.name));
  let i = 1;
  while (used.has(`${prefix}${i}`)) i++;
  const name = `${prefix}${i}`;
  d.strDefs = [...(d.strDefs ?? []), { name, kind }];
  return name;
}

// ---------- Optimierer ----------

/** Hat das Modul einen Optimierer? (nur PV-Module, nur mit gewähltem Gerät) */
export function hasOptimizer(d: Drawing, key: string, kind: Kind): boolean {
  return kind === 'pv' && !!d.optimizer && !(d.optOff ?? []).includes(key);
}

export function optimizedModules(d: Drawing): ModuleRef[] {
  return allModules(d).filter(m => hasOptimizer(d, m.key, m.kind));
}

/** Optimierer für die Module setzen (on) oder entfernen. */
export function setOptimizer(d: Drawing, keys: string[], on: boolean) {
  const off = new Set(d.optOff ?? []);
  for (const k of keys) { if (on) off.delete(k); else off.add(k); }
  d.optOff = [...off];
}

/** Dachflügel (bzw. „ohne Flügel“) mit optimierten Modulen, für die Anzahl der TAP. */
export function optimizerAreas(d: Drawing): number {
  const ids = new Set<string>();
  for (const m of optimizedModules(d)) {
    const area = m.fieldId ? d.fields.find(f => f.id === m.fieldId)?.areaId : d.singles.find(s => s.id === m.key)?.areaId;
    ids.add(area ?? '_');
  }
  return ids.size;
}
