/** Fenster „Datenblatt importieren“: PDF lesen, Werte vorschlagen, prüfen, übernehmen. */
import { h, toast } from '../ui';
import { parseModule, parseInverter, parseOptimizer, FieldState } from '../datasheet';
import { InverterModel, PvModuleModel, OptimizerModel } from '../db';
import { storeSheet } from '../platform';

type Kind = 'wr' | 'mod' | 'opt';
type Product = InverterModel | PvModuleModel | OptimizerModel;

const MOD_FIELDS: [string, string][] = [
  ['hersteller', 'Hersteller'], ['modell', 'Modell'], ['wp', 'Leistung Wp'], ['breite', 'Breite mm'], ['laenge', 'Länge mm'],
  ['voc', 'Voc V'], ['vmp', 'Vmp V'], ['isc', 'Isc A'], ['imp', 'Imp A'], ['tkVoc', 'TK Voc %/K'], ['tkP', 'TK Pmax %/K'],
];
const WR_FIELDS: [string, string][] = [
  ['hersteller', 'Hersteller'], ['modell', 'Modell'], ['kw', 'AC-Leistung kW'], ['phasen', 'Phasen (1 / 3)'], ['hybrid', 'Hybrid (ja / nein)'],
  ['mppt', 'Anzahl MPPT'], ['udcMax', 'Max. DC-Spannung V'], ['mppMin', 'MPP min. V'], ['mppMax', 'MPP max. V'], ['imax', 'Max. Strom je MPPT A'],
];

const OPT_FIELDS: [string, string][] = [
  ['hersteller', 'Hersteller'], ['modell', 'Modell'], ['pmax', 'Max. Modulleistung W'], ['umax', 'Max. Eingangsspannung V'], ['imp', 'Max. Strom Imp A'], ['isc', 'Max. Kurzschlussstrom A'],
];

const num = (s: string) => Number(String(s).replace(',', '.'));

/**
 * Liest ein PDF und zeigt die gefundenen Werte zum Prüfen.
 * Gibt das neue Produkt (mit hinterlegtem Datenblatt) zurück oder null bei Abbruch.
 */
