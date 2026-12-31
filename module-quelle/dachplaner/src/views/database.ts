/** Fenster „Datenbank“: Wechselrichter, PV-Module, Montage (Würth). Wird sofort gespeichert. */
import { h, toast, formDialog, modal, segmented, popMenu } from '../ui';
import { icon } from '../icons';
import {
  Database, InverterModel, PvModuleModel, OptimizerModel, ArticleKey, Bezug, BEZUG, defaultInverters, defaultModules, defaultOptimizers, invName, SheetRef, allSheets,
} from '../db';
import { loadDatabase, saveDatabase, exportDatabase, importDatabase, confirmDialog, pickPdf, storeSheet, openSheet, removeSheet } from '../platform';
import { importSheet } from './importSheet';
import { MATERIALS } from '../drawing/model';
import type { Bases } from '../material';

const fmtMB = (b: number) => b > 1e6 ? `${(b / 1e6).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1e3))} kB`;

type Tab = 'wr' | 'mod' | 'opt' | 'mont';

const num = (s: string) => Number(String(s).replace(',', '.'));
const de = (v: number | undefined) => (v === undefined || v === null || !isFinite(v) ? '' : String(v).replace('.', ','));

export async function openDatabase(start: Tab = 'wr', onChange?: (db: Database) => void, previewBases?: (db: Database) => Map<string, Bases>) {
  let db = await loadDatabase();
  let tab: Tab = start;
  const body = h('div', { class: 'stack', style: 'gap:14px' });

  const store = async () => { await saveDatabase(db); onChange?.(db); render(); };

  async function editInverter(inv?: InverterModel) {
    const v = await formDialog(inv ? 'Wechselrichter bearbeiten' : 'Neuer Wechselrichter', [
      { key: 'hersteller', label: 'Hersteller', value: inv?.hersteller ?? '', required: true },
      { key: 'modell', label: 'Modell', value: inv?.modell ?? '', required: true },
      { key: 'hybrid', label: 'Hybrid (ja / nein)', value: inv ? (inv.hybrid ? 'ja' : 'nein') : 'ja' },
      { key: 'phasen', label: 'Phasen (1 oder 3)', value: String(inv?.phasen ?? 3), required: true },
      { key: 'kw', label: 'AC-Nennleistung kW', value: de(inv?.kw), required: true },
      { key: 'mppt', label: 'Anzahl MPPT', value: String(inv?.mppt ?? 2), required: true },
      { key: 'udcMax', label: 'Max. DC-Spannung V', value: de(inv?.udcMax), required: true },
      { key: 'mppMin', label: 'MPP-Spannung min. V (Volllast)', value: de(inv?.mppMin), required: true },
      { key: 'mppMax', label: 'MPP-Spannung max. V', value: de(inv?.mppMax), required: true },
      { key: 'imax', label: 'Max. Strom je MPPT A (z. B. 25 / 12,5)', value: inv?.imax.map(de).join(' / ') ?? '', required: true },
      { key: 'fixMin', label: 'Fest: min. Module je String (leer = berechnen)', value: de(inv?.fixMin) },
      { key: 'fixMax', label: 'Fest: max. Module je String (leer = berechnen)', value: de(inv?.fixMax) },
      { key: 'notiz', label: 'Notiz', value: inv?.notiz ?? '' },
    ]);
    if (!v) return;
    const nums = ['kw', 'mppt', 'udcMax', 'mppMin', 'mppMax'].map(k => num(v[k]));
    const imax = v.imax.split(/[\/;]/).map(x => num(x.trim())).filter(x => isFinite(x) && x > 0);
    if (nums.some(x => !isFinite(x) || x <= 0) || !imax.length) { toast('Zahlenwerte prüfen: Leistung, MPPT, Spannungen und Ströme müssen größer 0 sein.', 'error'); return; }
    const phasen = v.phasen.trim() === '1' ? 1 : 3;
    const fixMin = v.fixMin ? num(v.fixMin) : undefined, fixMax = v.fixMax ? num(v.fixMax) : undefined;
    const next: InverterModel = {
      id: inv?.id ?? crypto.randomUUID().slice(0, 8), hersteller: v.hersteller, modell: v.modell,
      hybrid: !/^n/i.test(v.hybrid.trim()), phasen, kw: nums[0], mppt: Math.round(nums[1]), udcMax: nums[2], mppMin: nums[3], mppMax: nums[4], imax,
      fixMin: fixMin && isFinite(fixMin) ? Math.round(fixMin) : undefined, fixMax: fixMax && isFinite(fixMax) ? Math.round(fixMax) : undefined,
      notiz: v.notiz || undefined, datenblatt: inv?.datenblatt,
    };
    db.wechselrichter = inv ? db.wechselrichter.map(x => x.id === inv.id ? next : x) : [...db.wechselrichter, next];
    await store();
  }

  async function editOptimizer(op?: OptimizerModel) {
    const v = await formDialog(op ? 'Optimierer bearbeiten' : 'Neuer Optimierer', [
      { key: 'hersteller', label: 'Hersteller', value: op?.hersteller ?? 'Tigo', required: true },
      { key: 'modell', label: 'Modell', value: op?.modell ?? '', required: true },
      { key: 'pmax', label: 'Max. Modulleistung W', value: de(op?.pmax), required: true },
      { key: 'umax', label: 'Max. Eingangsspannung V (Voc kalt)', value: de(op?.umax), required: true },
      { key: 'imp', label: 'Max. Strom Imp A', value: de(op?.imp), required: true },
      { key: 'isc', label: 'Max. Kurzschlussstrom Isc A', value: de(op?.isc), required: true },
      { key: 'artnr', label: 'Artikelnummer', value: op?.artnr ?? '' },
    ]);
    if (!v) return;
    const nums = ['pmax', 'umax', 'imp', 'isc'].map(k => num(v[k]));
    if (nums.some(x => !isFinite(x) || x <= 0)) { toast('Zahlenwerte prüfen.', 'error'); return; }
    const next: OptimizerModel = { id: op?.id ?? crypto.randomUUID().slice(0, 8), hersteller: v.hersteller, modell: v.modell, pmax: nums[0], umax: nums[1], imp: nums[2], isc: nums[3], artnr: v.artnr || undefined, datenblatt: op?.datenblatt };
    db.optimierer = op ? db.optimierer.map(x => x.id === op.id ? next : x) : [...db.optimierer, next];
    await store();
  }

  async function editModule(mo?: PvModuleModel) {
    const v = await formDialog(mo ? 'PV-Modul bearbeiten' : 'Neues PV-Modul', [
      { key: 'hersteller', label: 'Hersteller', value: mo?.hersteller ?? '', required: true },
      { key: 'modell', label: 'Modell', value: mo?.modell ?? '', required: true },
      { key: 'wp', label: 'Leistung Wp', value: de(mo?.wp), required: true },
      { key: 'breite', label: 'Breite mm', value: de(mo?.breite), required: true },
      { key: 'laenge', label: 'Länge mm', value: de(mo?.laenge), required: true },
      { key: 'voc', label: 'Leerlaufspannung Voc V', value: de(mo?.voc), required: true },
      { key: 'vmp', label: 'MPP-Spannung Vmp V', value: de(mo?.vmp), required: true },
      { key: 'isc', label: 'Kurzschlussstrom Isc A', value: de(mo?.isc), required: true },
      { key: 'imp', label: 'MPP-Strom Imp A', value: de(mo?.imp), required: true },
      { key: 'tkVoc', label: 'Temperaturkoeffizient Voc %/K', value: de(mo?.tkVoc ?? -0.25), required: true },
      { key: 'tkP', label: 'Temperaturkoeffizient Pmax %/K', value: de(mo?.tkP ?? -0.3), required: true },
    ]);
    if (!v) return;
    const keys = ['wp', 'breite', 'laenge', 'voc', 'vmp', 'isc', 'imp'] as const;
    const vals = keys.map(k => num(v[k]));
    const tkVoc = num(v.tkVoc), tkP = num(v.tkP);
    if (vals.some(x => !isFinite(x) || x <= 0) || !isFinite(tkVoc) || !isFinite(tkP)) { toast('Zahlenwerte prüfen.', 'error'); return; }
    const next: PvModuleModel = {
      id: mo?.id ?? crypto.randomUUID().slice(0, 8), hersteller: v.hersteller, modell: v.modell,
      wp: vals[0], breite: vals[1], laenge: vals[2], voc: vals[3], vmp: vals[4], isc: vals[5], imp: vals[6],
      tkVoc: -Math.abs(tkVoc), tkP: -Math.abs(tkP), datenblatt: mo?.datenblatt,
    };
    db.module = mo ? db.module.map(x => x.id === mo.id ? next : x) : [...db.module, next];
    await store();
  }

  /** Datenblatt-Datei löschen, wenn kein anderer Eintrag sie noch nutzt. */
  const dropFile = async (ref: SheetRef | undefined) => { if (ref && !allSheets(db).some(x => x.file === ref.file)) await removeSheet(ref.file).catch(() => {}); };
  const del = async (what: string, ref: SheetRef | undefined, fn: () => void) => {
    if (!(await confirmDialog(`${what} aus der Datenbank löschen?`))) return;
    fn(); await dropFile(ref); await store();
  };
  type WithSheet = { datenblatt?: SheetRef };
  async function attach(item: WithSheet) {
    const f = await pickPdf();
    if (!f) return;
    try {
      const old = item.datenblatt;
      item.datenblatt = await storeSheet(f.bytes, f.name);
      await dropFile(old);
      await store();
      toast('Datenblatt hinterlegt');
    } catch (e: any) { toast('Datenblatt konnte nicht gespeichert werden: ' + (e?.message ?? e), 'error'); }
  }
  const sheetChip = (item: WithSheet) => item.datenblatt
    ? h('button', { class: 'sheet-chip', title: `${item.datenblatt.name} öffnen`, onclick: () => openSheet(item.datenblatt!).catch(e => toast('Öffnen fehlgeschlagen: ' + e, 'error')) }, icon('json', 14), h('span', {}, item.datenblatt.name))
    : h('button', { class: 'sheet-chip none', title: 'PDF-Datenblatt anhängen', onclick: () => attach(item) }, icon('plus', 14), 'anhängen');
  const rowBtns = (item: WithSheet, onEdit: (() => void) | null, onDel: (() => void) | null) => {
    const more: HTMLButtonElement = h('button', { class: 'icon-btn', title: 'Weitere Aktionen', 'aria-label': 'Weitere Aktionen', onclick: () => popMenu(more, [
      onEdit ? { label: 'Bearbeiten', icon: icon('edit', 16), onClick: onEdit } : null,
      { label: item.datenblatt ? 'Datenblatt ersetzen' : 'Datenblatt anhängen', icon: icon('json', 16), onClick: () => attach(item) },
      item.datenblatt ? { label: 'Datenblatt entfernen', icon: icon('x', 16), onClick: async () => { const old = item.datenblatt; delete item.datenblatt; await dropFile(old); await store(); } } : null,
      ...(onDel ? [null, { label: 'Löschen', icon: icon('trash', 16), danger: true, onClick: onDel }] : []),
    ].filter((x, i, a) => x !== null || (i > 0 && a[i - 1] !== null))) }, icon('dots', 16));
    return h('span', { class: 'row', style: 'flex-wrap:nowrap; gap:4px; justify-content:flex-end' },
      onEdit ? h('button', { class: 'icon-btn', title: 'Bearbeiten', 'aria-label': 'Bearbeiten', onclick: onEdit }, icon('edit', 16)) : null, more);
  };
  async function importFromSheet(kind: 'wr' | 'mod' | 'opt') {
    const f = await pickPdf();
    if (!f) return;
    const item = await importSheet(kind, f);
    if (!item) return;
    if (kind === 'wr') db.wechselrichter = [...db.wechselrichter, item as InverterModel];
    else if (kind === 'opt') db.optimierer = [...db.optimierer, item as OptimizerModel];
    else db.module = [...db.module, item as PvModuleModel];
    await store();
    toast(`${invName(item)} übernommen`);
  }
  const topActions = (kind: 'wr' | 'mod' | 'opt', manual: () => void) => h('div', { class: 'row' },
    h('button', { class: 'btn primary', onclick: () => importFromSheet(kind) }, icon('json', 16), 'Datenblatt importieren'),
    h('button', { class: 'btn', onclick: manual }, icon('plus', 16), 'Manuell anlegen'));

  function exportDialog() {
    const sheets = allSheets(db);
    const size = sheets.reduce((t, x) => t + x.size, 0);
    const cb = h('input', { type: 'checkbox', checked: sheets.length > 0, disabled: !sheets.length });
    const box = h('div', { class: 'stack', style: 'gap:12px; max-width:460px' },
      h('p', { class: 'note', style: 'margin:0' }, `${db.wechselrichter.length} Wechselrichter, ${db.module.length} PV-Module, ${db.optimierer.length} Optimierer, ${db.montage.saetze.length} Montagesätze.`),
      h('label', { class: 'check' }, cb, sheets.length ? `Datenblätter mitexportieren (${sheets.length} PDFs · ca. ${fmtMB(size)})` : 'Noch keine Datenblätter hinterlegt'),
      h('p', { class: 'muted', style: 'margin:0; line-height:1.5' }, 'Mit Datenblättern entsteht eine .pvdb-Datei. Beim Importieren werden die Datenblätter wieder hinterlegt.'));
    const close = modal('Datenbank exportieren', box, [
      h('button', { class: 'btn', onclick: () => close() }, 'Abbrechen'),
      h('button', { class: 'btn primary', onclick: async () => {
        close();
        try { if (await exportDatabase(db, cb.checked)) toast('Datenbank gespeichert'); } catch (e: any) { toast('Export fehlgeschlagen: ' + (e?.message ?? e), 'error'); }
      } }, 'Speichern'),
    ]);
  }

  function table(head: string[], rows: (string | Node)[][], cols: string) {
    return h('div', { class: 'db-table' },
      h('div', { class: 'db-row head', style: `grid-template-columns:${cols}` }, ...head.map(x => h('span', {}, x))),
      ...rows.map(r => h('div', { class: 'db-row', style: `grid-template-columns:${cols}` }, ...r.map(c => typeof c === 'string' ? h('span', {}, c) : c))));
  }

  type MSub = 'saetze' | 'anlage' | 'regeln';
  let msub: MSub = 'saetze';
  let curSet = db.montage.saetze[0]?.id ?? '';
  const sv = async () => { await saveDatabase(db); onChange?.(db); };

  function montageTab(): Node {
    const m = db.montage;
    const sub = segmented<MSub>([['saetze', 'Montagesätze je Eindeckung'], ['anlage', 'Anlage-Artikel'], ['regeln', 'Kabel und Temperaturen']], msub, v => { msub = v; render(); }, 'Montage');
    let inner: Node;
    if (msub === 'regeln') {
      const numIn = (label: string, key: 'kabelweg' | 'kabelZuschlag' | 'tMin' | 'tMax') => {
        const i = h('input', { type: 'number', value: String(m[key]), step: 'any' });
        i.addEventListener('change', async () => { const v = num(i.value); if (!isFinite(v)) { i.value = String(m[key]); return; } m[key] = v; await sv(); });
        return h('label', { class: 'field' }, label, i);
      };
      inner = h('div', { class: 'stack', style: 'gap:12px' },
        h('div', { class: 'grid4' }, numIn('Kabelweg zum WR m', 'kabelweg'), numIn('Kabelzuschlag %', 'kabelZuschlag'), numIn('Zelltemp. min. °C', 'tMin'), numIn('Zelltemp. max. °C', 'tMax')),
        h('p', { class: 'note' }, 'Die Temperaturen gelten für die Stringgrenzen (Voc bei Kälte, Vmp bei Wärme). Hakenabstand, Schienenlänge und Überstand stellst du je Montagesatz ein.'));
    } else if (msub === 'anlage') {
      const keys: ArticleKey[] = ['kabel', 'stecker', 'erdkabel', 'cca', 'tap'];
      const acols = 'minmax(0,2fr) minmax(0,1fr) minmax(0,1fr) 46px minmax(0,1.4fr) 40px';
      inner = h('div', { class: 'stack', style: 'gap:10px' },
        h('div', { class: 'db-table' },
          h('div', { class: 'db-row head', style: `grid-template-columns:${acols}` }, ...['Artikel', 'Hersteller', 'Art.-Nr.', 'Einheit', 'Datenblatt', ''].map(x => h('span', {}, x))),
          ...keys.map(k => {
            const a = m.artikel[k];
            const name = h('input', { value: a.name, 'aria-label': 'Bezeichnung' });
            const mk = h('input', { value: a.hersteller, placeholder: 'Hersteller', 'aria-label': 'Hersteller' });
            const nr = h('input', { value: a.artnr, placeholder: 'Art.-Nr.', 'aria-label': 'Artikelnummer' });
            const save = async () => { a.name = name.value.trim() || a.name; a.hersteller = mk.value.trim(); a.artnr = nr.value.trim(); await sv(); };
            name.addEventListener('change', save); mk.addEventListener('change', save); nr.addEventListener('change', save);
            return h('div', { class: 'db-row', style: `grid-template-columns:${acols}` }, name, mk, nr, h('span', { class: 'muted' }, a.einheit), sheetChip(a), rowBtns(a, null, null));
          })),
        h('p', { class: 'note' }, 'Diese Artikel gelten für die ganze Anlage. Kabel und Stecker werden aus den Strings geschätzt, CCA und TAP kommen mit den Tigo-Optimierern.'));
    } else inner = setsEditor();
    return h('div', { class: 'stack', style: 'gap:12px' }, sub, inner);
  }

  function setsEditor(): Node {
    const m = db.montage;
    const set = m.saetze.find(x => x.id === curSet) ?? m.saetze[0];
    const covLabel = (c: string) => c === 'carport' ? 'Carport / Überdachung' : MATERIALS.find(x => x.id === c)?.label ?? c;
    const bases = previewBases?.(db);
    const list = h('div', { class: 'set-list' },
      ...m.saetze.map(x => h('button', { class: 'set-card' + (x === set ? ' active' : ''), onclick: () => { curSet = x.id; render(); } },
        h('div', { class: 'set-card-h' }, h('b', {}, x.name), h('span', {}, `${x.items.length} Pos.`)),
        h('div', { class: 'chips' }, ...(x.eindeckungen.length ? x.eindeckungen.map(c => h('span', { class: 'chip' + (x === set ? ' on' : '') }, covLabel(c))) : [h('span', { class: 'muted', style: 'font-size:11.5px' }, 'nur manuell')])))),
      h('button', { class: 'btn small', onclick: async () => {
        const id = crypto.randomUUID().slice(0, 8);
        m.saetze.push({ id, name: 'Neuer Montagesatz', eindeckungen: [], schienenLaenge: 4400, hakenAbstand: 1200, ueberstand: 100, items: [] });
        curSet = id; await store();
      } }, icon('plus', 14), 'Montagesatz'));
    if (!set) return h('div', { class: 'set-wrap' }, list, h('div', { class: 'set-edit' }, h('p', { class: 'muted' }, 'Noch kein Montagesatz.')));

    const nameIn = h('input', { value: set.name, class: 'set-name', 'aria-label': 'Name des Montagesatzes' });
    nameIn.addEventListener('change', async () => { set.name = nameIn.value.trim() || set.name; await store(); });
    const more: HTMLButtonElement = h('button', { class: 'icon-btn bordered', 'aria-label': 'Weitere Aktionen', title: 'Weitere Aktionen', onclick: () => popMenu(more, [
      { label: 'Duplizieren', icon: icon('copy', 16), onClick: async () => {
        const id = crypto.randomUUID().slice(0, 8);
        m.saetze.push({ ...structuredClone(set), id, name: set.name + ' (Kopie)', eindeckungen: [] });
        curSet = id; await store();
      } },
      null,
      { label: 'Löschen', icon: icon('trash', 16), danger: true, onClick: async () => {
        if (m.saetze.length < 2) { toast('Mindestens ein Montagesatz muss bleiben', 'error'); return; }
        if (!(await confirmDialog(`Montagesatz „${set.name}“ löschen?`))) return;
        m.saetze = m.saetze.filter(x => x !== set); curSet = m.saetze[0].id; await store();
      } },
    ]) }, icon('dots', 16));

    // Eindeckungen: eine Eindeckung gehört immer nur zu einem Satz
    const covers = h('div', { class: 'chips' }, ...set.eindeckungen.map(c => h('span', { class: 'chip on' }, covLabel(c),
      h('button', { class: 'chip-x', 'aria-label': `${covLabel(c)} entfernen`, onclick: async () => { set.eindeckungen = set.eindeckungen.filter(x => x !== c); await store(); } }, '×'))));
    const addCov: HTMLButtonElement = h('button', { class: 'linkish', onclick: () => popMenu(addCov,
      [...MATERIALS.map(x => x.id as string), 'carport'].filter(c => !set.eindeckungen.includes(c)).map(c => {
        const other = m.saetze.find(x => x !== set && x.eindeckungen.includes(c));
        return { label: covLabel(c) + (other ? ` (jetzt in „${other.name}“)` : ''), onClick: async () => {
          for (const x of m.saetze) x.eindeckungen = x.eindeckungen.filter(y => y !== c);
          set.eindeckungen.push(c); await store();
        } };
      })) }, '+ Eindeckung');

    const mmIn = (key: 'hakenAbstand' | 'schienenLaenge' | 'ueberstand', unit: string) => {
      const i = h('input', { type: 'number', value: String(set[key]), step: 'any', style: 'width:80px' });
      i.addEventListener('change', async () => { const v = num(i.value); if (!isFinite(v) || v <= 0) { i.value = String(set[key]); return; } set[key] = v; await store(); });
      return h('span', { class: 'row', style: 'gap:6px; flex-wrap:nowrap' }, i, h('span', { class: 'muted' }, unit));
    };

    const cols = 'minmax(0,1.8fr) minmax(0,1fr) minmax(0,1fr) 48px 156px 54px 60px 52px 36px';
    const rows = set.items.map((it, idx) => {
      const name = h('input', { value: it.name, 'aria-label': 'Artikel' });
      const mk = h('input', { value: it.hersteller, placeholder: 'Hersteller', 'aria-label': 'Hersteller' });
      const nr = h('input', { value: it.artnr, placeholder: 'Art.-Nr.', 'aria-label': 'Artikelnummer' });
      const un = h('input', { value: it.einheit, 'aria-label': 'Einheit' });
      const bz = h('select', { 'aria-label': 'Menge je' }, ...BEZUG.map(([k, l]) => h('option', { value: k, selected: k === it.bezug }, l)));
      const fk = h('input', { type: 'number', step: 'any', value: String(it.faktor), 'aria-label': 'Faktor' });
      const rs = h('input', { type: 'number', step: '1', min: '0', value: String(it.reserve || 0), 'aria-label': 'Reserve in Prozent' });
      const save = async () => {
        it.name = name.value.trim() || it.name; it.hersteller = mk.value.trim(); it.artnr = nr.value.trim(); it.einheit = un.value.trim() || 'Stk';
        it.bezug = bz.value as Bezug;
        const f = num(fk.value), r = num(rs.value);
        it.faktor = isFinite(f) && f >= 0 ? f : it.faktor; it.reserve = isFinite(r) && r >= 0 ? r : 0;
        await store();
      };
      [name, mk, nr, un, bz, fk, rs].forEach(x => x.addEventListener('change', save));
      const base = bases?.get(set.id);
      const pv = base ? Math.ceil(base[it.bezug] * it.faktor * (1 + (it.reserve || 0) / 100) - 1e-9) : null;
      const more2: HTMLButtonElement = h('button', { class: 'icon-btn', 'aria-label': 'Weitere Aktionen', title: 'Weitere Aktionen', onclick: () => popMenu(more2, [
        idx > 0 ? { label: 'Nach oben', icon: icon('up', 16), onClick: async () => { set.items.splice(idx - 1, 0, set.items.splice(idx, 1)[0]); await store(); } } : null,
        idx < set.items.length - 1 ? { label: 'Nach unten', icon: icon('down', 16), onClick: async () => { set.items.splice(idx + 1, 0, set.items.splice(idx, 1)[0]); await store(); } } : null,
        { label: it.datenblatt ? 'Datenblatt ersetzen' : 'Datenblatt anhängen', icon: icon('json', 16), onClick: () => attach(it) },
        it.datenblatt ? { label: 'Datenblatt öffnen', icon: icon('json', 16), onClick: () => openSheet(it.datenblatt!) } : null,
        null,
        { label: 'Entfernen', icon: icon('trash', 16), danger: true, onClick: async () => { set.items.splice(idx, 1); await store(); } },
      ].filter((x, i, a) => x !== null || (i > 0 && a[i - 1] !== null))) }, icon('dots', 16));
      return h('div', { class: 'db-row', style: `grid-template-columns:${cols}` }, name, mk, nr, un, bz, fk, rs,
        h('b', { class: 'set-pv', title: base ? 'Menge im aktuellen Projekt' : 'Vorschau nur aus der Ausgabe eines Projekts' }, pv === null ? '–' : `${pv}`), more2);
    });
    const edit = h('div', { class: 'set-edit' },
      h('div', { class: 'row', style: 'flex-wrap:nowrap' }, nameIn, h('span', { class: 'spacer' }), more),
      h('div', { class: 'set-line' }, h('span', { class: 'muted set-lab' }, 'Gilt für'), covers, addCov),
      h('div', { class: 'set-line' },
        h('span', { class: 'muted set-lab' }, 'Hakenabstand'), mmIn('hakenAbstand', 'mm max.'),
        h('span', { class: 'muted set-lab', style: 'margin-left:14px' }, 'Schiene'), mmIn('schienenLaenge', 'mm'),
        h('span', { class: 'muted set-lab', style: 'margin-left:14px' }, 'Überstand'), mmIn('ueberstand', 'mm')),
      h('div', { class: 'db-table' },
        h('div', { class: 'db-row head', style: `grid-template-columns:${cols}` }, ...['Artikel', 'Hersteller', 'Art.-Nr.', 'Einheit', 'Menge je …', 'Faktor', 'Res. %', bases ? 'Projekt' : '', ''].map(x => h('span', {}, x))),
        ...rows),
      h('button', { class: 'linkish', style: 'align-self:flex-start', onclick: async () => {
        set.items.push({ id: crypto.randomUUID().slice(0, 8), name: 'Neuer Artikel', hersteller: '', artnr: '', einheit: 'Stk', bezug: 'modul', faktor: 1, reserve: 0 });
        await store();
      } }, '+ Artikel hinzufügen'),
      h('p', { class: 'note', style: 'margin:0' }, 'Jede Dachfläche nimmt den Satz ihrer Eindeckung (Carport/Überdachung über den Dachtyp). In der rechten Leiste kannst du je Dachfläche einen anderen Satz wählen. Mengen werden aufgerundet.'));
    return h('div', { class: 'set-wrap' }, list, edit);
  }

  function render() {
    const tabs = segmented<Tab>([['wr', 'Wechselrichter'], ['mod', 'PV-Module'], ['opt', 'Optimierer'], ['mont', 'Montage']], tab, v => { tab = v; render(); }, 'Bereich');
    let content: Node;
    if (tab === 'wr') {
      const cols = 'minmax(0,2.2fr) 0.7fr 0.5fr 1fr 0.7fr 0.9fr minmax(0,1.5fr) 72px';
      content = h('div', { class: 'stack', style: 'gap:10px' },
        topActions('wr', () => editInverter()),
        table(['Hersteller · Modell', 'Leistung', 'MPPT', 'MPP-Spannung', 'Max. DC', 'Max. Strom', 'Datenblatt', ''],
          db.wechselrichter.map(w => [
            h('span', {}, h('b', { style: 'font-weight:500' }, invName(w)), w.hybrid ? h('span', { class: 'tag' }, 'Hybrid') : null, w.phasen === 1 ? h('span', { class: 'tag muted-tag' }, '1~') : null),
            `${de(w.kw)} kW`, String(w.mppt), `${w.mppMin} – ${w.mppMax} V`, `${w.udcMax} V`, `${w.imax.map(de).join(' / ')} A`,
            sheetChip(w),
            rowBtns(w, () => editInverter(w), () => del(invName(w), w.datenblatt, () => { db.wechselrichter = db.wechselrichter.filter(x => x.id !== w.id); })),
          ]), cols),
        h('div', { class: 'row' },
          h('button', { class: 'btn small', onclick: async () => {
            const have = new Set(db.wechselrichter.map(x => x.id));
            const add = defaultInverters().filter(x => !have.has(x.id));
            if (!add.length) { toast('Alle Standard-Wechselrichter sind schon da'); return; }
            db.wechselrichter = [...db.wechselrichter, ...add]; await store();
          } }, 'Standard-Geräte ergänzen')),
        h('p', { class: 'note' }, 'Klick auf ein Datenblatt öffnet es, ⋯ ersetzt oder entfernt es. Vorbefüllt: Fronius GEN24 Plus und Huawei SUN2000 Hybrid laut Hersteller-Datenblatt.'));
    } else if (tab === 'opt') {
      const cols = 'minmax(0,2.2fr) 0.8fr 0.8fr 0.9fr 0.9fr minmax(0,1fr) minmax(0,1.5fr) 72px';
      content = h('div', { class: 'stack', style: 'gap:10px' },
        topActions('opt', () => editOptimizer()),
        table(['Hersteller · Modell', 'Max. Leistung', 'Max. Spannung', 'Max. Imp', 'Max. Isc', 'Art.-Nr.', 'Datenblatt', ''],
          db.optimierer.map(o => [
            h('b', { style: 'font-weight:500' }, invName(o)), `${de(o.pmax)} W`, `${de(o.umax)} V`, `${de(o.imp)} A`, `${de(o.isc)} A`, o.artnr || '–',
            sheetChip(o),
            rowBtns(o, () => editOptimizer(o), () => del(invName(o), o.datenblatt, () => { db.optimierer = db.optimierer.filter(x => x.id !== o.id); })),
          ]), cols),
        h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: async () => {
          const have = new Set(db.optimierer.map(x => x.id));
          const add = defaultOptimizers().filter(x => !have.has(x.id));
          if (!add.length) { toast('Alle Standard-Optimierer sind schon da'); return; }
          db.optimierer = [...db.optimierer, ...add]; await store();
        } }, 'Standard-Geräte ergänzen')),
        h('p', { class: 'note' }, 'Vorbefüllt: Tigo TS4-A-O (700 W und 725 W) laut Datenblatt. CCA und TAP stehen unter Montage → Anlage-Artikel und kommen automatisch in die Materialliste.'));
    } else if (tab === 'mod') {
      const cols = 'minmax(0,2.2fr) 0.7fr 1fr 0.6fr 0.6fr 0.6fr minmax(0,1.5fr) 72px';
      content = h('div', { class: 'stack', style: 'gap:10px' },
        topActions('mod', () => editModule()),
        table(['Hersteller · Modell', 'Leistung', 'Maße mm', 'Voc', 'Vmp', 'Isc', 'Datenblatt', ''],
          db.module.map(m => [
            h('b', { style: 'font-weight:500' }, invName(m)), `${de(m.wp)} Wp`, `${m.breite} × ${m.laenge}`, `${de(m.voc)} V`, `${de(m.vmp)} V`, `${de(m.isc)} A`,
            sheetChip(m),
            rowBtns(m, () => editModule(m), () => del(invName(m), m.datenblatt, () => { db.module = db.module.filter(x => x.id !== m.id); })),
          ]), cols),
        db.module.length ? h('span') : h('button', { class: 'btn small', style: 'align-self:flex-start', onclick: async () => { db.module = defaultModules(); await store(); } }, 'Mustermodule laden'),
        h('p', { class: 'note' }, 'Am schnellsten: „Datenblatt importieren“ – die Werte werden aus dem PDF gelesen und das Datenblatt hinterlegt. Die Mustermodule sind nur Platzhalter.'));
    } else {
      content = montageTab();
    }
    body.replaceChildren(h('div', { class: 'row' }, tabs, h('span', { class: 'spacer' }),
      h('button', { class: 'btn small', onclick: exportDialog }, 'Exportieren …'),
      h('button', { class: 'btn small', onclick: async () => {
        try { const n = await importDatabase(); if (n && await confirmDialog('Aktuelle Datenbank durch die Datei ersetzen?')) { db = n; await store(); toast('Datenbank importiert'); } }
        catch (e: any) { toast(e.message, 'error'); }
      } }, 'Importieren')), content);
  }
  render();
  const close = modal('Datenbank', body, [h('button', { class: 'btn primary', onclick: () => close() }, 'Schließen')]);
  body.closest('.dialog')?.classList.add('xwide');
}
