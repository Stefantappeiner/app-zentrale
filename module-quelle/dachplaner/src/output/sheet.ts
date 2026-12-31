/**
 * Baut das Planblatt als SVG in Millimetern. Dieselbe SVG dient als Vorschau und wird zu PDF umgewandelt.
 */
import { photoZones, markerPositions, qrSvg, markerText, photoIdOf } from '../photo/marks';
import { Project, Settings } from '../types';
import { kwp, checkStrings, MPPT_LABEL } from '../checks';
import type { Mount } from '../db';
import type { MaterialResult } from '../material';
import {
  Drawing, XY, fieldModules, singleRing, hatch, numbering, outputScale, footprint, stickerLayout,
  moduleCount, modulesExtent, SCALES, stringColors, colorOf, fieldOutline, strings, axes, add, mul, dot,
  rotateDrawing, rotatePoint, planRotation, compass, tint, material, MATERIALS, moduleString, allModules, hasOptimizer, optimizedModules,
} from '../drawing/model';

// ---------- Formate ----------

/** Blattformate [kurze, lange Seite] in mm. */
export const FORMATS: Record<string, [number, number]> = {
  A0: [841, 1189], A1: [594, 841], A2: [420, 594], A3: [297, 420], A4: [210, 297],
  B0: [1000, 1414], B1: [707, 1000], B2: [500, 707], B3: [353, 500], B4: [250, 353],
  C0: [917, 1297], C1: [648, 917], C2: [458, 648], C3: [324, 458], C4: [229, 324],
};
export const SERIES: Record<string, string[]> = {
  A: ['A4', 'A3', 'A2', 'A1', 'A0'],
  B: ['B4', 'B3', 'B2', 'B1', 'B0'],
  C: ['C4', 'C3', 'C2', 'C1', 'C0'],
};

export interface OutputOptions {
  format: string;
  orientation: 'auto' | 'quer' | 'hoch';
  /** null = automatisch (größte Maßstabszahl, bei der die Aufkleber passen). */
  denom: number | null;
  background: 'zart' | 'weiss';
  /** Ausschnitt: nur Bereich der Module oder ganzes Dach. */
  crop: 'module' | 'roof';
  /** Verschiebung des Ausschnitts in Metern (im gedrehten Plan). */
  offset: [number, number];
  /** Plan so drehen, dass die Traufe waagrecht liegt. */
  rotate: boolean;
  /** Verschiebung der Dachflügel-Beschriftungen in mm auf dem Blatt, je Dachflügel-ID. */
  labelOffsets?: Record<string, [number, number]>;
  /** Übersicht 1:500: anzeigen und Lage (mm, oben links) oder null = oben rechts. */
  overview: { show: boolean; pos: [number, number] | null };
  /** Kasten „Anlagendaten“: anzeigen und Lage (mm, oben links) oder null = oben links. */
  anlage: { show: boolean; pos: [number, number] | null };
  /** Sparren im Plan zeichnen. */
  showRafters: boolean;
  /** Datenblätter der verwendeten Produkte an das PDF anhängen. */
  datenblaetter?: boolean;
  /** Welcher Plan in der Vorschau gezeigt wird. */
  view?: PlanKind;
  /** Stringplan: eigener Planinhalt, eigene Plan-Nr., Kasten mit Stringtabelle und Prinzipschaltbild. */
  str?: { planinhalt: string; plannr: string; box: { show: boolean; pos: [number, number] | null } };
  /** Zuletzt gewählte Export-Auswahl. */
  export?: ExportChoice;
  /** Schriftgrößen in mm: Legende/Tabelle, Modulnummern, Beschriftungen im Plan. */
  text: { legend: number; modules: number; labels: number };
  showNumbers: boolean;
  showStickers: boolean;
  showLegend: boolean;
  showParcelNumbers: boolean;
  /** Passmarken für das Einlesen der Tigo-Codes per Foto. */
  photoMarks?: boolean;
  /** Tigo-Nummern unter den Modulnummern anzeigen (Belegungsplan). */
  showTigo?: boolean;
  /** Seriennummern der Module anzeigen (Belegungsplan). */
  showSerial?: boolean;
  planinhalt: string;
  plannr: string;
  index: string;
  datum: string;
}

export type PlanKind = 'belegung' | 'string';
export interface ExportChoice { serPdf?: boolean; serXlsx?: boolean; title: boolean; toc: boolean; belegung: boolean; string: boolean; matPdf: boolean; xlsx: boolean; xml: boolean; sheets: boolean }
export const defaultStr = () => ({ planinhalt: 'Stringplan', plannr: 'PV-02', box: { show: true, pos: null as [number, number] | null } });
export const defaultExport = (): ExportChoice => ({ title: false, toc: false, belegung: true, string: false, matPdf: false, xlsx: false, xml: false, sheets: true });

export function defaultOutput(): OutputOptions {
  return {
    format: '', orientation: 'auto', denom: null, background: 'zart', crop: 'module', offset: [0, 0],
    rotate: true, overview: { show: true, pos: null }, anlage: { show: true, pos: null }, showRafters: true, text: { legend: 2.5, modules: 2.5, labels: 3.2 },
    showNumbers: true, showStickers: true, showLegend: true, showParcelNumbers: true,
    planinhalt: 'Modulbelegungsplan Dach', plannr: 'PV-01', index: 'A', datum: '',
  };
}

export interface BgParcel { rings: XY[][]; label: string; /** Bauparzelle */ bp?: boolean }

const FRAME = 10;          // Rand oben, rechts, unten
/** Rand oben/rechts/unten: mit Passmarken für das Foto-Einlesen breiter. */
const fr = (o?: OutputOptions) => (o?.photoMarks ? 17 : 10);
const FRAME_L = 20;        // Heftrand links
const PAD = 6;             // Abstand Zeichnung zum Bereichsrand
const PK_W = 180;          // Plankopfbreite
const GAP = 6;
const OV_SCALE = 500;      // Übersicht 1:500
/** Zarte Umgebungsfarben: Grundparzelle, Bauparzelle, ohne Parzelle, eigene Grenze. */
const BG = { gp: '#EAF1E1', gpLine: '#C9CEC6', bp: '#E2E0DB', bpLine: '#B9B6AE', none: '#F7F5EE', own: '#8FA87C' };

// ---------- Vorbereitung (Drehung) ----------

export interface Prepared { d: Drawing; ang: number; pivot: XY }

export const TEXT_LIMITS = { min: 1.5, max: 8 };
function ts(opts: OutputOptions) { const t: Partial<OutputOptions['text']> = opts.text ?? {}; return { legend: t.legend ?? 2.5, modules: t.modules ?? 2.5, labels: t.labels ?? 3.2 }; }

export function prepare(project: Project, opts: OutputOptions): Prepared {
  const ext = drawingExtent(project.drawing) ?? [0, 0, 0, 0];
  const pivot: XY = [(ext[0] + ext[2]) / 2, (ext[1] + ext[3]) / 2];
  const ang = opts.rotate ? planRotation(project.drawing) : 0;
  return { d: rotateDrawing(project.drawing, ang, pivot), ang, pivot };
}

// ---------- Ausdehnung und Einpassen ----------

export function drawingExtent(d: Drawing): [number, number, number, number] | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const addP = (p: XY) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); };
  d.areas.forEach(a => a.ring.forEach(addP));
  d.lines.forEach(l => l.coords.forEach(addP));
  d.openings.forEach(o => o.ring.forEach(addP));
  d.fields.forEach(f => fieldModules(f).forEach(m => m.ring.forEach(addP)));
  d.singles.forEach(s => singleRing(s).forEach(addP));
  return isFinite(x0) ? [x0, y0, x1, y1] : null;
}

/** Ausschnitt, der aufs Blatt soll (Module mit Rand für die String-Etiketten, oder ganze Zeichnung). */
export function cropExtent(d: Drawing, opts: OutputOptions, denom = 50): [number, number, number, number] | null {
  if (opts.crop === 'module') {
    const m = modulesExtent(d);
    // Platz für String-Etiketten: seitlich ca. 30 mm, oben/unten ca. 10 mm auf dem Papier
    const r = Math.max(0.6, (30 / 1000) * denom), rv = Math.max(0.6, (10 / 1000) * denom);
    if (m) return [m[0] - r, m[1] - rv, m[2] + r, m[3] + rv];
  }
  return drawingExtent(d);
}

export function autoDenom(d: Drawing) { return outputScale(d)?.denom ?? 100; }
export { SCALES };

function legendItems2(d: Drawing, opts: OutputOptions) {
  const used = new Set(d.areas.map(a => a.material ?? 'none'));
  const mats = MATERIALS.filter(m => m.id !== 'none' && used.has(m.id));
  return mats.length + (opts.background === 'zart' ? 3 : 0);
}

function legendRowHeight(d: Drawing, opts?: OutputOptions) {
  const col1 = 6, col2 = opts ? legendItems2(d, opts) : 0;
  const f = opts ? ts(opts).legend / 2.5 : 1;
  return Math.max(44, (8 + Math.max(col1, col2) * 6.5) * f, (16 + strings(d).length * 5.5 + 10) * f);
}

/** Höhe des Bands unten (Legende, Tabelle, Plankopf) und ob die Legende über dem Plankopf liegt. */
function band(W: number, pkH: number, opts: OutputOptions, d: Drawing) {
  const FRAME = fr(opts);
  const innerW = W - FRAME_L - FRAME;
  const leftW = innerW - PK_W - GAP;
  const lh = legendRowHeight(d, opts);
  if (!opts.showLegend) return { h: pkH + GAP, stacked: false, lh };
  // benötigte Breite: Legende, ggf. zweite Spalte und Tabelle (skaliert) + Maßstabsleiste/Nordpfeil
  const sf = ts(opts).legend / 2.5;
  const need = (62 + (legendItems2(d, opts) ? 62 : 0) + (strings(d).length ? 132 : 0)) * sf + 90;
  if (leftW >= need) return { h: Math.max(pkH, lh) + GAP, stacked: false, lh };
  return { h: pkH + lh + 2 * GAP, stacked: true, lh };
}

interface Fit { fits: boolean; landscape: boolean }