export async function importSheet(kind: Kind, file: { name: string; bytes: Uint8Array }): Promise<Product | null> {
  const { openPdf, pdfLines, pdfPreviews } = await import('../pdfText');
  let lines: string[] = [], previews: string[] = [];
  try {
    const doc = await openPdf(file.bytes);
    lines = await pdfLines(doc);
    previews = await pdfPreviews(doc);
  } catch (e: any) {
    toast('PDF konnte nicht gelesen werden: ' + (e?.message ?? e), 'error');
    return null;
  }
  const fields = kind === 'mod' ? MOD_FIELDS : kind === 'opt' ? OPT_FIELDS : WR_FIELDS;
  const parse = (col: number) => kind === 'mod' ? parseModule(lines, file.name, col) : kind === 'opt' ? parseOptimizer(lines, file.name, col) : parseInverter(lines, file.name, col);
  let res = parse(-1);
  const scanned = lines.filter(l => !l.startsWith('##')).join('').replace(/\s/g, '').length < 40;

  return new Promise(resolve => {
    const inputs = new Map<string, HTMLInputElement>();
    const right = h('div', { class: 'stack', style: 'gap:12px; width:440px; flex:none; overflow-y:auto' });
    const err = h('p', { class: 'form-error' });

    function renderRight() {
      const vals = res.values as Record<string, string | undefined>;
      const st = res.state as Record<string, FieldState | undefined>;
      // eingegebene Werte bei Klassenwechsel nicht überschreiben, wenn der Nutzer sie geändert hat
      const grid = h('div', { class: 'grid2' }, ...fields.map(([k, label]) => {
        const s = st[k] ?? 'no';
        const i = h('input', { value: vals[k] ?? '', class: `imp-${s}` });
        i.addEventListener('input', () => { i.className = 'imp-ok'; tag.textContent = ''; err.textContent = ''; });
        inputs.set(k, i);
        const tag = h('span', { class: `imp-tag imp-tag-${s}` }, s === 'chk' ? 'prüfen' : s === 'no' ? 'nicht gefunden' : '');
        return h('label', { class: 'field' + (k === 'modell' || k === 'hersteller' ? '' : '') }, h('span', { class: 'row', style: 'gap:6px; flex-wrap:nowrap' }, label, tag), i);
      }));
      const found = fields.filter(([k]) => st[k] === 'ok').length;
      right.replaceChildren(
        res.classes.length > 1 ? h('section', {},
          h('span', { class: 'sec' }, res.classLabel),
          h('div', { class: 'seg', role: 'radiogroup', 'aria-label': res.classLabel }, ...res.classes.map((c, i) => h('button', {
            type: 'button', role: 'radio', 'aria-checked': String(i === res.col), class: i === res.col ? 'on' : '',
            onclick: () => { res = parse(i); renderRight(); },
          }, c))),
          h('span', { class: 'muted', style: 'font-size:12px' }, `Im Datenblatt stehen ${res.classes.length} Spalten. Die Werte gelten für die gewählte.`)) : h('span'),
        grid,
        h('p', { class: scanned ? 'warn-box' : 'info-box' }, scanned
          ? 'In diesem PDF ist kein lesbarer Text (eingescannt). Bitte die Werte selbst eintragen, das Datenblatt wird trotzdem hinterlegt.'
          : `${found} von ${fields.length} Werten sicher gefunden. Gelb: bitte prüfen. Rot: nicht gefunden, selbst eintragen.`),
        err);
    }
    renderRight();

    const left = h('div', { class: 'imp-preview' }, ...(previews.length ? previews.map(src => h('img', { src, alt: 'Seite des Datenblatts' })) : [h('p', { class: 'muted' }, 'Keine Vorschau')]));
    const close = (v: Product | null) => { back.remove(); resolve(v); };

    async function accept() {
      const g = (k: string) => (inputs.get(k)?.value ?? '').trim();
      const id = crypto.randomUUID().slice(0, 8);
      let out: Product;
      if (kind === 'opt') {
        const nums = ['pmax', 'umax', 'imp', 'isc'].map(k => num(g(k)));
        if (!g('hersteller') || !g('modell')) { err.textContent = 'Hersteller und Modell fehlen.'; return; }
        if (nums.some(x => !isFinite(x) || x <= 0)) { err.textContent = 'Bitte alle Zahlen eintragen (rot markierte Felder).'; return; }
        out = { id, hersteller: g('hersteller'), modell: g('modell'), pmax: nums[0], umax: nums[1], imp: nums[2], isc: nums[3] };
      } else if (kind === 'mod') {
        const nums = ['wp', 'breite', 'laenge', 'voc', 'vmp', 'isc', 'imp'].map(k => num(g(k)));
        const tkVoc = num(g('tkVoc')), tkP = num(g('tkP'));
        if (!g('hersteller') || !g('modell')) { err.textContent = 'Hersteller und Modell fehlen.'; return; }
        if (nums.some(x => !isFinite(x) || x <= 0) || !isFinite(tkVoc) || !isFinite(tkP) || !g('tkVoc') || !g('tkP')) { err.textContent = 'Bitte alle Zahlen eintragen (rot markierte Felder).'; return; }
        out = { id, hersteller: g('hersteller'), modell: g('modell'), wp: nums[0], breite: nums[1], laenge: nums[2], voc: nums[3], vmp: nums[4], isc: nums[5], imp: nums[6], tkVoc: -Math.abs(tkVoc), tkP: -Math.abs(tkP) };
      } else {
        const nums = ['kw', 'mppt', 'udcMax', 'mppMin', 'mppMax'].map(k => num(g(k)));
        const imax = g('imax').split(/[\/;]/).map(x => num(x.trim())).filter(x => isFinite(x) && x > 0);
        if (!g('hersteller') || !g('modell')) { err.textContent = 'Hersteller und Modell fehlen.'; return; }
        if (nums.some(x => !isFinite(x) || x <= 0) || !imax.length) { err.textContent = 'Bitte alle Zahlen eintragen (rot markierte Felder).'; return; }
        out = {
          id, hersteller: g('hersteller'), modell: g('modell'), hybrid: !/^n/i.test(g('hybrid')), phasen: g('phasen') === '1' ? 1 : 3,
          kw: nums[0], mppt: Math.round(nums[1]), udcMax: nums[2], mppMin: nums[3], mppMax: nums[4], imax,
        };
      }
      try { out.datenblatt = await storeSheet(file.bytes, file.name); }
      catch (e: any) { err.textContent = 'Datenblatt konnte nicht gespeichert werden: ' + (e?.message ?? e); return; }
      close(out);
    }

    const box = h('div', { class: 'dialog xwide imp-dialog', role: 'dialog', 'aria-label': 'Datenblatt importieren' },
      h('div', { class: 'row', style: 'flex-wrap:nowrap' }, h('h2', { style: 'flex:1; margin:0' }, `Datenblatt importieren · ${kind === 'mod' ? 'PV-Modul' : kind === 'opt' ? 'Optimierer' : 'Wechselrichter'}`), h('span', { class: 'muted' }, file.name)),
      h('div', { class: 'imp-body' }, left, right),
      h('div', { class: 'row end' },
        h('button', { class: 'btn', onclick: () => close(null) }, 'Abbrechen'),
        h('button', { class: 'btn primary', onclick: accept }, 'Übernehmen und Datenblatt speichern')));
    const back = h('div', { class: 'backdrop', onkeydown: (e: Event) => { if ((e as KeyboardEvent).key === 'Escape') close(null); } }, box);
    document.body.append(back);
    (inputs.get('modell') ?? inputs.values().next().value)?.focus();
  });
}
