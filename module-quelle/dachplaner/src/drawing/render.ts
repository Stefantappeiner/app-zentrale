/** Zeichnung → OpenLayers-Features und Stile. */
import Feature from 'ol/Feature';
import Polygon from 'ol/geom/Polygon';
import LineString from 'ol/geom/LineString';
import Point from 'ol/geom/Point';
import type VectorSource from 'ol/source/Vector';
import type { FeatureLike } from 'ol/Feature';
import { Style, Stroke, Fill, Text, Circle as CircleStyle } from 'ol/style';
import {
  Drawing, ModuleField, XY, fieldModules, singleRing, hatch, numbering, footprint, stickerLayout,
  compass, centroid, stringColors, colorOf, fieldOutline, StringColor, material, openingGeom, moduleString,
  allModules, hasOptimizer, axes, add, mul,
} from './model';

export type ItemType = 'area' | 'line' | 'opening' | 'field' | 'single';
export interface Ref { type: ItemType; id: string }

export interface RenderOptions {
  selected: Ref | null;
  /** Feld, in dem Module gerade an-/abgewählt werden (entfernte Module sichtbar). */
  toggleField: string | null;
  preview: ModuleField | null;
  /** Ausgabemaßstab (1:denom) für Aufkleberfelder und Beschriftung. */
  denom: number;
  /** Auswahlrahmen (Reiter Strings). */
  box?: XY[] | null;
  /** Verlauf der Nummerierung je String zeigen (Reiter Strings). */
  paths?: boolean;
  /** Zeichen „mit / ohne Optimierer“ an jedem PV-Modul (Reiter Optimierung). */
  optMarks?: boolean;
}

const INK = '#1C2321', ACCENT = '#D90745';
/** Module ohne String: grau, gestrichelt. */
const NO_STRING: StringColor = { stroke: '#8A918C', fill: '#EDEDEA' };
const COLORS = {
  pv: { fill: 'rgba(227,238,251,0.92)', stroke: '#2F6FD0', sel: '#123F85' },
  sol: { fill: 'rgba(252,233,231,0.92)', stroke: '#C8372D', sel: '#7A1A13' },
};

function feat(geom: Polygon | LineString | Point, props: Record<string, unknown>) {
  const f = new Feature(geom);
  f.setProperties(props, true);
  return f;
}

const isSel = (o: RenderOptions, type: ItemType, id: string) => o.selected?.type === type && o.selected.id === id;

function moduleFeatures(out: Feature[], ring: XY[], center: XY, fall: number, size: { su: number; sv: number }, kind: string, ref: Ref, key: string,
  label: string | undefined, sel: boolean, o: RenderOptions, preview = false, color?: StringColor) {
  out.push(feat(new Polygon([ring]), { role: 'module', kind, ref, key, sel, preview, color }));
  if (preview) return;
  // Aufkleberfeld 2 × 2 cm im Ausgabemaßstab, Nummer im freien Streifen
  const st = stickerLayout(center, fall, size.su, size.sv, o.denom);
  out.push(feat(new Polygon([st.ring]), { role: 'sticker', ref, key }));
  if (label) out.push(feat(new Point(st.label), { role: 'label', text: label, ref, key, denom: o.denom }));
}