export function fitFormat(d: Drawing, fmt: string, denom: number, opts: OutputOptions, pkH: number): Fit {
  const ext = cropExtent(d, opts, denom);
  const [s, l] = FORMATS[fmt];
  if (!ext) return { fits: true, landscape: true };
  const k = 1000 / denom;
  const FRAME = fr(opts);
  const w = (ext[2] - ext[0]) * k + 2 * PAD, hgt = (ext[3] - ext[1]) * k + 2 * PAD;
  const check = (W: number, H: number) => w <= W - FRAME_L - FRAME && hgt <= H - 2 * FRAME - band(W, pkH, opts, d).h;
  const q = check(l, s), hc = check(s, l);
  if (opts.orientation === 'quer') return { fits: q, landscape: true };
  if (opts.orientation === 'hoch') return { fits: hc, landscape: false };
  return { fits: q || hc, landscape: q || !hc };
}

export function smallestFitting(d: Drawing, series: string, denom: number, opts: OutputOptions, pkH: number): string | null {
  for (const f of SERIES[series]) if (fitFormat(d, f, denom, opts, pkH).fits) return f;
  return null;
}

// ---------- SVG-Hilfen ----------

const n = (v: number) => (Math.round(v * 100) / 100).toString();
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const FONT = 'font-family="helvetica, Arial, sans-serif"';
const INK = '#1C2321', MUTED = '#5B6460';

function text(x: number, y: number, size: number, t: string, extra = '') {
  return `<text x="${n(x)}" y="${n(y)}" font-size="${n(size)}" ${FONT} ${extra}>${esc(t)}</text>`;
}

/** Text auf eine Breite kürzen (grobe Schätzung der Helvetica-Breite). */
function fit(t: string, size: number, width: number, bold = false) {
  const per = size * (bold ? 0.58 : 0.53);
  const max = Math.floor(width / per);
  return t.length > max ? t.slice(0, Math.max(1, max - 1)) + '…' : t;
}

// ---------- Plankopf ----------

export interface PlankopfData {
  project: Project;
  settings: Settings;
  opts: OutputOptions;
  denom: number;
  format: string;
  logo?: string;
}

/** Gibt [svg, höhe] zurück; gezeichnet ab (x, y) oben links. */
export function plankopf(p: PlankopfData, x: number, y: number, dryRun = false): [string, number] {
  const s = p.settings, f = s.plankopf, pr = p.project, o = p.opts;
  const out: string[] = [];
  let yy = y;
  const W = PK_W;
  const hline = () => out.push(`<line x1="${n(x)}" y1="${n(yy)}" x2="${n(x + W)}" y2="${n(yy)}" stroke="${INK}" stroke-width="0.25"/>`);
  const label = (lx: number, ly: number, t: string) => out.push(text(lx, ly, 2.2, t, `fill="${MUTED}"`));

  if (p.logo) out.push(`<image x="${n(x + 4)}" y="${n(yy + 3)}" width="50" height="17" preserveAspectRatio="xMinYMid meet" href="${p.logo}"/>`);
  const fx = x + (p.logo ? 58 : 4);
  const fw = W - (fx - x) - 4;
  if (s.firma) out.push(text(fx, yy + 8, 4.2, fit(s.firma, 4.2, fw, true), 'font-weight="bold"'));
  const contact = [s.adresse, [s.telefon, s.email].filter(Boolean).join(' · '), s.mwst ? `MwSt.-Nr. ${s.mwst}` : ''].filter(Boolean);
  contact.forEach((c, i) => out.push(text(fx, yy + 13 + i * 3.6, 2.6, fit(c, 2.6, fw))));
  yy += 24;

  const row = (h: number, fn: () => void) => { hline(); fn(); yy += h; };
  if (f.projekt) row(14, () => { label(x + 4, yy + 4.5, 'Projekt'); out.push(text(x + 4, yy + 10.5, 4, fit(pr.name, 4, W - 8, true), 'font-weight="bold"')); });
  const ort = [pr.gemeinde, pr.kg && `KG ${pr.kg}`, pr.parcels.length ? pr.parcels.map(q => q.label).join(', ') : pr.parzelle].filter(Boolean).join(' · ');
  if (f.bauherr || f.ort) row(13, () => {
    let cx = x + 4;
    if (f.bauherr) { label(cx, yy + 4.5, 'Bauherr'); out.push(text(cx, yy + 9.8, 3.1, fit(pr.bauherr || '–', 3.1, f.ort ? 80 : W - 8))); cx = x + 88; }
    if (f.ort) { label(cx, yy + 4.5, 'Gemeinde · KG · Parzelle'); out.push(text(cx, yy + 9.8, 3.1, fit(ort || '–', 3.1, x + W - cx - 4))); }
  });
  if (f.planinhalt) row(15, () => { label(x + 4, yy + 4.5, 'Planinhalt'); out.push(text(x + 4, yy + 11.5, 4.6, fit(o.planinhalt, 4.6, W - 8, true), 'font-weight="bold"')); });
  const facts: [string, string][] = [];
  if (f.massstab) facts.push(['Maßstab', `1:${p.denom}`], ['Format', p.format]);
  if (f.datum) facts.push(['Datum', o.datum || today()], ['Plan-Nr.', o.plannr], ['Index', o.index]);
  if (facts.length) row(12, () => {
    const cw = W / facts.length;
    facts.forEach(([l, v], i) => {
      const cx = x + i * cw + 4;
      if (i) out.push(`<line x1="${n(x + i * cw)}" y1="${n(yy)}" x2="${n(x + i * cw)}" y2="${n(yy + 12)}" stroke="${INK}" stroke-width="0.15"/>`);
      label(cx, yy + 4.5, l); out.push(text(cx, yy + 9.5, 3.1, fit(v, 3.1, cw - 6)));
    });
  });
  if (f.gezeichnet || f.module) row(12, () => {
    let cx = x + 4;
    if (f.gezeichnet) { label(cx, yy + 4.5, 'gezeichnet'); out.push(text(cx, yy + 9.5, 3.1, s.kuerzel || '–')); cx = x + 88; }
    if (f.module) {
      const m = moduleCount(pr.drawing);
      label(cx, yy + 4.5, 'Module gesamt');
      const kw = kwp(pr.drawing, m.pv);
      out.push(text(cx, yy + 9.5, 3.1, [m.pv ? `${m.pv} PV${kw ? ` · ${fmtKwp(kw)}` : ''}` : '', m.sol ? `${m.sol} Solar` : ''].filter(Boolean).join(' · ') || '–'));
    }
  });
  const h = yy - y;
  if (dryRun) return ['', h];
  return [`<g><rect x="${n(x)}" y="${n(y)}" width="${W}" height="${n(h)}" fill="#FFFFFF" stroke="${INK}" stroke-width="0.5"/>${out.join('')}</g>`, h];
}

