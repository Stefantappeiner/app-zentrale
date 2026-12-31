/**
 * Seriennummern aus Fotos: beklebten Plan auch ohne Passmarken auswerten.
 * Die Optimierer-QR-Codes werden gelesen und über ihre Anordnung den Modulen des Plans zugeordnet,
 * dazu gibt es je Modul einen aufgerichteten Ausschnitt (für die handgeschriebene Nummer).
 * Codes auf den Typenschildern der Module dienen der Gegenkontrolle. Alles läuft am PC.
 */
import { Project } from '../types';
import { allModules, fieldModules, footprint, outputScale, singleRing, stickerLayout, XY } from '../drawing/model';
import { defaultOutput, prepare } from '../output/sheet';
import { homography, apply, readCodes, loadImage } from './reader';

export interface PlanCell { key: string; group: string; x: number; y: number; box: [number, number, number, number]; st: [number, number, number, number] }
export interface CodeHit { text: string; x: number; y: number; rx: number; ry: number }
export interface PlanPhoto { name: string; codes: Map<string, string>; crops: Map<string, string>; left: number }

/** Optimierer-Nummer von Tigo, z. B. 4-A1B2C3T. */
export const isTigo = (t: string) => /^\d-[0-9A-F]{5,8}[A-Z]$/i.test(t.trim());
export const norm = (t: string) => t.toUpperCase().replace(/[^0-9A-Z]/g, '');

/** Seriennummer aus dem Code am Typenschild; viele Hersteller hängen eine Internetadresse an („X123456789 HTTPS://…“). */
export const serialOf = (t: string) => t.trim().split(/\s+/).find(x => /^[A-Z0-9-]{8,24}$/i.test(x) && /\d{5}/.test(x)) ?? '';

/** Module in Blattlage (x nach rechts, y nach unten, Meter), mit Aufkleberfeld. */
export function planCells(project: Project): PlanCell[] {
  const { d } = prepare(project, { ...defaultOutput(), ...project.output });
  const denom = project.output?.denom ?? outputScale(d)?.denom ?? 50;
  const out: PlanCell[] = [];
  const bb = (r: XY[]): [number, number, number, number] => { const X = r.map(p => p[0]), Y = r.map(p => -p[1]); return [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)]; };
  const add = (key: string, group: string, ring: XY[], c: XY, fall: number, s: { su: number; sv: number }) => {
    const st = bb(stickerLayout(c, fall, s.su, s.sv, denom).ring);
    out.push({ key, group, x: (st[0] + st[2]) / 2, y: (st[1] + st[3]) / 2, box: bb(ring), st });
  };
  for (const fd of d.fields) for (const m of fieldModules(fd)) if (!m.removed) add(m.key, fd.id, m.ring, m.center, fd.fall, footprint(fd, fd.slope));
  for (const s of d.singles) add(s.id, 'einzeln', singleRing(s), s.center, s.fall, footprint(s, s.slope));
  return out;
}