export function renderDrawing(source: VectorSource, d: Drawing, o: RenderOptions) {
  const out: Feature[] = [];
  const labels = numbering(d);
  const colors = stringColors(d);

  for (const a of d.areas) {
    const sel = isSel(o, 'area', a.id);
    const mat = material(a.material);
    out.push(feat(new Polygon([a.ring]), {
      role: 'area', ref: { type: 'area', id: a.id }, sel, mat: mat.id === 'none' ? null : mat, carport: (a.type ?? 'haus') !== 'haus',
      text: `${a.locked ? '🔒 ' : ''}${a.name} · ${Math.round(a.slope)}° · ${compass(a.fall).split(' ')[0]}`,
    }));
    for (const seg of hatch(a)) out.push(feat(new LineString(seg), { role: 'hatch', line: mat.id === 'none' ? null : mat.line }));
    if (sel) out.push(feat(new Point(centroid(a.ring)), { role: 'fallArrow', fall: a.fall }));
  }
  for (const l of d.lines) out.push(feat(new LineString(l.coords), { role: 'line', ref: { type: 'line', id: l.id }, sel: isSel(o, 'line', l.id) }));

  for (const fd of d.fields) {
    const ref: Ref = { type: 'field', id: fd.id };
    const sel = isSel(o, 'field', fd.id);
    const mods = fieldModules(fd);
    const strs = new Set(mods.filter(m => !m.removed).map(m => moduleString(d, m.key, fd.string)));
    const only = strs.size === 1 ? [...strs][0] : null;
    out.push(feat(new Polygon([fieldOutline(fd)]), { role: 'fieldOutline', ref, color: only ? colorOf(colors, fd.kind, only) : NO_STRING, sel }));
    for (const m of mods) {
      if (m.removed) {
        if (o.toggleField === fd.id) out.push(feat(new Polygon([m.ring]), { role: 'removed', ref, key: m.key }));
        continue;
      }
      const sn = moduleString(d, m.key, fd.string);
      moduleFeatures(out, m.ring, m.center, fd.fall, footprint(fd, fd.slope), fd.kind, ref, m.key, labels.get(m.key), sel, o, false, sn ? colorOf(colors, fd.kind, sn) : NO_STRING);
    }
  }
  for (const s of d.singles) {
    const ring = singleRing(s);
    moduleFeatures(out, ring, s.center, s.fall, footprint(s, s.slope), s.kind, { type: 'single', id: s.id }, s.id, labels.get(s.id), isSel(o, 'single', s.id), o, false, moduleString(d, s.id, s.string) ? colorOf(colors, s.kind, moduleString(d, s.id, s.string)) : NO_STRING);
  }
  if (o.preview) for (const m of fieldModules(o.preview)) {
    moduleFeatures(out, m.ring, m.center, o.preview.fall, footprint(o.preview, o.preview.slope), o.preview.kind, { type: 'field', id: '_preview' }, m.key, undefined, false, o, true);
  }
  for (const op of d.openings) {
    const sel = isSel(o, 'opening', op.id);
    out.push(feat(new Polygon([op.ring]), { role: 'opening', ref: { type: 'opening', id: op.id }, sel }));
    if (sel) {
      // runder Drehgriff oberhalb des Kamins
      const g = openingGeom(op.ring);
      const n: XY = [-Math.sin(g.angle), Math.cos(g.angle)];
      const top: XY = [g.center[0] + n[0] * g.l / 2, g.center[1] + n[1] * g.l / 2];
      const hp: XY = [g.center[0] + n[0] * (g.l / 2 + 0.5), g.center[1] + n[1] * (g.l / 2 + 0.5)];
      out.push(feat(new LineString([top, hp]), { role: 'rotLine' }));
      out.push(feat(new Point(hp), { role: 'rotHandle', ref: { type: 'opening', id: op.id } }));
    }
  }

  if (o.paths) {
    const groups = new Map<string, { c: XY; l: string }[]>();
    for (const m of allModules(d)) {
      if (!m.string) continue;
      const k = `${m.kind}|${m.string}`;
      (groups.get(k) ?? groups.set(k, []).get(k)!).push({ c: m.center, l: labels.get(m.key) ?? '' });
    }
    for (const [k, list] of groups) {
      if (list.length < 2) continue;
      list.sort((a, b) => a.l.localeCompare(b.l, 'de', { numeric: true }));
      const [kind, name] = k.split('|');
      out.push(feat(new LineString(list.map(x => x.c)), { role: 'strPath', color: colorOf(colors, kind as 'pv', name).stroke }));
    }
  }
  if (o.optMarks) {
    const mark = (ring: XY[], fall: number, key: string, kind: string, ref: Ref) => {
      if (kind !== 'pv') return;
      const { f, u } = axes(fall);
      const p = add(ring[2], add(mul(u, -0.2), mul(f, -0.12)));
      out.push(feat(new Point(p), { role: 'optMark', on: hasOptimizer(d, key, 'pv'), key, ref }));
    };
    for (const fd of d.fields) for (const m of fieldModules(fd)) if (!m.removed) mark(m.ring, fd.fall, m.key, fd.kind, { type: 'field', id: fd.id });
    for (const sg of d.singles) mark(singleRing(sg), sg.fall, sg.id, sg.kind, { type: 'single', id: sg.id });
  }
  if (o.box) out.push(feat(new Polygon([o.box]), { role: 'box' }));
  source.clear(true);
  source.addFeatures(out);
}

