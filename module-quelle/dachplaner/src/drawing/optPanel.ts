/** Seitenleiste im Reiter „Optimierung“: Optimierer wählen, Module zuordnen, Prüfung. */
import { h, acc, prow, psel } from '../ui';
import { DrawingController } from './controller';
import { allModules, optimizedModules, setOptimizer, strings, stringColors, colorOf, hasOptimizer } from './model';
import { Database, invName } from '../db';

export interface TigoHooks { count: () => { have: number; total: number; prints: number }; read: () => void; edit: () => void; list: () => void; serials: () => void; serialCount: () => { have: number; total: number; ok: number } }

export function buildOptPanel(c: DrawingController, db: Database, tigo?: TigoHooks): HTMLElement {
  const d = c.d;
  const cur = d.optimizer;
  const opts = [{ value: '', label: '– keine Optimierer –' }, ...db.optimierer.map(o => ({ value: o.id, label: `${invName(o)} · ${o.pmax} W` }))];
  if (cur && !db.optimierer.some(o => o.id === cur.id)) opts.push({ value: cur.id, label: `${invName(cur)} (im Projekt)` });
  const pv = allModules(d).filter(m => m.kind === 'pv');
  const n = optimizedModules(d).length;
  const box = h('div', { class: 'pstack' },
    h('div', { class: 'phead' }, h('div', { class: 'phead-t' }, h('b', {}, 'Optimierung'), h('span', {}, cur ? `${n} von ${pv.length} PV-Modulen` : 'Keine Optimierer gewählt'))),
    acc('o-geraet', 'Optimierer', cur ? invName(cur) : 'keiner', [
      prow('Gerät', psel(opts, cur?.id ?? '', v => { const o = db.optimierer.find(x => x.id === v); c.change(() => { if (o) d.optimizer = { ...o }; else delete d.optimizer; }); }, 'Optimierer aus Datenbank'),
        'Ohne Auswahl bekommt kein Modul einen Optimierer. Geräte verwalten: Projektliste → Datenbank → Optimierer.'),
    ]));
  if (tigo && pv.length) {
    const s = tigo.serialCount();
    box.append(acc('o-serien', 'Seriennummern', `${s.have} / ${s.total}`, [
      h('button', { class: 'btn primary small', onclick: tigo.serials }, 'Seriennummern …'),
      h('p', { class: 'pnote' }, `Module und Optimierer aus Fotos oder einer Excel-Liste einlesen und prüfen.${s.ok ? ` ${s.ok} am Typenschild bestätigt.` : ''}`)]));
  }
  if (!cur) return box;

  const strs = strings(d).filter(s => s.kind === 'pv');
  const cols = stringColors(d);
  box.append(acc('o-wahl', 'Zuordnung', `${n} / ${pv.length}`, [
    h('div', { class: 'row', style: 'flex-wrap:nowrap; gap:6px' },
      h('button', { class: 'btn small', style: 'flex:1', onclick: () => c.change(() => setOptimizer(d, pv.map(m => m.key), true)) }, 'Alle Module'),
      h('button', { class: 'btn small', style: 'flex:1', onclick: () => c.change(() => setOptimizer(d, pv.map(m => m.key), false)) }, 'Keine')),
    ...strs.map(s => {
      const mods = pv.filter(m => m.string === s.name);
      const k = mods.filter(m => hasOptimizer(d, m.key, 'pv')).length;
      const all = k === mods.length;
      return h('div', { class: 'string-item' },
        h('span', { class: 'dot', style: `width:12px;height:12px;border-radius:3px;background:${colorOf(cols, 'pv', s.name).stroke}` }),
        h('b', { style: 'flex:1; font-weight:600' }, s.name),
        h('span', { class: 'muted', style: 'font-size:12px' }, `${k} / ${mods.length}`),
        h('button', { class: 'btn small', onclick: () => c.change(() => setOptimizer(d, mods.map(m => m.key), !all)) }, all ? 'keine' : 'alle'));
    })]));

  // Tigo-Codes (per Foto eingelesen oder eingetippt)
  if (tigo && n) {
    const t = tigo.count();
    box.append(acc('o-tigo', 'Tigo-Codes', `${t.have} / ${t.total}`, [
      h('button', { class: 'btn primary small', onclick: tigo.read }, 'Tigo-Codes einlesen …'),
      h('div', { class: 'row', style: 'flex-wrap:nowrap; gap:6px' },
        h('button', { class: 'btn small', style: 'flex:1', onclick: tigo.edit }, 'Bearbeiten …'),
        h('button', { class: 'btn small', style: 'flex:1', disabled: !t.have, onclick: tigo.list }, 'Liste (Excel)')),
      h('p', { class: 'pnote' }, t.prints ? 'Tigo-Aufkleber auf den gedruckten Belegungsplan kleben, fotografieren und hier einlesen.' : 'Zuerst den Belegungsplan mit Passmarken exportieren (Ausgabe → Darstellung).'),
    ], false));
  }

  // Prüfung gegen das gewählte PV-Modul
  const m = d.pvModule;
  const warn: string[] = [];
  if (m) {
    const vocCold = m.voc * (1 + (m.tkVoc / 100) * (db.montage.tMin - 25));
    if (m.wp > cur.pmax) warn.push(`Modulleistung ${m.wp} Wp ist größer als ${cur.pmax} W.`);
    if (vocCold > cur.umax) warn.push(`Voc bei ${db.montage.tMin} °C (${vocCold.toFixed(1).replace('.', ',')} V) ist größer als ${cur.umax} V.`);
    if (m.imp > cur.imp) warn.push(`Imp ${String(m.imp).replace('.', ',')} A ist größer als ${String(cur.imp).replace('.', ',')} A.`);
    if (m.isc > cur.isc) warn.push(`Isc ${String(m.isc).replace('.', ',')} A ist größer als ${String(cur.isc).replace('.', ',')} A.`);
  }
  box.append(acc('o-pruef', 'Prüfung', !m ? 'kein PV-Modul' : warn.length ? `${warn.length} Problem${warn.length > 1 ? 'e' : ''}` : 'passt', [
    !m ? h('p', { class: 'pnote' }, 'Für die Prüfung im Reiter Strings unter „Anlage“ das PV-Modul wählen.')
      : warn.length ? h('p', { class: 'pnote warn' }, warn.join(' '))
        : h('p', { class: 'pnote' }, `${m.wp} Wp ≤ ${cur.pmax} W · Voc kalt ≤ ${cur.umax} V · Imp ${String(m.imp).replace('.', ',')} A ≤ ${String(cur.imp).replace('.', ',')} A`),
  ], warn.length > 0, warn.length > 0));
  return box;
}
