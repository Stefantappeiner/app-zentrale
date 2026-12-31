/** Titelblatt und Inhaltsverzeichnis (A4 hoch) sowie Links und Lesezeichen im fertigen PDF. */
import type { Project, Settings } from '../types';
import type { OverviewData } from './sheet';
import { fmtKwp, anlageRows } from './sheet';
import { fieldModules, singleRing, fieldOutline, stringColors, colorOf, XY, moduleCount } from '../drawing/model';
import { kwp } from '../checks';

const RED = '#D90745', INK = '#111111', MUTED = '#5B6460';
const n = (v: number) => (Math.round(v * 100) / 100).toString();
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const text = (x: number, y: number, size: number, s: string, attrs = '') =>
  `<text x="${n(x)}" y="${n(y)}" font-family="Helvetica, Arial, sans-serif" font-size="${n(size)}" ${attrs}>${esc(s)}</text>`;
const fit = (s: string, size: number, w: number) => { const max = Math.floor(w / (size * 0.52)); return s.length > max ? s.slice(0, Math.max(1, max - 1)) + '…' : s; };
const W = 210, H = 297;
const wrapSvg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}"><rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>${body}</svg>`;

export function coverSheet(project: Project, settings: Settings, logo: string | undefined, ov: OverviewData | undefined, datum: string): string {
  const o: string[] = [];
  const d = project.drawing;
  o.push(`<rect x="0" y="0" width="${W}" height="6" fill="${RED}"/>`);
  if (logo) o.push(`<image x="20" y="18" width="70" height="18" preserveAspectRatio="xMinYMid meet" href="${logo}"/>`);
  // Alle Firmendaten oben rechts
  const firm: [string, boolean][] = [];
  if (settings.firma) firm.push([settings.firma, true]);
  for (const l of (settings.adresse ?? '').split(/\n/).map(x => x.trim()).filter(Boolean)) firm.push([l, false]);
  if (settings.telefon) firm.push([`Tel. ${settings.telefon}`, false]);
  if (settings.email) firm.push([settings.email, false]);
  if (settings.mwst) firm.push([`MwSt.-Nr. ${settings.mwst}`, false]);
  firm.slice(0, 8).forEach(([l, b], i) => o.push(text(W - 20, 20 + i * 4.4, b ? 3.6 : 3.1, fit(l, 3.1, 90), `fill="${b ? INK : MUTED}" text-anchor="end"${b ? ' font-weight="bold"' : ''}`)));
  o.push(text(20, 74, 5, 'PROJEKTDOKUMENTATION', `fill="${RED}" font-weight="bold" letter-spacing="0.6"`));
  o.push(text(20, 88, 11, fit(project.name, 11, W - 40), `fill="${INK}" font-weight="bold"`));
  o.push(text(20, 98, 5, fit([project.bauherr, project.gemeinde].filter(Boolean).join(' · '), 5, W - 40), `fill="${MUTED}"`));

  // Übersicht: Orthofoto mit Dachflügeln und Modulen
  const bx = 20, by = 110, bw = 170, bh = 92;
  o.push(`<defs><clipPath id="cv-clip"><rect x="${bx}" y="${by}" width="${bw}" height="${bh}"/></clipPath></defs><g clip-path="url(#cv-clip)">`);
  const pts: XY[] = [...d.areas.flatMap(a => a.ring), ...d.fields.flatMap(f => fieldOutline(f))];
  // Ausschnitt eng um die Zeichnung (mit Rand); das Orthofoto wird passend dazu gelegt und beschnitten
  let ext: [number, number, number, number] | null = null;
  if (pts.length) {
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const w0 = Math.max(...xs) - Math.min(...xs), h0 = Math.max(...ys) - Math.min(...ys);
    const m = Math.max(6, Math.max(w0, h0) * 0.35);
    ext = [Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) + m, Math.max(...ys) + m];
  } else if (ov) ext = ov.ext;
  if (ext) {
    const [x0, y0, x1, y1] = ext;
    const k = Math.min(bw / (x1 - x0), bh / (y1 - y0)); // ganze Zeichnung sichtbar
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const T = (p: XY) => [bx + bw / 2 + (p[0] - cx) * k, by + bh / 2 - (p[1] - cy) * k];
    const P = (r: XY[]) => r.map(p => T(p).map(n).join(',')).join(' ');
    if (ov?.image) {
      const [a0, b0] = T([ov.ext[0], ov.ext[3]]), [a1, b1] = T([ov.ext[2], ov.ext[1]]);
      o.push(`<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="#DADDD8"/>`);
      o.push(`<image x="${n(a0)}" y="${n(b0)}" width="${n(a1 - a0)}" height="${n(b1 - b0)}" preserveAspectRatio="none" href="${ov.image}"/>`);
    }
    else o.push(`<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="#E9ECE6"/>`);
    const line = ov?.image ? '#FFFFFF' : INK;
    for (const a of d.areas) o.push(`<polygon points="${P(a.ring)}" fill="${ov?.image ? 'none' : '#F3DDD3'}" stroke="${line}" stroke-width="0.5"${(a.type ?? 'haus') !== 'haus' ? ' stroke-dasharray="2,1"' : ''}/>`);
    const cols = stringColors(d);
    for (const fd of d.fields) for (const m of fieldModules(fd)) if (!m.removed) o.push(`<polygon points="${P(m.ring)}" fill="#FFFFFF" fill-opacity="${ov?.image ? 0.65 : 1}" stroke="${colorOf(cols, fd.kind, fd.string).stroke}" stroke-width="0.25"/>`);
    for (const sm of d.singles) o.push(`<polygon points="${P(singleRing(sm))}" fill="#FFFFFF" fill-opacity="0.65" stroke="${colorOf(cols, sm.kind, sm.string).stroke}" stroke-width="0.25"/>`);
  } else o.push(`<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="#E9ECE6"/>`);
  o.push('</g>');
  o.push(`<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="none" stroke="${INK}" stroke-width="0.3"/>`);

  // Eckdaten (zweispaltig)
  const m = moduleCount(d);
  const kw = kwp(d, m.pv);
  const left: [string, string, boolean?][] = [];
  if (kw !== null) left.push(['Anlagenleistung', fmtKwp(kw), true]);
  for (const r of anlageRows(project)) if (!['Leistung PV', 'Strings', 'Modultyp', ''].includes(r[0])) left.push([r[0], r[1]]);
  const right: [string, string][] = [
    ['Gemeinde / KG', [project.gemeinde, project.kg].filter(Boolean).join(' · ')],
    ['Parzelle', project.parcels.map(p => p.label).join(', ') || project.parzelle],
    ['Datum', datum],
  ].filter(r => r[1]) as [string, string][];
  let y = by + bh + 12;
  o.push(`<line x1="20" y1="${n(y - 6)}" x2="${W - 20}" y2="${n(y - 6)}" stroke="${INK}" stroke-width="0.3"/>`);
  const rows = Math.max(left.length, right.length);
  for (let i = 0; i < Math.min(rows, 9); i++) {
    const l = left[i], r = right[i];
    if (l) { o.push(text(20, y, 3.3, l[0], `fill="${MUTED}"`)); o.push(text(58, y, 3.4, fit(l[1], 3.4, 50), `fill="${INK}"${l[2] ? ' font-weight="bold"' : ''}`)); }
    if (r) { o.push(text(115, y, 3.3, r[0], `fill="${MUTED}"`)); o.push(text(145, y, 3.4, fit(r[1], 3.4, 45), `fill="${INK}"`)); }
    y += 7.5;
  }
  o.push(`<line x1="20" y1="${n(y - 3)}" x2="${W - 20}" y2="${n(y - 3)}" stroke="${INK}" stroke-width="0.3"/>`);
  o.push(text(20, H - 17, 2.8, [settings.firma].filter(Boolean).join(''), `fill="${MUTED}"`));
  o.push(text(W - 20, H - 17, 2.8, 'Seite 1', `fill="${MUTED}" text-anchor="end"`));
  return wrapSvg(o.join(''));
}