export function today() {
  return new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function plankopfHeight(project: Project, settings: Settings, opts: OutputOptions) {
  return plankopf({ project, settings, opts, denom: 0, format: '' }, 0, 0, true)[1];
}

// ---------- Faltlinien nach DIN 824 (auf A4 falten) ----------

function folds(W: number, H: number) {
  const xs: number[] = [], ys: number[] = [];
  if (W > 297 || H > 297) {
    for (let x = W - 210; x >= 190; x -= 190) xs.push(x);
    for (let y = H - 297; y > 10; y -= 297) ys.push(y);
  }
  return { xs, ys };
}

// ---------- Übersicht ----------

export interface OverviewData {
  /** Orthofoto als data-URL, passend zu ext. */
  image?: string;
  /** Weltausschnitt der Übersicht (ungedreht). */
  ext: [number, number, number, number];
}

export function overviewSize(W: number) { return W - FRAME_L - FRAME >= 380 ? { w: 130, h: 100 } : { w: 90, h: 72 }; }

/** Weltausschnitt der Übersicht (1:500) um die Zeichnung. */
export function overviewExtent(project: Project, sheetWidth: number): [number, number, number, number] | null {
  const ext = drawingExtent(project.drawing);
  if (!ext) return null;
  const sz = overviewSize(sheetWidth);
  const cx = (ext[0] + ext[2]) / 2, cy = (ext[1] + ext[3]) / 2;
  const hw = sz.w / 2 / (1000 / OV_SCALE), hh = (sz.h - 8) / 2 / (1000 / OV_SCALE);
  return [cx - hw, cy - hh, cx + hw, cy + hh];
}

// ---------- Blatt ----------

export interface SheetResult {
  svg: string;
  /** Aufkleberfelder (Mitte und Kantenlänge in mm auf dem Blatt). */
  stickers: { key: string; x: number; y: number; s: number }[];
  /** Plan-ID der Passmarken (nur wenn eingeschaltet). */
  photoId?: string;
  width: number;
  height: number;
  denom: number;
  format: string;
  fits: boolean;
}

export interface SheetInput {
  project: Project;
  settings: Settings;
  opts: OutputOptions;
  prep: Prepared;
  format: string;
  denom: number;
  bg: BgParcel[];
  overview?: OverviewData;
  logo?: string;
  /** Vorschau: Bedienelemente (z. B. × an der Übersicht) einzeichnen. */
  preview?: boolean;
  /** Modulbelegungsplan (Standard) oder Stringplan. */
  kind?: PlanKind;
  /** Temperaturen für die Stringwerte (Stringplan). */
  mount?: Mount;
}

/** Blattgröße (mm) für Format und Ausrichtung. */
export function sheetSize(d: Drawing, format: string, denom: number, opts: OutputOptions, pkH: number) {
  const fitRes = fitFormat(d, format, denom, opts, pkH);
  const [s, l] = FORMATS[format];
  return { W: fitRes.landscape ? l : s, H: fitRes.landscape ? s : l, fits: fitRes.fits, landscape: fitRes.landscape };
}

export function buildSheet(inp: SheetInput): SheetResult {
  const { project, settings, opts, prep, format, denom, bg } = inp;
  const isStr = (inp.kind ?? 'belegung') === 'string';
  const d = prep.d;
  const FRAME = fr(opts);
  const stickers: { key: string; x: number; y: number; s: number }[] = [];
  const pkH = plankopfHeight(project, settings, opts);
  const { W, H, fits, landscape } = sheetSize(d, format, denom, opts, pkH);
  const bd = band(W, pkH, opts, d);
  const innerW = W - FRAME_L - FRAME, innerH = H - 2 * FRAME;
  const rX = FRAME_L, rY = FRAME, rW = innerW, rH = innerH - bd.h;

  const k = 1000 / denom; // mm Papier pro m
  const T_LAB = ts(opts).labels, T_MOD = ts(opts).modules;
  const ext = cropExtent(d, opts, denom) ?? [0, 0, 1, 1];
  const cx = (ext[0] + ext[2]) / 2 + (opts.offset?.[0] ?? 0), cy = (ext[1] + ext[3]) / 2 + (opts.offset?.[1] ?? 0);
  const mx = rX + rW / 2, my = rY + rH / 2;
  const T = (p: XY): [number, number] => [mx + (p[0] - cx) * k, my - (p[1] - cy) * k];
  const rot = (p: XY) => rotatePoint(p, prep.ang, prep.pivot);
  const pts = (ring: XY[]) => ring.map(p => T(p).map(n).join(',')).join(' ');
  const poly = (ring: XY[], attrs: string) => `<polygon points="${pts(ring)}" ${attrs}/>`;
  const pline = (c: XY[], attrs: string) => `<polyline points="${pts(c)}" fill="none" ${attrs}/>`;

  const o: string[] = [];
  o.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`);
  o.push(`<defs><clipPath id="plan-clip"><rect x="${rX}" y="${rY}" width="${rW}" height="${n(rH)}"/></clipPath></defs>`);
  o.push(`<g clip-path="url(#plan-clip)"><g id="plan-g">`);

  // Hintergrund
  if (opts.background === 'zart') {
    // Fläche ohne Parzelle (Straßen, Wege), darüber Parzellen nach Typ
    o.push(`<rect x="${rX}" y="${rY}" width="${rW}" height="${n(rH)}" fill="${BG.none}"/>`);
    for (const p of bg) for (const r of p.rings) o.push(poly(r.map(rot), p.bp ? `fill="${BG.bp}" stroke="${BG.bpLine}" stroke-width="0.2"` : `fill="${BG.gp}" stroke="${BG.gpLine}" stroke-width="0.2"`));
    for (const p of project.parcels) for (const r of geoRings(p.geometry)) o.push(poly(r.map(rot), `fill="none" stroke="${BG.own}" stroke-width="0.5"`));
    if (opts.showParcelNumbers) {
      const own = new Set(project.parcels.map(p => p.label));
      for (const p of bg) {
        if (!p.rings[0]) continue;
        const [x, y] = T(rot(ringCenter(p.rings[0])));
        o.push(own.has(p.label)
          ? text(x, y, T_LAB * 0.94, p.label, 'fill="#5B7A4A" text-anchor="middle" font-weight="bold"')
          : text(x, y, T_LAB * 0.78, p.label, 'fill="#8A918C" text-anchor="middle"'));
      }
    }
  }

  // Dachflächen mit Sparren
  for (const a of d.areas) {
    const mat = material(a.material);
    o.push(poly(a.ring, `fill="${mat.fill}" stroke="none"`));
    if (opts.showRafters !== false) for (const seg of hatch(a)) o.push(pline(seg, `stroke="${mat.line}" stroke-width="0.15"`));
  }
  for (const a of d.areas) o.push(poly(a.ring, `fill="none" stroke="${INK}" stroke-width="0.6" stroke-linejoin="round"${(a.type ?? 'haus') !== 'haus' ? ' stroke-dasharray="4,2"' : ''}`));
  for (const li of d.lines) o.push(pline(li.coords, `stroke="${INK}" stroke-width="0.45" stroke-linejoin="round"`));

  // Module mit Stringfarben, Eckmarken und Nummern
  const labels = numbering(d);
  const colors = stringColors(d);
  const marks = (ring: XY[]) => {
    const P = ring.slice(0, 4).map(T);
    const L = 3;
    for (let i = 0; i < 4; i++) {
      const a = P[i], b = P[(i + 1) % 4], c = P[(i + 3) % 4];
      const lb = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, lc = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
      o.push(`<path d="M${n(a[0] + (b[0] - a[0]) / lb * L)} ${n(a[1] + (b[1] - a[1]) / lb * L)} L${n(a[0])} ${n(a[1])} L${n(a[0] + (c[0] - a[0]) / lc * L)} ${n(a[1] + (c[1] - a[1]) / lc * L)}" fill="none" stroke="#3A4350" stroke-width="0.3"/>`);
    }
  };
  const module = (key: string, ring: XY[], center: XY, fall: number, size: { su: number; sv: number }, col: { stroke: string; fill: string }, label?: string, opt = false) => {
    o.push(poly(ring, `fill="${col.fill}" stroke="${col.stroke}" stroke-width="0.25"`));
    if (opt) {
      // Optimierer: kleines schwarzes Feld in der Ecke unten rechts (Aufkleber liegt oben bzw. links)
      const c = T(ring[2]), p1 = T(ring[1]), p3 = T(ring[3]);
      const ua = [p3[0] - c[0], p3[1] - c[1]], ub = [p1[0] - c[0], p1[1] - c[1]];
      const la = Math.hypot(ua[0], ua[1]) || 1, lb = Math.hypot(ub[0], ub[1]) || 1;
      const q = (a: number, b: number) => `${n(c[0] + ua[0] / la * a + ub[0] / lb * b)},${n(c[1] + ua[1] / la * a + ub[1] / lb * b)}`;
      o.push(`<polygon points="${q(0.8, 0.8)} ${q(4.3, 0.8)} ${q(4.3, 2.8)} ${q(0.8, 2.8)}" fill="${INK}"/>`);
    }
    if (isStr) return;
    const st = stickerLayout(center, fall, size.su, size.sv, denom, Math.max(3.5, T_MOD + 1));
    if (opts.showStickers) marks(st.ring);
    { const q = st.ring.map(T), xs = q.map(p => p[0]), ys = q.map(p => p[1]);
      stickers.push({ key, x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, s: Math.max(...xs) - Math.min(...xs) }); }
    const code = opts.showTigo ? d.tigo?.[key] : undefined;
    // Modulnummer, Optimierer, Seriennummer untereinander, gemeinsam mittig im Streifen
    const lines = [opts.showNumbers && label ? { t: label, s: T_MOD, a: `fill="${col.stroke}" text-anchor="middle" font-weight="bold"` } : null,
      ...[code, opts.showSerial ? d.serials?.[key] : undefined].map(t => t ? { t, s: T_MOD * 0.72, a: `fill="${INK}" text-anchor="middle"` } : null)].filter(x => !!x);
    if (lines.length) {
      const [x, y] = T(st.label), g = T_MOD * 0.33;
      let yy = y - (lines.reduce((a, l) => a + l.s * 0.72, 0) + g * (lines.length - 1)) / 2;
      for (const l of lines) { yy += l.s * 0.72; o.push(text(x, yy, l.s, l.t, l.a)); yy += g; }
    }
  };
  const NO_STR = { stroke: '#8A918C', fill: '#F1F1EF' };
  const colFor = (kind: 'pv' | 'sol', key: string, def: string) => { const sn = moduleString(d, key, def); return sn ? colorOf(colors, kind, sn) : NO_STR; };
  const uniform = (fd: typeof d.fields[number]) => {
    const set = new Set(fieldModules(fd).filter(m => !m.removed).map(m => moduleString(d, m.key, fd.string)));
    return set.size === 1 ? [...set][0] : null;
  };
  for (const fd of d.fields) {
    for (const m of fieldModules(fd)) if (!m.removed) module(m.key, m.ring, m.center, fd.fall, footprint(fd, fd.slope), colFor(fd.kind, m.key, fd.string), labels.get(m.key), hasOptimizer(d, m.key, fd.kind));
    const only = uniform(fd);
    o.push(poly(fieldOutline(fd), `fill="none" stroke="${only ? colorOf(colors, fd.kind, only).stroke : '#8A918C'}" stroke-width="${only ? 0.7 : 0.4}" stroke-linejoin="round"`));
  }
  for (const sm of d.singles) module(sm.id, singleRing(sm), sm.center, sm.fall, footprint(sm, sm.slope), colFor(sm.kind, sm.id, sm.string), labels.get(sm.id), hasOptimizer(d, sm.id, sm.kind));
  for (const op of d.openings) o.push(poly(op.ring, `fill="#FFFFFF" stroke="${INK}" stroke-width="0.4"`));

  // Stringplan: Verlauf der Nummerierung, Nummer im Kreis, + am Anfang, – am Ende
  if (isStr) {
    const groups = new Map<string, { c: XY; l: string; kind: 'pv' | 'sol'; s: string }[]>();
    for (const m of allModules(d)) {
      if (!m.string) continue;
      const kk = `${m.kind}|${m.string}`;
      (groups.get(kk) ?? groups.set(kk, []).get(kk)!).push({ c: m.center, l: labels.get(m.key) ?? '', kind: m.kind, s: m.string });
    }
    const r = Math.max(1.7, T_MOD * 0.85);
    for (const list of groups.values()) {
      list.sort((a, b) => a.l.localeCompare(b.l, 'de', { numeric: true }));
      const col = colorOf(colors, list[0].kind, list[0].s).stroke;
      const pts = list.map(x => T(x.c));
      if (pts.length > 1) o.push(`<polyline points="${pts.map(q => `${n(q[0])},${n(q[1])}`).join(' ')}" fill="none" stroke="${col}" stroke-width="0.5" stroke-linejoin="round"/>`);
      pts.forEach((q, i) => {
        o.push(`<circle cx="${n(q[0])}" cy="${n(q[1])}" r="${n(r)}" fill="#FFFFFF" stroke="${col}" stroke-width="0.35"/>`);
        o.push(text(q[0], q[1] + r * 0.36, r * 1.0, list[i].l.split('-').pop() ?? '', `fill="${col}" text-anchor="middle" font-weight="bold"`));
      });
      const pm = (q: number[], sign: string, colr: string) => o.push(text(q[0] - r * 1.9, q[1] - r * 0.9, r * 2.2, sign, `fill="${colr}" text-anchor="middle" font-weight="bold"`));
      pm(pts[0], '+', '#D90745');
      pm(pts[pts.length - 1], '–', INK);
    }
  }

  // String-Etiketten: Feld mit einem String → Etikett am Stringanfang mit Führungslinie;
  // Feld mit mehreren Strings → Klammer am Feldrand über die Ausdehnung des Strings.
  {
    const counts = new Map(strings(d).map(x => [`${x.kind}|${x.name}`, x.count]));
    const th = T_LAB * 0.8;
    const info = (kind: 'pv' | 'sol', name: string) => {
      const def = d.strDefs?.find(x => x.kind === kind && x.name === name);
      const inv = def?.inv ? d.inverters?.find(i => i.id === def.inv) : undefined;
      const nMod = counts.get(`${kind}|${name}`) ?? 0;
      return [`${nMod} ${kind === 'sol' ? 'Koll.' : 'Mod.'}`, inv ? `${inv.name}-${MPPT_LABEL(def?.mppt ?? 0)}` : ''].filter(Boolean).join(' · ');
    };
    /** Etikett (Pille) an Blattpunkt x,y; anchor: Lage der Pille relativ zum Punkt. */
    const tag = (id: string, x: number, y: number, anchor: 'l' | 'r' | 't' | 'b', name: string, sub: string, col: string, extra = '') => {
      const wName = name.length * th * 0.66 + th * 0.9, wSub = sub ? sub.length * th * 0.47 + th * 0.6 : 0;
      const w = wName + wSub, hh = th * 1.9;
      let x0 = x - w / 2, y0 = y - hh / 2;
      if (anchor === 'l') x0 = x - w; else if (anchor === 'r') x0 = x;
      if (anchor === 't') y0 = y - hh; else if (anchor === 'b') y0 = y;
      // Etiketten weichen sich aus (nach außen bzw. nach unten versetzen)
      const hit = () => placed.some(r => x0 < r[2] && x0 + w > r[0] && y0 < r[3] && y0 + hh > r[1]);
      for (let i = 0; i < 8 && hit(); i++) { if (anchor === 't') y0 -= hh + 0.8; else y0 += hh + 0.8; }
      placed.push([x0, y0, x0 + w, y0 + hh]);
      const off = opts.labelOffsets?.[id] ?? [0, 0];
      o.push(extra);
      // verschoben: dünne Verbindung vom Ankerpunkt zum Etikett
      if (Math.hypot(off[0], off[1]) > 3) o.push(`<path d="M${n(x)} ${n(y)} L${n(x + off[0])} ${n(y + off[1])}" stroke="${col}" stroke-width="0.3" stroke-dasharray="1.2 0.8" fill="none"/>`);
      o.push(`<g data-label="${id}" transform="translate(${n(off[0])} ${n(off[1])})"${inp.preview ? ' style="cursor:move"' : ''}>`);
      o.push(`<rect x="${n(x0)}" y="${n(y0)}" width="${n(w)}" height="${n(hh)}" rx="${n(hh / 2)}" fill="${col}"/>`);
      o.push(text(x0 + th * 0.45, y0 + hh / 2 + th * 0.36, th, name, 'fill="#FFFFFF" font-weight="bold"'));
      if (sub) o.push(text(x0 + wName, y0 + hh / 2 + th * 0.3, th * 0.78, sub, 'fill="#FFFFFF"'));
      o.push('</g>');
    };
    // Alle Module als Rechtecke auf dem Blatt; aneinandergrenzende Felder und Einzelmodule bilden einen Block.
    type BM = { key: string; s: string; kind: 'pv' | 'sol'; x0: number; y0: number; x1: number; y1: number; cx: number; cy: number };
    const bms: BM[] = [];
    const push = (key: string, s: string, kind: 'pv' | 'sol', ring: XY[]) => {
      const q = ring.map(T), xs = q.map(p => p[0]), ys = q.map(p => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      bms.push({ key, s, kind, x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 });
    };
    for (const fd of d.fields) for (const m of fieldModules(fd)) if (!m.removed) { const st = moduleString(d, m.key, fd.string); if (st) push(m.key, st, fd.kind, m.ring); }
    for (const sm of d.singles) { const st = moduleString(d, sm.id, sm.string); if (st) push(sm.id, st, sm.kind, singleRing(sm)); }
    // Blöcke (Union-Find): Abstand kleiner als halbe kurze Modulseite
    const par = bms.map((_, i) => i);
    const find = (i: number): number => par[i] === i ? i : (par[i] = find(par[i]));
    for (let i = 0; i < bms.length; i++) for (let j = i + 1; j < bms.length; j++) {
      const A = bms[i], B = bms[j];
      const tol = 0.5 * Math.min(A.x1 - A.x0, A.y1 - A.y0, B.x1 - B.x0, B.y1 - B.y0);
      const gx = Math.max(0, Math.max(A.x0, B.x0) - Math.min(A.x1, B.x1)), gy = Math.max(0, Math.max(A.y0, B.y0) - Math.min(A.y1, B.y1));
      if (gx <= tol && gy <= tol) par[find(i)] = find(j);
    }
    const blocks = new Map<number, BM[]>();
    bms.forEach((m, i) => { const r = find(i); (blocks.get(r) ?? blocks.set(r, []).get(r)!).push(m); });
    const ovl = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0) > 0.3 * Math.min(a1 - a0, b1 - b0);
    const placed: [number, number, number, number][] = [];
    const gap = 1.6; // mm Abstand Klammer/Linie zum Block
    const r0 = isStr ? Math.max(1.7, T_MOD * 0.85) : 0;
    for (const list of blocks.values()) {
      const bx0 = Math.min(...list.map(m => m.x0)), bx1 = Math.max(...list.map(m => m.x1));
      // Außenkanten: kein anderes Modul des Blocks darüber/darunter/links/rechts
      const exposed = (m: BM, side: 't' | 'b' | 'l' | 'r') => !list.some(o => o !== m && (
        side === 't' ? ovl(m.x0, m.x1, o.x0, o.x1) && o.cy < m.cy :
        side === 'b' ? ovl(m.x0, m.x1, o.x0, o.x1) && o.cy > m.cy :
        side === 'l' ? ovl(m.y0, m.y1, o.y0, o.y1) && o.cx < m.cx :
        ovl(m.y0, m.y1, o.y0, o.y1) && o.cx > m.cx));
      const byS = new Map<string, BM[]>();
      for (const m of list) (byS.get(m.s) ?? byS.set(m.s, []).get(m.s)!).push(m);
      const blockId = [...list].map(m => m.key).sort()[0];
      const leader = (s: string, sl: BM[]) => {
        const first = [...sl].sort((a, b) => (labels.get(a.key) ?? '').localeCompare(labels.get(b.key) ?? '', 'de', { numeric: true }))[0];
        const left = first.cx - bx0 < bx1 - first.cx;
        const ex = left ? bx0 - gap : bx1 + gap, dir = left ? -1 : 1;
        const col = colorOf(colors, sl[0].kind, s).stroke;
        const sx = first.cx + dir * r0;
        const line = `<path d="M${n(sx)} ${n(first.cy)} L${n(ex + dir * 2)} ${n(first.cy)}" stroke="${col}" stroke-width="0.35" stroke-dasharray="1.2 0.8" fill="none"/>` +
          (isStr ? '' : `<circle cx="${n(first.cx)}" cy="${n(first.cy)}" r="0.8" fill="${col}"/>`);
        tag(`str:${blockId}:${s}`, ex + dir * 2.5, first.cy, left ? 'l' : 'r', s, info(sl[0].kind, s), col, line);
      };
      if (byS.size === 1) { const [[s, sl]] = [...byS]; leader(s, sl); continue; }
      for (const [s, sl] of byS) {
        const sides = (['b', 't', 'l', 'r'] as const).map(id => ({ id, mods: sl.filter(m => exposed(m, id)) }))
          .sort((a, b) => b.mods.length - a.mods.length);
        const best = sides[0];
        if (!best.mods.length) { leader(s, sl); continue; }
        const col = colorOf(colors, sl[0].kind, s).stroke;
        const ms = best.mods, tick = 1.4;
        let pts: [number, number][], mx: number, my: number, anchor: 'l' | 'r' | 't' | 'b';
        if (best.id === 't' || best.id === 'b') {
          const xa = Math.min(...ms.map(m => m.x0)), xb = Math.max(...ms.map(m => m.x1));
          const y = best.id === 't' ? Math.min(...ms.map(m => m.y0)) - gap : Math.max(...ms.map(m => m.y1)) + gap;
          const t = best.id === 't' ? tick : -tick;
          pts = [[xa, y + t], [xa, y], [xb, y], [xb, y + t]]; mx = (xa + xb) / 2; my = y + (best.id === 't' ? -1 : 1); anchor = best.id;
        } else {
          const ya = Math.min(...ms.map(m => m.y0)), yb = Math.max(...ms.map(m => m.y1));
          const x = best.id === 'l' ? Math.min(...ms.map(m => m.x0)) - gap : Math.max(...ms.map(m => m.x1)) + gap;
          const t = best.id === 'l' ? tick : -tick;
          pts = [[x + t, ya], [x, ya], [x, yb], [x + t, yb]]; mx = x + (best.id === 'l' ? -1 : 1); my = (ya + yb) / 2; anchor = best.id;
        }
        const br = `<path d="M${pts.map(p => `${n(p[0])} ${n(p[1])}`).join(' L')}" fill="none" stroke="${col}" stroke-width="0.6" stroke-linejoin="round"/>`;
        tag(`str:${blockId}:${s}`, mx, my, anchor, s, info(sl[0].kind, s), col, br);
      }
    }
  }
  // Dachflügel beschriften (über den Modulen, verschiebbar): Name, Neigung, Pfeil in Fallrichtung (nahe der Traufe)
  for (const a of d.areas) {
    const { f, u } = axes(a.fall);
    const fs = a.ring.map(p => dot(p, f)), us = a.ring.map(p => dot(p, u));
    const sMax = Math.max(...fs), uMid = (Math.min(...us) + Math.max(...us)) / 2;
    const base: XY = add(mul(u, uMid), mul(f, sMax - (T_LAB * 5) / k));
    const [lx, ly] = T(base);
    const off = opts.labelOffsets?.[a.id] ?? [0, 0];
    o.push(`<g data-label="${a.id}" transform="translate(${n(off[0])} ${n(off[1])})"${inp.preview ? ' style="cursor:move"' : ''}>`);
    const lbl = `${a.name} · ${a.slope}°`;
    const tw = lbl.length * T_LAB * 0.55 + T_LAB;
    // heller Hintergrund, damit die Beschriftung auch über Modulen lesbar bleibt
    o.push(`<rect x="${n(lx - tw / 2)}" y="${n(ly - T_LAB * 1.05)}" width="${n(tw)}" height="${n(T_LAB * 1.45)}" rx="${n(T_LAB * 0.3)}" fill="#FFFFFF" fill-opacity="0.85"/>`);
    if (inp.preview) o.push(`<rect x="${n(lx - tw / 2)}" y="${n(ly - T_LAB * 1.2)}" width="${n(tw)}" height="${n(T_LAB * 5)}" fill="#FFFFFF" fill-opacity="0.01"/>`);
    o.push(text(lx, ly, T_LAB, lbl, `fill="${INK}" text-anchor="middle"`));
    const a0 = T(add(base, mul(f, (T_LAB * 0.6) / k))), a1 = T(add(base, mul(f, (T_LAB * 3.4) / k)));
    const dx = a1[0] - a0[0], dy = a1[1] - a0[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
    o.push(`<path d="M${n(a0[0])} ${n(a0[1])} L${n(a1[0])} ${n(a1[1])} M${n(a1[0] - ux * 3 - uy * 2)} ${n(a1[1] - uy * 3 + ux * 2)} L${n(a1[0])} ${n(a1[1])} L${n(a1[0] - ux * 3 + uy * 2)} ${n(a1[1] - uy * 3 - ux * 2)}" fill="none" stroke="${INK}" stroke-width="0.45"/>`);
    o.push('</g>');
  }

  o.push('</g></g>');

  // Übersicht 1:500
  if (opts.overview.show && inp.overview) o.push(overviewSvg(inp, W, { rX, rY, rW, rH }, T));
  // Anlagendaten bzw. Stringtabelle mit Prinzipschaltbild
  if (isStr) { if (opts.str?.box.show !== false) o.push(strBoxSvg(project, opts, { rX, rY, rW, rH }, !!inp.preview, inp.mount)); }
  else if (opts.anlage?.show) o.push(anlageSvg(project, opts, { rX, rY, rW, rH }, !!inp.preview));

  // Schnittlinie, Rahmen, Faltmarken
  o.push(`<rect x="0.15" y="0.15" width="${n(W - 0.3)}" height="${n(H - 0.3)}" fill="none" stroke="${INK}" stroke-width="0.2"/>`);
  o.push(`<rect x="${FRAME_L}" y="${FRAME}" width="${innerW}" height="${innerH}" fill="none" stroke="${INK}" stroke-width="0.7"/>`);
  o.push(`<line x1="${FRAME_L}" y1="${n(rY + rH)}" x2="${FRAME_L + innerW}" y2="${n(rY + rH)}" stroke="${INK}" stroke-width="0.3"/>`);
  const fl = folds(W, H);
  const dash = `stroke="${INK}" stroke-width="0.25" stroke-dasharray="1.5,1"`;
  for (const x of fl.xs) {
    o.push(`<line x1="${n(x)}" y1="0.15" x2="${n(x)}" y2="${FRAME}" ${dash}/><line x1="${n(x)}" y1="${H - FRAME}" x2="${n(x)}" y2="${n(H - 0.15)}" ${dash}/>`);
    o.push(text(x + 1.5, 6, 2, 'Falz', `fill="${MUTED}"`));
  }
  for (const y of fl.ys) o.push(`<line x1="0.15" y1="${n(y)}" x2="${FRAME_L}" y2="${n(y)}" ${dash}/><line x1="${W - FRAME}" y1="${n(y)}" x2="${n(W - 0.15)}" y2="${n(y)}" ${dash}/>`);
  o.push(text(10, H / 2, 2.2, 'Heftrand', `fill="${MUTED}" text-anchor="middle" transform="rotate(-90 10 ${n(H / 2)})"`));

  // Plankopf unten rechts
  const pkX = W - FRAME - PK_W, pkY = H - FRAME - pkH;
  const pkOpts = isStr ? { ...opts, planinhalt: opts.str?.planinhalt ?? 'Stringplan', plannr: opts.str?.plannr ?? 'PV-02' } : opts;
  o.push(plankopf({ project, settings, opts: pkOpts, denom, format: `${format} ${landscape ? 'quer' : 'hoch'}`, logo: inp.logo }, pkX, pkY)[0]);

  // Legende, Stringtabelle, Maßstab, Nordpfeil
  if (opts.showLegend) {
    const ly = bd.stacked ? pkY - GAP - bd.lh + 4 : H - FRAME - bd.lh + 4;
    o.push(legendSvg(FRAME_L + 6, ly, d, colors, denom, prep.ang, bd.stacked ? innerW - 12 : innerW - PK_W - 12, opts, isStr));
  }

  // Passmarken für das Einlesen der Tigo-Codes (nur Belegungsplan)
  let photoId: string | undefined;
  if (opts.photoMarks && !isStr && stickers.length) {
    photoId = photoIdOf(W, H, stickers);
    const { zones } = photoZones(W, H);
    for (const [x, y] of markerPositions(W, H, zones, FRAME)) o.push(qrSvg(markerText(photoId, x, y), x, y));
    o.push(text(W / 2, FRAME - 1.2, 1.8, `Foto-Einlesen · Plan ${photoId} · ${zones.length} ${zones.length === 1 ? 'Foto' : 'Fotos'}`, `fill="${MUTED}" text-anchor="middle"`));
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">${o.join('')}</svg>`;
  return { svg, width: W, height: H, denom, format, fits, stickers, photoId };
}

function legendSvg(x: number, y: number, d: Drawing, colors: ReturnType<typeof stringColors>, denom: number, ang: number, avail: number, opts: OutputOptions, isStr = false) {
  const sf = ts(opts).legend / 2.5;
  const k0 = 1000 / denom;
  const meters0 = [1, 2, 5, 10, 20, 50].find(v => v * k0 >= 40) ?? 50;
  const scaleBlock = meters0 * k0 + 30; // Maßstabsleiste + Nordpfeil
  let o: string[] = [];
  const k = 1000 / denom;
  o.push(text(x, y, 3, 'Legende', `font-weight="bold" fill="${INK}"`));
  const m = moduleCount(d);
  let yy = y + 4;
  const item = (draw: string, label: string) => { o.push(draw); o.push(text(x + 11, yy + 4, 2.5, label, `fill="${INK}"`)); yy += 6.5; };
  if (m.pv) item(`<rect x="${x}" y="${n(yy)}" width="8" height="5" fill="#E8F0FB" stroke="#2F6FD0" stroke-width="0.3"/>`, 'PV-Modul');
  if (m.sol) item(`<rect x="${x}" y="${n(yy)}" width="8" height="5" fill="#FCEDEB" stroke="#C8372D" stroke-width="0.3"/>`, 'Solarmodul');
  if (isStr) {
    item(`<line x1="${x}" y1="${n(yy + 2.5)}" x2="${x + 8}" y2="${n(yy + 2.5)}" stroke="#2F6FD0" stroke-width="0.5"/><circle cx="${x + 4}" cy="${n(yy + 2.5)}" r="2.1" fill="#FFFFFF" stroke="#2F6FD0" stroke-width="0.35"/>${text(x + 4, yy + 3.3, 2, '01', 'fill="#2F6FD0" text-anchor="middle" font-weight="bold"')}`, 'Modul mit Nummer, Linie = Reihenfolge');
    item(`${text(x + 2, yy + 4.6, 5, '+', 'fill="#D90745" font-weight="bold" text-anchor="middle"')}${text(x + 6.5, yy + 4.6, 5, '–', `fill="${INK}" font-weight="bold" text-anchor="middle"`)}`, 'Stringanfang / Stringende');
  } else item(`<path d="M${x + 1.5} ${n(yy + 1.5)} L${x + 1.5} ${n(yy)} L${x + 3} ${n(yy)} M${x + 5} ${n(yy)} L${x + 6.5} ${n(yy)} L${x + 6.5} ${n(yy + 1.5)} M${x + 6.5} ${n(yy + 3.5)} L${x + 6.5} ${n(yy + 5)} L${x + 5} ${n(yy + 5)} M${x + 3} ${n(yy + 5)} L${x + 1.5} ${n(yy + 5)} L${x + 1.5} ${n(yy + 3.5)}" fill="none" stroke="#3A4350" stroke-width="0.3"/>`, 'QR-Aufkleber 2 × 2 cm');
  if (optimizedModules(d).length) item(`<rect x="${x}" y="${n(yy)}" width="8" height="5" fill="#E8F0FB" stroke="#2F6FD0" stroke-width="0.3"/><rect x="${x + 4.2}" y="${n(yy + 2.6)}" width="3.3" height="2" fill="${INK}"/>`, 'mit Optimierung');
  item(`<line x1="${x}" y1="${n(yy + 2.5)}" x2="${x + 8}" y2="${n(yy + 2.5)}" stroke="${INK}" stroke-width="0.6"/>`, 'Dachkante');
  item(`<line x1="${x}" y1="${n(yy + 2.5)}" x2="${x + 8}" y2="${n(yy + 2.5)}" stroke="#B4BAB5" stroke-width="0.25"/>`, 'Sparren');

  // zweite Spalte: Eindeckungen und Umgebung
  const used = new Set(d.areas.map(a => a.material ?? 'none'));
  const col2: [string, string, string][] = MATERIALS.filter(m => m.id !== 'none' && used.has(m.id)).map(m => [m.fill, m.line, `Dach: ${m.label}`]);
  if (opts.background === 'zart') col2.push([BG.gp, BG.gpLine, 'Grundparzelle'], [BG.bp, BG.bpLine, 'Bauparzelle'], [BG.none, '#D7D4CA', 'Straße, Weg']);
  let tx = x + 62;
  if (col2.length) {
    let y2 = y + 4;
    for (const [fill, line, label] of col2) {
      o.push(`<rect x="${tx}" y="${n(y2)}" width="8" height="5" fill="${fill}" stroke="${line}" stroke-width="0.3"/>`);
      o.push(text(tx + 11, y2 + 4, 2.5, label, `fill="${INK}"`));
      y2 += 6.5;
    }
    tx += 62;
  }

  // Stringtabelle
  const list = strings(d).filter(s => s.count > 0);
  // Tabelle nur, wenn sie samt Maßstabsleiste neben den Plankopf passt
  if (list.length && (tx - x + 130) * sf + scaleBlock <= avail) {
    const cols = [0, 17, 33, 47, 78];
    o.push(text(tx, y, 3, 'Strings', `font-weight="bold" fill="${INK}"`));
    ['String', 'Typ', 'Anz.', 'Modul (mm)', 'Dachflügel'].forEach((hd, i) => o.push(text(tx + cols[i], y + 7, 2.2, hd, `fill="${MUTED}"`)));
    o.push(`<line x1="${tx}" y1="${n(y + 8.8)}" x2="${tx + 122}" y2="${n(y + 8.8)}" stroke="${INK}" stroke-width="0.25"/>`);
    let ry = y + 14;
    for (const s of list) {
      const col = colorOf(colors, s.kind, s.name);
      const first = allModules(d).find(m => m.string === s.name && m.kind === s.kind);
      const spec = first ? (first.fieldId ? d.fields.find(q => q.id === first.fieldId) : d.singles.find(q => q.id === first.key)) : undefined;
      const area = d.areas.find(a => a.id === spec?.areaId);
      // Himmelsrichtung aus der ungedrehten Fallrichtung
      const realFall = area ? area.fall - ang : 0;
      o.push(`<rect x="${tx}" y="${n(ry - 2.8)}" width="3" height="3" fill="${col.stroke}"/>`);
      const vals = [s.name, s.kind === 'pv' ? 'PV' : 'Solar', String(s.count), spec ? `${spec.modW} × ${spec.modL}` : '–',
        area ? `${area.name.replace(/^Dach(fläche|flügel) /, '')} · ${area.slope}° ${compass(realFall).split(' ')[0]}` : '–'];
      vals.forEach((v, i) => o.push(text(tx + cols[i] + (i === 0 ? 4.5 : 0), ry, 2.5, fit(v, 2.5, i === 4 ? 44 : i === 3 ? 30 : 15), `fill="${INK}"`)));
      ry += 5.5;
    }
    o.push(`<line x1="${tx}" y1="${n(ry - 3.5)}" x2="${tx + 122}" y2="${n(ry - 3.5)}" stroke="${INK}" stroke-width="0.25"/>`);
    o.push(text(tx, ry + 1, 2.5, 'Gesamt', `font-weight="bold" fill="${INK}"`));
    o.push(text(tx + 33, ry + 1, 2.5, [m.pv ? `${m.pv} PV` : '', m.sol ? `${m.sol} Solar` : ''].filter(Boolean).join(' · '), `font-weight="bold" fill="${INK}"`));
    tx += 132;
  }

  // Legende und Tabelle auf die gewählte Schriftgröße skalieren
  o = [`<g transform="translate(${n(x)} ${n(y)}) scale(${n(sf)}) translate(${n(-x)} ${n(-y)})">${o.join('')}</g>`];
  tx = x + (tx - x) * sf;

  // Maßstabsleiste und Nordpfeil (nicht skaliert, die Leiste muss maßstäblich bleiben)
  const meters = [1, 2, 5, 10, 20, 50].find(v => v * k >= 40) ?? 50;
  const segs = 5, segW = (meters * k) / segs;
  const sy = y + 3;
  for (let i = 0; i < segs; i++) o.push(`<rect x="${n(tx + i * segW)}" y="${sy}" width="${n(segW)}" height="2.5" fill="${i % 2 ? '#FFFFFF' : INK}" stroke="${INK}" stroke-width="0.2"/>`);
  o.push(text(tx, sy + 7, 2.3, '0', 'text-anchor="middle"'));
  o.push(text(tx + meters * k, sy + 7, 2.3, `${meters} m`, 'text-anchor="middle"'));
  o.push(text(tx, sy + 15, 3.2, `M 1:${denom}`, 'font-weight="bold"'));
  const nx = tx + meters * k + 16, ny = sy + 5;
  const deg = -(ang * 180) / Math.PI;
  o.push(`<g transform="translate(${n(nx)} ${n(ny)}) rotate(${n(deg)})"><circle cx="0" cy="0" r="7" fill="none" stroke="${INK}" stroke-width="0.3"/><polygon points="0,-9 3,5 0,3 -3,5" fill="${INK}"/></g>`);
  o.push(text(nx, ny + 14, 3, 'N', 'text-anchor="middle" font-weight="bold"'));
  return o.join('');
}

/** Lage der Übersicht auf dem Blatt (mm, oben links), auf den Planbereich begrenzt. */
export function overviewBox(W: number, region: { rX: number; rY: number; rW: number; rH: number }, pos: [number, number] | null) {
  const sz = overviewSize(W);
  const p = pos ?? [region.rX + region.rW - sz.w - 4, region.rY + 4];
  return {
    x: Math.max(region.rX, Math.min(region.rX + region.rW - sz.w, p[0])),
    y: Math.max(region.rY, Math.min(region.rY + region.rH - sz.h, p[1])),
    ...sz,
  };
}

function overviewSvg(inp: SheetInput, W: number, region: { rX: number; rY: number; rW: number; rH: number }, Tplan: (p: XY) => [number, number]): string {
  const { project, prep, bg, opts } = inp;
  const ov = inp.overview!;
  const box = overviewBox(W, region, opts.overview.pos);
  const k2 = 1000 / OV_SCALE;
  const [ex0, ey0, ex1, ey1] = ov.ext;
  const cx = (ex0 + ex1) / 2, cy = (ey0 + ey1) / 2;
  const ih = box.h - 8;
  const T = (p: XY): [number, number] => [box.w / 2 + (p[0] - cx) * k2, 8 + ih / 2 - (p[1] - cy) * k2];
  const pts = (ring: XY[]) => ring.map(p => T(p).map(n).join(',')).join(' ');
  const o: string[] = [];
  o.push(`<g id="ov-g" transform="translate(${n(box.x)} ${n(box.y)})">`);
  o.push(`<rect x="0" y="0" width="${box.w}" height="${box.h}" fill="#FFFFFF" stroke="${INK}" stroke-width="0.4"/>`);
  o.push(text(3.5, 5.6, 2.8, 'Übersicht', `font-weight="bold" fill="${INK}"`));
  o.push(text(box.w - 3.5, 5.6, 2.4, `M 1:${OV_SCALE}`, `fill="${MUTED}" text-anchor="end"`));
  o.push(`<defs><clipPath id="ov-clip"><rect x="0" y="8" width="${box.w}" height="${ih}"/></clipPath></defs><g clip-path="url(#ov-clip)">`);
  o.push(ov.image
    ? `<image x="0" y="8" width="${box.w}" height="${ih}" preserveAspectRatio="none" href="${ov.image}"/>`
    : `<rect x="0" y="8" width="${box.w}" height="${ih}" fill="#DADDD8"/>`);
  for (const p of bg) for (const r of p.rings) o.push(`<polygon points="${pts(r)}" fill="none" stroke="#E0453A" stroke-width="0.3"/>`);
  for (const p of bg) {
    if (!p.rings[0]) continue;
    const [lx, ly] = T(ringCenter(p.rings[0]));
    if (lx < 4 || lx > box.w - 4 || ly < 11 || ly > box.h - 2) continue;
    o.push(text(lx, ly, 1.9, p.label, 'fill="#FFFFFF" text-anchor="middle" font-weight="bold"'));
  }
  for (const a of project.drawing.areas) o.push(`<polygon points="${pts(a.ring)}" fill="none" stroke="#FFFFFF" stroke-width="0.45"/>`);
  // Module klein und zart: halbtransparent weiß, Felder mit feiner Linie in heller Stringfarbe
  const od = project.drawing;
  const ocol = stringColors(od);
  for (const fd of od.fields) for (const m of fieldModules(fd)) if (!m.removed) o.push(`<polygon points="${pts(m.ring)}" fill="#FFFFFF" fill-opacity="0.6" stroke="none"/>`);
  for (const sm of od.singles) o.push(`<polygon points="${pts(singleRing(sm))}" fill="#FFFFFF" fill-opacity="0.6" stroke="none"/>`);
  for (const fd of od.fields) o.push(`<polygon points="${pts(fieldOutline(fd))}" fill="none" stroke="${tint(colorOf(ocol, fd.kind, fd.string).stroke, 0.55)}" stroke-width="0.3"/>`);
  // Ausschnitt des Plans: Papier → gedrehte Welt → ungedrehte Welt
  const p0 = Tplan([0, 0]), p1 = Tplan([1, 0]);
  const kk = p1[0] - p0[0];
  const inv = (px: number, py: number): XY => rotatePoint([(px - p0[0]) / kk, -(py - p0[1]) / kk], -prep.ang, prep.pivot);
  const frame = [inv(region.rX, region.rY), inv(region.rX + region.rW, region.rY), inv(region.rX + region.rW, region.rY + region.rH), inv(region.rX, region.rY + region.rH)];
  // Umgebung leicht abdunkeln, Ausschnitt mit feiner weißer Linie
  const fp = frame.map(p => T(p));
  o.push(`<path fill="#000000" fill-opacity="0.28" fill-rule="evenodd" d="M0 8 H${n(box.w)} V${n(box.h)} H0 Z M${fp.map(p => `${n(p[0])} ${n(p[1])}`).join(' L')} Z"/>`);
  o.push(`<polygon points="${pts(frame)}" fill="none" stroke="#FFFFFF" stroke-width="0.6"/>`);
  o.push('</g>');
  o.push(`<g transform="translate(${n(box.w - 6)} ${n(box.h - 7)})"><polygon points="0,-4 1.6,2.5 0,1.5 -1.6,2.5" fill="#FFFFFF" stroke="${INK}" stroke-width="0.15"/></g>`);
  if (inp.preview) {
    o.push(`<g data-ui="remove-overview" style="cursor:pointer"><circle cx="${box.w}" cy="0" r="3.6" fill="${INK}"/><path d="M${box.w - 1.4} -1.4 L${box.w + 1.4} 1.4 M${box.w + 1.4} -1.4 L${box.w - 1.4} 1.4" stroke="#FFFFFF" stroke-width="0.6"/></g>`);
  }
  o.push('</g>');
  return o.join('');
}

function ringCenter(r: XY[]): XY {
  let x = 0, y = 0;
  const m = Math.max(1, r.length - 1);
  for (let i = 0; i < m; i++) { x += r[i][0]; y += r[i][1]; }
  return [x / m, y / m];
}

/** Außenringe aus GeoJSON Polygon/MultiPolygon. */
export function geoRings(g: any): XY[][] {
  if (!g) return [];
  if (g.type === 'Polygon') return [g.coordinates[0]];
  if (g.type === 'MultiPolygon') return g.coordinates.map((p: XY[][]) => p[0]);
  return [];
}

/** Weltausschnitt (ungedreht), für den Parzellen geladen werden: Blatt und Übersicht. */
export function backgroundExtent(project: Project, W: number, H: number, denom: number, opts: OutputOptions): [number, number, number, number] | null {
  const ext = drawingExtent(project.drawing);
  if (!ext) return null;
  const k = 1000 / denom;
  const cx = (ext[0] + ext[2]) / 2, cy = (ext[1] + ext[3]) / 2;
  const half = (Math.hypot(W, H) / k) / 2 + Math.hypot(opts.offset[0], opts.offset[1]);
  const out: [number, number, number, number] = [cx - half, cy - half, cx + half, cy + half];
  const ov = overviewExtent(project, W);
  if (ov && opts.overview.show) { out[0] = Math.min(out[0], ov[0]); out[1] = Math.min(out[1], ov[1]); out[2] = Math.max(out[2], ov[2]); out[3] = Math.max(out[3], ov[3]); }
  return out;
}

/** Planbereich (mm) eines Blatts, für das Verschieben der Übersicht in der Vorschau. */
export function planRegion(project: Project, settings: Settings, opts: OutputOptions, prep: Prepared, format: string, denom: number) {
  const pkH = plankopfHeight(project, settings, opts);
  const { W, H } = sheetSize(prep.d, format, denom, opts, pkH);
  const bd = band(W, pkH, opts, prep.d);
  const FRAME = fr(opts);
  return { W, H, region: { rX: FRAME_L, rY: FRAME, rW: W - FRAME_L - FRAME, rH: H - 2 * FRAME - bd.h } };
}

// ---------- Anlagendaten ----------

export function fmtKwp(v: number) { return `${v.toFixed(2).replace('.', ',')} kWp`; }
const fmtM2 = (v: number) => `${v.toFixed(1).replace('.', ',')} m²`;

/** Zeilen des Kastens „Anlagendaten“. */
export function anlageRows(project: Project): [string, string, boolean?][] {
  const d = project.drawing;
  const m = moduleCount(d);
  let pvA = 0, solA = 0;
  for (const fd of d.fields) { const c = fd.rows * fd.cols - fd.removed.length; const a = (c * fd.modW * fd.modL) / 1e6; if (fd.kind === 'pv') pvA += a; else solA += a; }
  for (const sg of d.singles) { const a = (sg.modW * sg.modL) / 1e6; if (sg.kind === 'pv') pvA += a; else solA += a; }
  const rows: [string, string, boolean?][] = [];
  if (m.pv) {
    rows.push(['PV-Module', d.pvModule ? `${m.pv} × ${d.pvModule.wp} Wp` : `${m.pv} Stk`]);
    const kw = kwp(d, m.pv);
    if (kw !== null) rows.push(['Leistung PV', fmtKwp(kw), true]);
    rows.push(['PV-Fläche', fmtM2(pvA)]);
  }
  if (m.sol) rows.push(['Solarmodule', `${m.sol} · ${fmtM2(solA)}`]);
  if (d.pvModule) rows.push(['Modultyp', `${d.pvModule.hersteller} ${d.pvModule.modell}`]);
  const nOpt = optimizedModules(d).length;
  if (nOpt && d.optimizer) rows.push(['Optimierer', `${nOpt} × ${d.optimizer.hersteller} ${d.optimizer.modell}`]);
  for (const inv of d.inverters ?? []) {
    rows.push([inv.name, `${inv.model.hersteller} ${inv.model.modell}`]);
    if (inv.serial) rows.push(['', `SN ${inv.serial}`]);
  }
  const strs = strings(d).filter(x => x.kind === 'pv' && x.count);
  if (strs.length) rows.push(['Strings', `${strs.length} (${strs.map(x => `${x.name}: ${x.count}`).join(', ')})`]);
  return rows;
}

export function anlageSize(project: Project, opts: OutputOptions) {
  const sf = ts(opts).legend / 2.5;
  return { w: 92 * sf, h: (11 + anlageRows(project).length * 5.2 + 2) * sf, sf };
}

export function anlageBox(project: Project, opts: OutputOptions, region: { rX: number; rY: number; rW: number; rH: number }, pos: [number, number] | null) {
  const sz = anlageSize(project, opts);
  const p = pos ?? [region.rX + 4, region.rY + 4];
  return {
    x: Math.max(region.rX, Math.min(region.rX + region.rW - sz.w, p[0])),
    y: Math.max(region.rY, Math.min(region.rY + region.rH - sz.h, p[1])),
    ...sz,
  };
}

function anlageSvg(project: Project, opts: OutputOptions, region: { rX: number; rY: number; rW: number; rH: number }, preview: boolean) {
  const rows = anlageRows(project);
  if (!rows.length) return '';
  const b = anlageBox(project, opts, region, opts.anlage.pos);
  const W0 = 92;
  const o: string[] = [];
  o.push(`<g id="anl-g" transform="translate(${n(b.x)} ${n(b.y)})"${preview ? ' style="cursor:move"' : ''}><g transform="scale(${n(b.sf)})">`);
  const H0 = b.h / b.sf;
  o.push(`<rect x="0" y="0" width="${W0}" height="${n(H0)}" fill="#FFFFFF" stroke="${INK}" stroke-width="0.4"/>`);
  o.push(`<rect x="0" y="0" width="${W0}" height="8" fill="${INK}"/>`);
  o.push(text(3.5, 5.5, 3, 'Anlagendaten', 'font-weight="bold" fill="#FFFFFF"'));
  let y = 14;
  for (const [l, v, strong] of rows) {
    o.push(text(3.5, y, 2.3, l, `fill="${MUTED}"`));
    o.push(text(W0 - 3.5, y, strong ? 3 : 2.5, fit(v, strong ? 3 : 2.5, W0 - 30, strong), `fill="${INK}" text-anchor="end"${strong ? ' font-weight="bold"' : ''}`));
    y += 5.2;
  }
  o.push('</g>');
  if (preview) o.push(`<g data-ui="remove-anlage" style="cursor:pointer"><circle cx="${n(b.w)}" cy="0" r="3.6" fill="${INK}"/><path d="M${n(b.w - 1.4)} -1.4 L${n(b.w + 1.4)} 1.4 M${n(b.w + 1.4)} -1.4 L${n(b.w - 1.4)} 1.4" stroke="#FFFFFF" stroke-width="0.6"/></g>`);
  o.push('</g>');
  return o.join('');
}

// ---------- Materialliste (eigene Seite A4 hoch) ----------

export function materialSheet(project: Project, settings: Settings, mat: MaterialResult, logo: string | undefined, datum: string): { svg: string; width: number; height: number } {
  const W = 210, H = 297, L = 20, R = 10;
  const o: string[] = [];
  o.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`);
  if (logo) o.push(`<image x="${L}" y="12" width="60" height="14" preserveAspectRatio="xMinYMid meet" href="${logo}"/>`);
  o.push(text(W - R, 18, 3, settings.firma || '', `fill="${MUTED}" text-anchor="end"`));
  o.push(text(W - R, 23, 2.6, datum, `fill="${MUTED}" text-anchor="end"`));
  o.push(text(L, 40, 6, 'Materialliste Montagesystem', `font-weight="bold" fill="${INK}"`));
  const m = moduleCount(project.drawing);
  const kw = kwp(project.drawing, m.pv);
  o.push(text(L, 47, 3.2, [project.name, project.bauherr, project.gemeinde].filter(Boolean).join(' · '), `fill="${MUTED}"`));
  o.push(text(L, 52.5, 3.2, `${m.pv} PV-Module${kw ? ` · ${fmtKwp(kw)}` : ''} · ${mat.runs} Schienenstränge · ${mat.railMeters.toFixed(1).replace('.', ',')} m Schiene`, `fill="${MUTED}"`));
  const cols = [L, L + 10, L + 78, L + 104, L + 124];
  let y = 66;
  ['Pos.', 'Artikel', 'Art.-Nr.', 'Menge', 'Hinweis'].forEach((t, i) => o.push(text(cols[i] + (i === 3 ? 16 : 0), y, 2.8, t, `fill="${MUTED}"${i === 3 ? ' text-anchor="end"' : ''}`)));
  o.push(`<line x1="${L}" y1="${y + 2}" x2="${W - R}" y2="${y + 2}" stroke="${INK}" stroke-width="0.35"/>`);
  y += 8;
  mat.rows.forEach((r, i) => {
    if (i % 2 === 0) o.push(`<rect x="${L}" y="${n(y - 4.6)}" width="${W - L - R}" height="7" fill="#F5F5F4"/>`);
    o.push(text(cols[0], y, 3, String(i + 1), `fill="${INK}"`));
    o.push(text(cols[1], y, 3, fit([r.hersteller, r.name].filter(Boolean).join(' '), 3, 66), `fill="${INK}"`));
    o.push(text(cols[2], y, 3, r.artnr || '–', `fill="${INK}"`));
    o.push(text(cols[3] + 16, y, 3, `${r.menge} ${r.einheit}`, `fill="${INK}" text-anchor="end" font-weight="bold"`));
    o.push(text(cols[4], y, 2.4, fit(r.hinweis, 2.4, W - R - cols[4]), `fill="${MUTED}"`));
    y += 7;
  });
  o.push(`<line x1="${L}" y1="${n(y - 3)}" x2="${W - R}" y2="${n(y - 3)}" stroke="${INK}" stroke-width="0.35"/>`);
  o.push(text(L, y + 6, 2.6, 'Mengen berechnet aus Modulbelegung, Sparrenabstand und Montage-Einstellungen (Datenbank). Kabel und Erdung sind geschätzt.', `fill="${MUTED}"`));
  o.push(text(L, y + 11, 2.6, 'Zwei Schienen je Modulreihe; Dachhaken nur auf Sparren, höchstens im eingestellten Abstand.', `fill="${MUTED}"`));
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">${o.join('')}</svg>`, width: W, height: H };
}