// ---------- Stile ----------

const S = {
  hatch: new Style({ stroke: new Stroke({ color: '#9AA19C', width: 0.6 }), zIndex: 1.5 }),
  line: new Style({ stroke: new Stroke({ color: INK, width: 1.6 }), zIndex: 3 }),
  lineSel: new Style({ stroke: new Stroke({ color: ACCENT, width: 3.5 }), zIndex: 3 }),
  opening: new Style({ stroke: new Stroke({ color: INK, width: 1.2 }), fill: new Fill({ color: '#FFFFFF' }), zIndex: 6 }),
  openingSel: new Style({ stroke: new Stroke({ color: ACCENT, width: 3 }), fill: new Fill({ color: '#FFFFFF' }), zIndex: 6 }),
  removed: new Style({ stroke: new Stroke({ color: '#5B6460', width: 1, lineDash: [4, 4] }), fill: new Fill({ color: 'rgba(255,255,255,0.35)' }), zIndex: 4 }),
  box: new Style({ zIndex: 11, stroke: new Stroke({ color: ACCENT, width: 1.5, lineDash: [6, 4] }), fill: new Fill({ color: 'rgba(217,7,69,0.06)' }) }),
  rotLine: new Style({ stroke: new Stroke({ color: ACCENT, width: 1.5 }), zIndex: 9 }),
  rotHandle: new Style({ zIndex: 10, image: new CircleStyle({ radius: 7, fill: new Fill({ color: '#FFFFFF' }), stroke: new Stroke({ color: ACCENT, width: 2.5 }) }) }),
  sticker: new Style({ stroke: new Stroke({ color: '#3A4350', width: 1, lineDash: [4, 3] }), zIndex: 5 }),
};
const moduleStyles: Record<string, Style> = {};
for (const k of ['pv', 'sol'] as const) {
  const c = COLORS[k];
  moduleStyles[k] = new Style({ fill: new Fill({ color: c.fill }), stroke: new Stroke({ color: c.stroke, width: 1 }), zIndex: 4 });
  moduleStyles[k + 'Sel'] = new Style({ fill: new Fill({ color: c.fill }), stroke: new Stroke({ color: c.sel, width: 2.5 }), zIndex: 4 });
  moduleStyles[k + 'Preview'] = new Style({ fill: new Fill({ color: c.fill.replace('0.92', '0.5') }), stroke: new Stroke({ color: c.stroke, width: 1, lineDash: [3, 3] }), zIndex: 7 });
}