type P2 = [number, number];
/** Codes und Modulfelder zur Deckung bringen. Liefert Plan→Foto und die Zuordnung. */
export function matchPlan(hits: CodeHit[], cells: PlanCell[], half = false): { H: number[]; map: Map<string, CodeHit>; rot: number } | null {
  if (hits.length < 4) return null;
  // Leserichtung der Aufkleber zeigt, wo am Foto rechts ist
  let sx = 0, sy = 0; for (const c of hits) { const l = Math.hypot(c.rx, c.ry) || 1; sx += c.rx / l; sy += c.ry / l; }
  const rot = Math.atan2(sy, sx) + (half ? Math.PI : 0), co = Math.cos(-rot), si = Math.sin(-rot);
  const Q = hits.map(c => [c.x * co - c.y * si, c.x * si + c.y * co] as P2);
  const groups = new Map<string, PlanCell[]>(); for (const c of cells) (groups.get(c.group) ?? groups.set(c.group, []).get(c.group)!).push(c);
  const sets = [cells, ...(groups.size > 1 ? groups.values() : [])].filter(s => s.length >= 4);
  const ext = (p: P2[]) => { const f = [(q: P2) => -q[0] - q[1], (q: P2) => q[0] - q[1], (q: P2) => q[0] + q[1], (q: P2) => q[1] - q[0]]; return f.map(g => p.reduce((a, b) => (g(b) > g(a) ? b : a))); };
  const box = (p: P2[]) => { const X = p.map(q => q[0]), Y = p.map(q => q[1]); const a = Math.min(...X), b = Math.max(...X), c = Math.min(...Y), d = Math.max(...Y); return [[a, c], [b, c], [b, d], [a, d]] as P2[]; };
  let best: { score: number; H: number[]; map: Map<string, CodeHit> } | null = null;
  for (const S of sets) {
    const pp = S.map(c => [c.x, c.y] as P2);
    const w = Math.min(...S.map(c => Math.min(c.box[2] - c.box[0], c.box[3] - c.box[1])));
    for (const kind of [ext, box]) {
      let H = homography(kind(pp), kind(Q));
      for (let it = 0; it < 12 && H; it++) {
        const pred = pp.map(p => apply(H!, p[0], p[1]));
        const pairs: [number, number, number][] = [];
        pred.forEach((p, i) => {
          const e = apply(H!, pp[i][0] + w, pp[i][1]), unit = Math.hypot(e[0] - p[0], e[1] - p[1]) || 1;
          Q.forEach((q, j) => { const r = Math.hypot(q[0] - p[0], q[1] - p[1]) / unit; if (r < 0.45) pairs.push([r, i, j]); });
        });
        pairs.sort((a, b) => a[0] - b[0]);
        const ui = new Set<number>(), uj = new Set<number>(), use = pairs.filter(([, i, j]) => !ui.has(i) && !uj.has(j) && !!ui.add(i) && !!uj.add(j));
        if (use.length < 4) break;
        const err = use.reduce((a, x) => a + x[0], 0) / use.length;
        const score = use.length - 0.6 * (S.length - use.length) - 0.8 * (Q.length - use.length) - err * 8;
        if (!best || score > best.score) {
          // zurück in Fotokoordinaten drehen
          const c2 = Math.cos(rot), s2 = Math.sin(rot), h = H;
          const F = [c2 * h[0] - s2 * h[3], c2 * h[1] - s2 * h[4], c2 * h[2] - s2 * h[5], s2 * h[0] + c2 * h[3], s2 * h[1] + c2 * h[4], s2 * h[2] + c2 * h[5], h[6], h[7], h[8]];
          best = { score, H: F, map: new Map(use.map(([, i, j]) => [S[i].key, hits[j]])) };
        }
        H = homography(use.map(([, i]) => pp[i]), use.map(([, , j]) => Q[j]));
      }
    }
  }
  return best && best.map.size >= hits.length * 0.8 ? { ...best, rot } : null;
}

/** Bild (oder PDF-Seite) in Kacheln lesen, damit auch kleine Codes am Gesamtfoto erkannt werden. */
export async function scan(cv: HTMLCanvasElement, onStep: (t: string) => void): Promise<CodeHit[]> {
  const out = new Map<string, CodeHit>();
  const take = async (x: number, y: number, w: number, h: number, k: number) => {
    const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
    const g = c.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'high'; g.drawImage(cv, x, y, w, h, 0, 0, c.width, c.height);
    for (const r of await readCodes(g.getImageData(0, 0, c.width, c.height))) {
      const p = r.position, t = r.text.trim(); if (!t || out.has(t)) continue;
      out.set(t, { text: t, x: x + (p.topLeft.x + p.topRight.x + p.bottomRight.x + p.bottomLeft.x) / 4 / k, y: y + (p.topLeft.y + p.topRight.y + p.bottomRight.y + p.bottomLeft.y) / 4 / k, rx: p.topRight.x - p.topLeft.x, ry: p.topRight.y - p.topLeft.y });
    }
  };
  await take(0, 0, cv.width, cv.height, Math.min(1, 4200 / Math.max(cv.width, cv.height)));
  const T = 1000, n = Math.ceil(cv.width / 800) * Math.ceil(cv.height / 800); let i = 0;
  for (let y = 0; y < cv.height; y += 800) for (let x = 0; x < cv.width; x += 800) { onStep(`Codes suchen … ${++i}/${n}`); await take(x, y, Math.min(T, cv.width - x), Math.min(T, cv.height - y), 2); }
  return [...out.values()];
}

/** Ausschnitt eines Moduls neben dem Aufkleber, so gedreht wie am gedruckten Plan. */
function cropCell(cv: HTMLCanvasElement, H: number[], c: PlanCell): string {
  const [x0, y0, x1, y1] = c.box, w = x1 - x0, h = y1 - y0;
  // Streifen auf der größeren freien Seite des Aufklebers
  const free = [[c.st[1] - y0, 'o'], [y1 - c.st[3], 'u'], [c.st[0] - x0, 'l'], [x1 - c.st[2], 'r']].sort((a, b) => (b[0] as number) - (a[0] as number))[0][1];
  const r = free === 'o' ? [x0 - w * .1, y0 + h * .05, x1 + w * .16, c.st[1] + h * .17] : free === 'u' ? [x0 - w * .1, c.st[3] - h * .08, x1 + w * .16, y1] : free === 'l' ? [x0, y0, c.st[0], y1] : [c.st[2], y0, x1, y1];
  const a = apply(H, r[0], r[1]), b = apply(H, r[2], r[1]), d = apply(H, r[0], r[3]);
  const W = 460, k = W / (r[2] - r[0]), HH = Math.round((r[3] - r[1]) * k);
  const o = document.createElement('canvas'); o.width = W; o.height = HH;
  const g = o.getContext('2d')!; g.imageSmoothingQuality = 'high';
  // Foto → Ausschnitt (affin, für ein einzelnes Modul genau genug)
  const m = new DOMMatrix([(b[0] - a[0]) / W, (b[1] - a[1]) / W, (d[0] - a[0]) / HH, (d[1] - a[1]) / HH, a[0], a[1]]).inverse();
  g.setTransform(m); g.drawImage(cv, 0, 0);
  return o.toDataURL('image/jpeg', 0.85);
}