/** Tabelle Modul · Optimierer · Seriennummer, zweispaltig, so viele A4-Seiten wie nötig. */
export function serialRows(project: Project) {
  const d = project.drawing, lab = numbering(d);
  return allModules(d).filter(m => m.kind === 'pv').map(m => ({ key: m.key, modul: lab.get(m.key) ?? '–', string: m.string, tigo: d.tigo?.[m.key] ?? '', serial: d.serials?.[m.key] ?? '', ok: !!d.serials?.[m.key] && d.serialOk?.[m.key] === d.serials[m.key], note: d.serialNote?.[m.key] ?? '' }))
    .sort((a, b) => a.modul.localeCompare(b.modul, 'de', { numeric: true }));
}
export function serialSheets(project: Project, settings: Settings, logo: string | undefined, datum: string): { svg: string; w: number; h: number }[] {
  const W = 210, H = 297, L = 20, R = 10, PER = 34, rows = serialRows(project), pages = Math.max(1, Math.ceil(rows.length / (PER * 2)));
  return Array.from({ length: pages }, (_, pg) => {
    const o = [`<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`];
    if (logo) o.push(`<image x="${L}" y="12" width="60" height="14" preserveAspectRatio="xMinYMid meet" href="${logo}"/>`);
    o.push(text(W - R, 18, 3, settings.firma || '', `fill="${MUTED}" text-anchor="end"`), text(W - R, 23, 2.6, datum + (pages > 1 ? ` · ${pg + 1}/${pages}` : ''), `fill="${MUTED}" text-anchor="end"`));
    o.push(text(L, 40, 6, 'Seriennummern', `font-weight="bold" fill="${INK}"`), text(L, 47, 3.2, [project.name, project.bauherr, project.gemeinde].filter(Boolean).join(' · '), `fill="${MUTED}"`));
    const mod = project.drawing.pvModule, op = project.drawing.optimizer;
    o.push(text(L, 52.5, 3.2, [`${rows.length} Module${mod ? ' ' + mod.hersteller + ' ' + mod.modell : ''}`, op ? `Optimierer ${op.hersteller} ${op.modell}` : ''].filter(Boolean).join(' · '), `fill="${MUTED}"`));
    for (const c of [0, 1]) {
      const part = rows.slice((pg * 2 + c) * PER, (pg * 2 + c + 1) * PER), x = L + c * 92;
      if (!part.length) continue;
      ['Modul', 'Optimierer', 'Seriennummer'].forEach((t, i) => o.push(text(x + [1, 18, 46][i], 64, 2.8, t, `fill="${MUTED}"`)));
      o.push(`<line x1="${x}" y1="66" x2="${x + 86}" y2="66" stroke="${INK}" stroke-width="0.35"/>`);
      part.forEach((r, i) => {
        const y = 71 + i * 6.2;
        if (i % 2 === 0) o.push(`<rect x="${x}" y="${n(y - 4.2)}" width="86" height="6.2" fill="#F5F5F4"/>`);
        o.push(text(x + 1, y, 3, r.modul, `fill="${INK}" font-weight="bold"`), text(x + 18, y, 3, r.tigo || '–', `fill="${INK}"`), text(x + 46, y, 3, fit(r.serial || '–', 3, 39), `fill="${INK}"`));
      });
    }
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">${o.join('')}</svg>`, w: W, h: H };
  });
}