function hexA(hex: string, a: number) {
  const v = parseInt(hex.slice(1), 16);
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`;
}

const styleCache = new Map<string, Style>();
function cached(key: string, make: () => Style) {
  let st = styleCache.get(key);
  if (!st) { st = make(); styleCache.set(key, st); }
  return st;
}

export function drawingStyle(f: FeatureLike, res: number): Style | Style[] | undefined {
  const role = f.get('role');
  switch (role) {
    case 'hatch': { const l = f.get('line'); return l ? cached(`h${l}`, () => new Style({ stroke: new Stroke({ color: l, width: 0.8 }), zIndex: 1.5 })) : S.hatch; }
    case 'line': return f.get('sel') ? S.lineSel : S.line;
    case 'opening': return f.get('sel') ? S.openingSel : S.opening;
    case 'removed': return S.removed;
    case 'sticker': return res < 0.25 ? S.sticker : undefined;
    case 'module': {
      const k = f.get('kind');
      const c = f.get('color') as StringColor | undefined;
      if (f.get('preview') || !c) return moduleStyles[k + (f.get('preview') ? 'Preview' : f.get('sel') ? 'Sel' : '')];
      return cached(`m${c.stroke}${c.fill}${f.get('sel') ? 's' : ''}`, () => new Style({ zIndex: 4, fill: new Fill({ color: c.fill }), stroke: new Stroke({ color: c.stroke, width: f.get('sel') ? 2 : 1, lineDash: c === NO_STRING || c.fill === NO_STRING.fill ? [4, 3] : undefined }) }));
    }
    case 'fieldOutline': {
      const c = f.get('color') as StringColor;
      return cached(`o${c.stroke}${f.get('sel') ? 's' : ''}`, () => new Style({ zIndex: 4.5, stroke: new Stroke({ color: c.stroke, width: f.get('sel') ? 3.5 : 2 }) }));
    }
    case 'label': {
      const px = ((2.2 / 1000) * f.get('denom')) / res;
      if (px < 7) return undefined;
      return new Style({ zIndex: 5, text: new Text({ text: f.get('text'), font: `${Math.min(px, 22).toFixed(1)}px Inter, Segoe UI, sans-serif`, fill: new Fill({ color: '#3A4350' }) }) });
    }
    case 'optMark': {
      const on = f.get('on');
      return cached(`om${on}`, () => new Style({ zIndex: 9, text: new Text({
        text: on ? 'OPT' : '   ', font: '700 9px Inter, Segoe UI, sans-serif', fill: new Fill({ color: '#FFFFFF' }),
        backgroundFill: on ? new Fill({ color: '#111111' }) : new Fill({ color: 'rgba(255,255,255,0.7)' }),
        backgroundStroke: on ? undefined : new Stroke({ color: '#8A918C', width: 1, lineDash: [2, 2] }),
        padding: [2, 3, 1, 3],
      }) }));
    }
    case 'strPath': {
      const c = f.get('color');
      return cached(`p${c}`, () => new Style({ zIndex: 8.5, stroke: new Stroke({ color: c, width: 2, lineDash: [6, 4] }) }));
    }
    case 'area': {
      const sel = f.get('sel');
      return new Style({
        zIndex: 1,
        stroke: new Stroke({ color: sel ? ACCENT : INK, width: sel ? 3 : 1.6, lineDash: f.get('carport') ? [10, 6] : undefined }),
        fill: new Fill({ color: f.get('mat') ? hexA(f.get('mat').fill, 0.6) : 'rgba(255,255,255,0.01)' }),
        text: res < 0.6 ? new Text({
          text: f.get('text'), font: '12px Inter, Segoe UI, sans-serif', fill: new Fill({ color: INK }),
          stroke: new Stroke({ color: 'rgba(255,255,255,0.9)', width: 3 }), overflow: true,
        }) : undefined,
      });
    }
    case 'box': return S.box;
    case 'rotLine': return S.rotLine;
    case 'rotHandle': return S.rotHandle;
    case 'fallArrow':
      return new Style({ zIndex: 8, text: new Text({
        text: '➜', font: '28px sans-serif', rotation: -f.get('fall'), fill: new Fill({ color: ACCENT }),
        stroke: new Stroke({ color: '#FFFFFF', width: 3 }), offsetY: 22,
      }) });
  }
  return undefined;
}