/** Foto auswerten: beklebter Plan (Optimierer) oder Strichcodes von Modulen. */
export async function analyze(cv: HTMLCanvasElement, name: string, cells: PlanCell[], onStep: (t: string) => void): Promise<{ plan?: PlanPhoto; serials: string[]; error?: string }> {
  const all = await scan(cv, onStep);
  const opt = all.filter(c => isTigo(c.text)), rest = all.filter(c => !isTigo(c.text) && !/^PV\|/.test(c.text)).map(c => serialOf(c.text)).filter((s, i, a) => s && a.indexOf(s) === i);
  if (opt.length < 4) return { serials: rest, error: rest.length ? undefined : opt.length ? 'Zu wenige Optimierer-Codes für die Zuordnung (mindestens 4)' : 'Kein Code lesbar' };
  onStep('Codes den Modulen zuordnen …');
  const m = matchPlan(opt, cells);
  if (!m) return { serials: rest, error: `${opt.length} Codes gelesen, aber die Anordnung passt nicht zum Plan. Bitte eine ganze Dachfläche oder den ganzen Plan fotografieren.` };
  const crops = new Map<string, string>(), by = new Map(cells.map(c => [c.key, c]));
  for (const k of m.map.keys()) crops.set(k, cropCell(cv, m.H, by.get(k)!));
  return { plan: { name, codes: new Map([...m.map].map(([k, c]) => [k, c.text.trim()])), crops, left: opt.length - m.map.size }, serials: rest };
}

/** Datei öffnen: Foto (auch HEIC) oder PDF mit Fotos je Seite. */
export async function* pages(f: File): AsyncGenerator<{ cv: HTMLCanvasElement; name: string }> {
  if (!/\.pdf$/i.test(f.name)) { yield { cv: await loadImage(f), name: f.name }; return; }
  const { openPdf } = await import('../pdfText');
  const pdf = await openPdf(new Uint8Array(await f.arrayBuffer()));
  for (let i = 1; i <= Math.min(pdf.numPages, 200); i++) {
    const pg = await pdf.getPage(i), v1 = pg.getViewport({ scale: 1 }), L = Math.max(v1.width, v1.height);
    const vp = pg.getViewport({ scale: L > 2500 ? Math.min(1, 6000 / L) : 3500 / L });
    const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
    await pg.render({ canvas: cv, canvasContext: cv.getContext('2d')!, viewport: vp }).promise;
    yield { cv, name: `${f.name}, Seite ${i}` };
  }
}

/** Unterschiedliche Zeichen (Levenshtein), für Vorschläge bei der Gegenkontrolle. */
export function dist(a: string, b: string): number {
  let v = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const w = [i]; for (let j = 1; j <= b.length; j++) w[j] = Math.min(v[j] + 1, w[j - 1] + 1, v[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); v = w; }
  return v[b.length];
}
/** Modul, bei dem diese Nummer schon eingetragen ist. */
export function findSerial(code: string, serials: Record<string, string>): string | undefined {
  const c = norm(code);
  return Object.entries(serials).find(([, s]) => { const n = norm(s); return n.length >= 6 && (c === n || (c.length > n.length && c.includes(n))); })?.[0];
}
/** Module mit ähnlicher, noch nicht bestätigter Nummer (höchstens drei, ähnlichste zuerst, „bitte prüfen“ bevorzugt). */
export function similarSerials(code: string, serials: Record<string, string>, ok: Record<string, string>, note: Record<string, string>): string[] {
  return Object.entries(serials).filter(([k, s]) => ok[k] !== s).map(([k, s]) => ({ k, d: dist(norm(code), norm(s)) - (note[k] ? 0.5 : 0) })).filter(x => x.d <= 2).sort((a, b) => a.d - b.d).slice(0, 3).map(x => x.k);
}
export const allKeys = (p: Project) => allModules(p.drawing).filter(m => m.kind === 'pv').map(m => m.key);