// ---------- Stringplan: Stringtabelle und Prinzipschaltbild ----------

const fmt1 = (v: number) => v.toFixed(1).replace('.', ',');

function strBoxContent(project: Project, mount?: Mount): { w: number; h: number; svg: string } {
  const d = project.drawing;
  const colors = stringColors(d);
  const tMin = mount?.tMin ?? -20, tMax = mount?.tMax ?? 70;
  const checks = mount ? checkStrings(d, mount) : new Map();
  const list = strings(d).filter(x => x.kind === 'pv' && x.count);
  const pm = d.pvModule;
  const nOptOf = (name: string) => optimizedModules(d).filter(m => m.string === name).length;
  const W0 = 160;
  const o: string[] = [];
  o.push(`<rect x="0" y="0" width="${W0}" height="8" fill="${INK}"/>`);
  o.push(text(3.5, 5.5, 3, 'Strings und Wechselrichter', 'font-weight="bold" fill="#FFFFFF"'));
  // Tabelle
  const xs = [3.5, 26, 46, 60, 76, 98, 120, 136];
  const head = ['String', 'WR · MPPT', 'Module', 'Optimierer', `Voc (${tMin} °C)`, `Vmp (${tMax} °C)`, 'Isc', 'Grenzen'];
  let y = 14;
  head.forEach((t, i) => o.push(text(xs[i], y, 2.1, t, `fill="${MUTED}"`)));
  o.push(`<line x1="3.5" y1="${y + 1.6}" x2="${W0 - 3.5}" y2="${y + 1.6}" stroke="${INK}" stroke-width="0.25"/>`);
  y += 6;
  for (const s of list) {
    const def = d.strDefs?.find(x => x.kind === 'pv' && x.name === s.name);
    const inv = d.inverters?.find(x => x.id === def?.inv);
    const ck = checks.get(`pv|${s.name}`);
    const vocC = pm ? s.count * pm.voc * (1 + (pm.tkVoc / 100) * (tMin - 25)) : null;
    const vmpH = pm ? s.count * pm.vmp * (1 + (pm.tkP / 100) * (tMax - 25)) : null;
    const col = colorOf(colors, 'pv', s.name).stroke;
    o.push(`<rect x="3.5" y="${n(y - 2.4)}" width="2.6" height="2.6" fill="${col}"/>`);
    const cells = [
      s.name, inv ? `${inv.name} · ${MPPT_LABEL(def?.mppt ?? 0)}` : '–', String(s.count), d.optimizer ? String(nOptOf(s.name)) : '–',
      vocC ? `${fmt1(vocC)} V` : '–', vmpH ? `${fmt1(vmpH)} V` : '–', pm ? `${String(pm.isc).replace('.', ',')} A` : '–',
      ck?.limits ? `${ck.limits.min}–${ck.limits.max} ${ck.warnings.length ? 'prüfen' : 'ok'}` : '–',
    ];
    cells.forEach((t, i) => o.push(text(i === 0 ? xs[0] + 4 : xs[i], y, 2.4, fit(t, 2.4, (xs[i + 1] ?? W0) - xs[i] - 2), `fill="${i === 7 && ck?.warnings.length ? '#B0063A' : INK}"${i === 0 ? ' font-weight="bold"' : ''}`)));
    y += 5;
  }
  if (!list.length) { o.push(text(3.5, y, 2.4, 'Noch keine PV-Strings angelegt.', `fill="${MUTED}"`)); y += 5; }
  // Prinzipschaltbild
  y += 4;
  o.push(text(3.5, y, 2.6, 'Prinzipschaltbild', `font-weight="bold" fill="${INK}"`));
  y += 4;
  const invs = d.inverters ?? [];
  const groups = invs.map(inv => ({ inv, strs: list.filter(s => d.strDefs?.find(x => x.kind === 'pv' && x.name === s.name)?.inv === inv.id) }));
  const loose = list.filter(s => !invs.some(i => d.strDefs?.find(x => x.kind === 'pv' && x.name === s.name)?.inv === i.id));
  if (loose.length) groups.push({ inv: null as any, strs: loose });
  for (const g of groups) {
    const rows = Math.max(1, g.strs.length);
    const hBox = Math.max(16, rows * 7 + 2);
    g.strs.forEach((s, i) => {
      const yy = y + i * 7;
      const col = colorOf(colors, 'pv', s.name).stroke;
      const def = d.strDefs?.find(x => x.kind === 'pv' && x.name === s.name);
      o.push(`<rect x="3.5" y="${n(yy)}" width="38" height="5.5" rx="1" fill="${col}" fill-opacity="0.13" stroke="${col}" stroke-width="0.3"/>`);
      o.push(text(5.5, yy + 3.8, 2.4, `${s.name} · ${s.count} Module`, `fill="${col}" font-weight="bold"`));
      if (g.inv) {
        o.push(`<path d="M41.5 ${n(yy + 2.75)} H70" stroke="${INK}" stroke-width="0.3"/>`);
        o.push(text(44, yy + 2, 1.8, '+ / –', `fill="${MUTED}"`));
        o.push(text(68, yy + 2.3, 2, MPPT_LABEL(def?.mppt ?? 0), `fill="${INK}" text-anchor="end"`));
      }
    });
    if (g.inv) {
      o.push(`<rect x="70" y="${n(y - 1)}" width="52" height="${n(hBox)}" rx="1.5" fill="#FFFFFF" stroke="${INK}" stroke-width="0.4"/>`);
      o.push(text(73, y + 3.5, 2.8, g.inv.name, `font-weight="bold" fill="${INK}"`));
      o.push(text(73, y + 7.5, 2.1, fit(`${g.inv.model.hersteller} ${g.inv.model.modell}`, 2.1, 47), `fill="${INK}"`));
      if (g.inv.serial) o.push(text(73, y + 11, 2.1, fit(`SN ${g.inv.serial}`, 2.1, 47), `fill="${MUTED}"`));
      o.push(`<path d="M122 ${n(y + hBox / 2 - 1)} H140" stroke="${INK}" stroke-width="0.3"/>`);
      o.push(text(124, y + hBox / 2 - 2, 1.9, g.inv.model.phasen === 1 ? 'AC 230 V' : 'AC 400 V', `fill="${MUTED}"`));
      o.push(`<rect x="140" y="${n(y + hBox / 2 - 5)}" width="16" height="8" rx="1" fill="#FFFFFF" stroke="${INK}" stroke-width="0.3"/>`);
      o.push(text(148, y + hBox / 2 + 0.2, 2.2, 'Netz', `fill="${INK}" text-anchor="middle"`));
    } else o.push(text(46, y + 3.8, 2.2, 'ohne Wechselrichter-Zuordnung', `fill="${MUTED}"`));
    y += hBox + 3;
  }
  if (d.optimizer && optimizedModules(d).length) {
    o.push(`<rect x="3.5" y="${n(y)}" width="70" height="6" rx="1" fill="#F1F1F1" stroke="#999999" stroke-width="0.25" stroke-dasharray="1.2,0.8"/>`);
    o.push(text(5.5, y + 4.1, 2.2, `${d.optimizer.hersteller} ${d.optimizer.modell} · CCA + TAP`, `fill="${INK}"`));
    y += 9;
  }
  const h = y + 1;
  return { w: W0, h, svg: `<rect x="0" y="0" width="${W0}" height="${n(h)}" fill="#FFFFFF" stroke="${INK}" stroke-width="0.4"/>` + o.join('') };
}

