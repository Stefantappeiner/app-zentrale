/** Kleiner Excel-Leser: erstes Blatt als Text-Tabelle (für Seriennummern-Listen). */
import { unzipSync, strFromU8 } from 'fflate';

export function readXlsx(bytes: Uint8Array): string[][] {
  const z = unzipSync(bytes, { filter: f => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(f.name) && f.originalSize < 40e6 });
  const doc = (n: string) => z[n] ? new DOMParser().parseFromString(strFromU8(z[n]), 'application/xml') : null;
  const all = (d: Document | Element | null, t: string) => d ? [...d.getElementsByTagNameNS('*', t)] : [];
  const shared = all(doc('xl/sharedStrings.xml'), 'si').map(si => all(si, 't').map(t => t.textContent ?? '').join(''));
  const id = all(doc('xl/workbook.xml'), 'sheet')[0]?.getAttribute('r:id');
  const target = all(doc('xl/_rels/workbook.xml.rels'), 'Relationship').find(r => r.getAttribute('Id') === id)?.getAttribute('Target');
  const sheet = doc(target ? (target.startsWith('/') ? target.slice(1) : 'xl/' + target) : 'xl/worksheets/sheet1.xml');
  if (!sheet) throw new Error('Kein Tabellenblatt gefunden');
  return all(sheet, 'row').map(r => {
    const out: string[] = [];
    all(r, 'c').forEach((c, i) => {
      const l = /^[A-Z]+/.exec(c.getAttribute('r') ?? '')?.[0];
      const k = l ? [...l].reduce((a, x) => a * 26 + x.charCodeAt(0) - 64, 0) - 1 : i;
      const v = all(c, 'v')[0]?.textContent ?? '', t = c.getAttribute('t');
      out[k] = (t === 's' ? shared[+v] ?? '' : t === 'inlineStr' ? all(c, 't').map(x => x.textContent ?? '').join('') : v).trim();
    });
    return Array.from(out, x => x ?? '');
  });
}