export interface TocEntry { nr: string; title: string; page: number; level: 0 | 1 }
/** Klickflächen im Inhaltsverzeichnis (mm, von oben). */
export interface TocLink { page: number; x: number; y: number; w: number; h: number }

export function tocSheet(project: Project, logo: string | undefined, entries: TocEntry[], ownPage: number): { svg: string; links: TocLink[] } {
  const o: string[] = [];
  const links: TocLink[] = [];
  o.push(`<rect x="0" y="0" width="${W}" height="6" fill="${RED}"/>`);
  if (logo) o.push(`<image x="20" y="16" width="52" height="13" preserveAspectRatio="xMinYMid meet" href="${logo}"/>`);
  o.push(text(20, 50, 8, 'Inhalt', `fill="${INK}" font-weight="bold"`));
  // Zeilenhöhe passt sich an, damit alles auf eine Seite passt
  const avail = H - 40 - 66;
  const lh = Math.min(8, Math.max(4.2, avail / Math.max(1, entries.length)));
  const sc = lh / 8;
  let y = 66;
  for (const e of entries) {
    const sub = e.level === 1;
    const x = sub ? 30 : 20;
    const fs = (sub ? 3.4 : 4) * Math.max(0.8, sc);
    const label = `${e.nr}  ${e.title}`;
    const tw = Math.min(150, label.length * fs * 0.5);
    o.push(text(x, y, fs, fit(label, fs, 150 - (x - 20)), `fill="${INK}"${sub ? '' : ' font-weight="bold"'}`));
    o.push(`<line x1="${n(x + tw + 2)}" y1="${n(y)}" x2="${W - 28}" y2="${n(y)}" stroke="#B9BEB8" stroke-width="0.3" stroke-dasharray="0.6,1.2"/>`);
    o.push(text(W - 20, y, fs, String(e.page), `fill="${RED}" text-anchor="end"`));
    links.push({ page: e.page, x: x - 1, y: y - fs - 1, w: W - 20 - x + 2, h: fs + 2.4 });
    y += lh;
  }
  o.push(text(20, H - 17, 2.8, project.name, `fill="${MUTED}"`));
  o.push(text(W - 20, H - 17, 2.8, `Seite ${ownPage}`, `fill="${MUTED}" text-anchor="end"`));
  return { svg: wrapSvg(o.join('')), links };
}