export function strBox(project: Project, opts: OutputOptions, region: { rX: number; rY: number; rW: number; rH: number }, pos: [number, number] | null, mount?: Mount) {
  const sf = ts(opts).legend / 2.5;
  const c = strBoxContent(project, mount);
  const w = c.w * sf, hh = c.h * sf;
  const p = pos ?? [region.rX + 4, region.rY + 4];
  return {
    x: Math.max(region.rX, Math.min(region.rX + region.rW - w, p[0])),
    y: Math.max(region.rY, Math.min(region.rY + region.rH - hh, p[1])),
    w, h: hh, sf, c,
  };
}

function strBoxSvg(project: Project, opts: OutputOptions, region: { rX: number; rY: number; rW: number; rH: number }, preview: boolean, mount?: Mount) {
  const b = strBox(project, opts, region, opts.str?.box.pos ?? null, mount);
  const o: string[] = [];
  o.push(`<g id="anl-g" transform="translate(${n(b.x)} ${n(b.y)})"${preview ? ' style="cursor:move"' : ''}><g transform="scale(${n(b.sf)})">${b.c.svg}</g>`);
  if (preview) o.push(`<g data-ui="remove-anlage" style="cursor:pointer"><circle cx="${n(b.w)}" cy="0" r="3.6" fill="${INK}"/><path d="M${n(b.w - 1.4)} -1.4 L${n(b.w + 1.4)} 1.4 M${n(b.w + 1.4)} -1.4 L${n(b.w - 1.4)} 1.4" stroke="#FFFFFF" stroke-width="0.6"/></g>`);
  o.push('</g>');
  return o.join('');
}