/** Links im Inhaltsverzeichnis und Lesezeichen (Gliederung) ins PDF schreiben. */
export async function addTocLinks(bytes: Uint8Array, tocIndex: number, links: TocLink[], entries: TocEntry[]): Promise<Uint8Array> {
  const { PDFDocument, PDFName, PDFHexString, PDFNumber } = await import('pdf-lib');
  const doc = await PDFDocument.load(bytes);
  const pages = doc.getPages();
  const ctx = doc.context;
  const mm = 72 / 25.4;
  const dest = (page: number) => { const p = pages[Math.min(pages.length, Math.max(1, page)) - 1]; return ctx.obj([p.ref, PDFName.of('Fit')]); };
  if (tocIndex >= 0 && pages[tocIndex]) {
    const toc = pages[tocIndex];
    const ph = toc.getHeight();
    const k = toc.getWidth() / (W * mm); // falls die Seite skaliert wurde
    const annots = links.map(l => ctx.register(ctx.obj({
      Type: 'Annot', Subtype: 'Link', Border: [0, 0, 0],
      Rect: [l.x * mm * k, ph - (l.y + l.h) * mm * k, (l.x + l.w) * mm * k, ph - l.y * mm * k],
      Dest: dest(l.page),
    })));
    toc.node.set(PDFName.of('Annots'), ctx.obj(annots));
  }
  // Lesezeichen: Hauptpunkte mit Unterpunkten
  if (entries.length) {
    const rootRef = ctx.nextRef();
    type Node = { e: TocEntry; ref: ReturnType<typeof ctx.nextRef>; kids: { e: TocEntry; ref: ReturnType<typeof ctx.nextRef> }[] };
    const tops: Node[] = [];
    for (const e of entries) {
      if (e.level === 0 || !tops.length) tops.push({ e, ref: ctx.nextRef(), kids: [] });
      else tops[tops.length - 1].kids.push({ e, ref: ctx.nextRef() });
    }
    const item = (e: TocEntry, parent: any, prev?: any, next?: any, extra: Record<string, any> = {}) => {
      const d: Record<string, any> = { Title: PDFHexString.fromText(`${e.nr} ${e.title}`), Parent: parent, Dest: dest(e.page), ...extra };
      if (prev) d.Prev = prev;
      if (next) d.Next = next;
      return ctx.obj(d);
    };
    tops.forEach((t, i) => {
      const extra: Record<string, any> = {};
      if (t.kids.length) { extra.First = t.kids[0].ref; extra.Last = t.kids[t.kids.length - 1].ref; extra.Count = PDFNumber.of(t.kids.length); }
      ctx.assign(t.ref, item(t.e, rootRef, tops[i - 1]?.ref, tops[i + 1]?.ref, extra));
      t.kids.forEach((c, j) => ctx.assign(c.ref, item(c.e, t.ref, t.kids[j - 1]?.ref, t.kids[j + 1]?.ref)));
    });
    const total = tops.length + tops.reduce((s, t) => s + t.kids.length, 0);
    ctx.assign(rootRef, ctx.obj({ Type: 'Outlines', First: tops[0].ref, Last: tops[tops.length - 1].ref, Count: PDFNumber.of(total) }));
    doc.catalog.set(PDFName.of('Outlines'), rootRef);
    doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
  }
  return doc.save();
}
