/** Seitenleiste im Reiter „Strings“: Strings anlegen, nummerieren, Farbe, Wechselrichter. */
import { h, segmented, acc, prow, pnum, ptxt, psel, moreBtn, popMenu, toast } from '../ui';
import { icon } from '../icons';
import { DrawingController } from './controller';
import {
  Kind, strings, stringColors, colorOf, STRING_PALETTE, allModules, addString, renameString, deleteString,
  clearString, renumber, strDef, updateStrDef, NumPattern, Corner, uid,
} from './model';
import { Database, invName } from '../db';
import { checkStrings, MPPT_LABEL } from '../checks';
import { moduleSelect } from './panel';

const CORNERS: [Corner, string][] = [['tl', 'oben links'], ['tr', 'oben rechts'], ['bl', 'unten links'], ['br', 'unten rechts']];

export function buildStringsPanel(c: DrawingController, db: Database, confirm: (msg: string) => Promise<boolean>): HTMLElement {
  const d = c.d;
  const list = strings(d);
  const colors = stringColors(d);
  const checks = checkStrings(d, db.montage);
  if (c.activeString && !list.some(s => s.name === c.activeString!.name && s.kind === c.activeString!.kind)) c.activeString = null;
  if (!c.activeString && list.length) c.activeString = { name: list[0].name, kind: list[0].kind };
  const act = c.activeString;
  const free = allModules(d).filter(m => !m.string).length;

  const add = (kind: Kind) => {
    let name = '';
    c.change(() => { name = addString(d, kind); });
    c.activeString = { name, kind };
    c.render();
    c.refresh();
  };

  const rows = list.map(s => {
    const on = !!act && act.name === s.name && act.kind === s.kind;
    const ck = checks.get(`${s.kind}|${s.name}`);
    const lim = ck?.limits;
    const warn = !!ck?.warnings.length;
    return h('button', {
      class: 'string-item' + (on ? ' on' : ''), 'aria-pressed': String(on),
      onclick: () => { c.activeString = { name: s.name, kind: s.kind }; c.refresh(); },
    },
      h('span', { class: 'dot', style: `width:12px;height:12px;border-radius:3px;background:${colorOf(colors, s.kind, s.name).stroke}` }),
      h('b', { style: 'font-weight:600' }, s.name),
      h('span', { class: 'muted', style: 'font-size:12px; flex:1; text-align:left' }, ck?.invName ? `${ck.invName}-${ck.mpptLabel}` : s.kind === 'sol' ? 'Solar' : ''),
      h('span', { class: warn ? 'warn-text' : 'muted', style: 'font-size:12px' }, lim ? `${s.count} / ${lim.min}–${lim.max}${warn ? ' ⚠' : ''}` : `${s.count}${warn ? ' ⚠' : ''}`));
  });

  const addBtn: HTMLButtonElement = h('button', { class: 'btn small', style: 'flex:1', onclick: () => popMenu(addBtn, [
    { label: 'PV-String', icon: icon('pv', 16), onClick: () => add('pv') },
    { label: 'Solar-String', icon: icon('sol', 16), onClick: () => add('sol') },
  ]) }, icon('plus', 14), 'String');

  const box = h('div', { class: 'pstack' },
    h('div', { class: 'phead' },
      h('div', { class: 'phead-t' }, h('b', {}, 'Strings'), h('span', { class: free ? 'warn-text' : '' }, free ? `${free} Modul${free > 1 ? 'e' : ''} ohne String` : 'Alle Module zugeordnet'))),
    h('div', { style: 'padding:0 16px 12px; display:flex; flex-direction:column; gap:6px' },
      ...(rows.length ? rows : [h('p', { class: 'pnote' }, 'Noch keine Strings. Lege einen an und klicke dann die Module an.')]),
      h('div', { class: 'row', style: 'flex-wrap:nowrap; gap:6px' }, addBtn,
        act ? moreBtn([
          { label: `Alle Module aus ${act.name} entfernen`, onClick: () => c.change(() => clearString(d, act.name)) },
          (strDef(d, act.kind, act.name).pattern ?? 'click') === 'click' ? { label: 'Neu nummerieren (Feldreihenfolge)', onClick: () => c.change(() => renumber(d, act.name)) } : null,
          null,
          { label: `String ${act.name} löschen`, icon: icon('trash', 16), danger: true, onClick: async () => {
            if (!(await confirm(`String ${act.name} löschen? Seine Module haben danach keinen String.`))) return;
            c.change(() => deleteString(d, act.kind, act.name));
            c.activeString = null;
            c.refresh();
          } },
        ], 'Aktionen für den aktiven String') : null)),
  );

  if (act) {
    const info = list.find(s => s.name === act.name && s.kind === act.kind)!;
    const def = strDef(d, act.kind, act.name);
    const set = (patch: Parameters<typeof updateStrDef>[3]) => c.change(() => updateStrDef(d, act.kind, act.name, patch));
    const cur = colorOf(colors, act.kind, act.name).stroke;
    const pat = def.pattern ?? 'click';
    const patName = { click: 'Klick-Reihenfolge', snake: 'Schlange', rows: 'Reihenweise' }[pat];
    const cornerName = CORNERS.find(x => x[0] === (def.corner ?? 'tl'))![1];
    const nameField = ptxt(act.name, v => {
      if (!v || v === act.name) return;
      if (list.some(s => s.name === v)) { toast('Diesen Namen gibt es schon.', 'error'); c.refresh(); return; }
      const from = act.name;
      c.change(() => renameString(d, act.kind, from, v));
      c.activeString = { name: v, kind: act.kind };
      c.refresh();
    }, 'Präfix (Name)');
    box.append(acc('s-num', `${act.name} · Nummerierung`, pat === 'click' ? `${patName} · ab ${def.start ?? 1}` : `${patName} ab ${cornerName}`, [
      prow('Präfix · Start', [nameField, pnum(def.start ?? 1, '', { min: 0, max: 999, label: 'Startnummer' }, v => set({ start: Math.round(v) }))],
        `Beschriftung der Module: ${act.name}-${String(def.start ?? 1).padStart(2, '0')}, ${act.name}-${String((def.start ?? 1) + 1).padStart(2, '0')} …`),
      prow('Art', segmented<NumPattern>([['click', 'Klick'], ['snake', 'Schlange'], ['rows', 'Reihen']], pat, v => set({ pattern: v }), 'Nummerierung'),
        'Klick: in der Reihenfolge, in der du die Module anklickst. Schlange: Reihen abwechselnd hin und zurück. Reihen: jede Reihe in gleicher Richtung.'),
      pat === 'click' ? null : prow('Beginn', [psel(CORNERS.map(([v, l]) => ({ value: v, label: l })), def.corner ?? 'tl', v => set({ corner: v }), 'Beginn'),
        h('button', { class: 'btn small' + (def.reverse ? ' primary' : ''), title: 'Reihenfolge umdrehen', 'aria-pressed': String(!!def.reverse), onclick: () => set({ reverse: !def.reverse }) }, '⇄')]),
      prow('Farbe', h('div', { class: 'color-grid compact', role: 'radiogroup', 'aria-label': 'Stringfarbe' }, ...STRING_PALETTE.map(col => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(col === cur), 'aria-label': `Farbe ${col}`,
        class: 'color-dot' + (col === cur ? ' on' : ''), style: `background:${col}`,
        onclick: () => c.change(() => { d.colors = { ...(d.colors ?? {}), [`${act.kind}|${act.name}`]: col }; }),
      })))),
      h('span', { class: 'muted', style: 'font-size:12px' }, `${info.count} Module in ${act.name}`),
    ]));

    if (act.kind === 'pv') {
      const invs = d.inverters ?? [];
      const ck = checks.get(`pv|${act.name}`);
      const inst = invs.find(x => x.id === def.inv);
      const lim = ck?.limits;
      const warn = ck?.warnings ?? [];
      box.append(acc('s-wr', `${act.name} · Wechselrichter`, inst ? `${inst.name} · MPPT ${MPPT_LABEL(def.mppt ?? 0)}${lim ? ` · ${lim.min}–${lim.max}` : ''}` : 'nicht zugeordnet', [
        invs.length ? prow('Eingang', [
          psel([{ value: '', label: '– keiner –' }, ...invs.map(x => ({ value: x.id, label: `${x.name} · ${x.model.modell}` }))], def.inv ?? '', v => set({ inv: v || undefined, mppt: 0 }), 'Wechselrichter'),
          inst ? psel(Array.from({ length: inst.model.mppt }, (_, i) => ({ value: String(i), label: MPPT_LABEL(i) })), String(def.mppt ?? 0), v => set({ mppt: Number(v) }), 'MPPT-Eingang') : null,
        ]) : h('p', { class: 'pnote' }, 'Unten unter „Anlage“ zuerst einen Wechselrichter hinzufügen.'),
        lim ? prow('Grenzen', h('span', { class: 'pfield', style: 'padding:0 10px' }, `${lim.min} – ${lim.max} Module`),
          lim.fixed ? 'Fest eingetragen in der Datenbank.' : `Voc bei ${db.montage.tMin} °C: ${lim.vocCold.toFixed(1).replace('.', ',')} V · Vmp bei ${db.montage.tMax} °C: ${lim.vmpHot.toFixed(1).replace('.', ',')} V`) : null,
        warn.length ? h('p', { class: 'pnote warn' }, warn.join(' ')) : null,
      ], true, warn.length > 0));
    }
  }

  // Anlage: PV-Modul und Wechselrichter mit Seriennummer (einmal pro Projekt)
  const invs = d.inverters ?? [];
  const addInv = () => c.change(() => {
    const model = db.wechselrichter[0];
    if (!model) return;
    const n = (d.inverters ?? []).length + 1;
    d.inverters = [...(d.inverters ?? []), { id: uid(), name: `WR${n}`, model: { ...model }, serial: '' }];
  });
  box.append(acc('s-anlage', 'Anlage', [d.pvModule ? `${d.pvModule.wp} Wp` : 'kein Modul', `${invs.length} WR`].join(' · '), [
    moduleSelect(c, db),
    ...invs.map(inst => {
      const modelOpts = db.wechselrichter.map(m => ({ value: m.id, label: `${invName(m)}${m.hybrid ? ' (Hybrid)' : ''}` }));
      if (!db.wechselrichter.some(m => m.id === inst.model.id)) modelOpts.push({ value: inst.model.id, label: `${invName(inst.model)} (im Projekt)` });
      return h('div', { class: 'inv-card' },
        h('div', { class: 'row', style: 'flex-wrap:nowrap; gap:6px' },
          h('span', { style: 'width:64px; flex:none' }, ptxt(inst.name, v => { if (v) c.change(() => { inst.name = v; }); }, 'Bezeichnung')),
          h('span', { style: 'flex:1; min-width:0' }, psel(modelOpts, inst.model.id, v => { const m = db.wechselrichter.find(x => x.id === v); if (m) c.change(() => { inst.model = { ...m }; }); }, `Modell ${inst.name}`)),
          moreBtn([{ label: `${inst.name} entfernen`, icon: icon('trash', 16), danger: true, onClick: async () => {
            if (!(await confirm(`${inst.name} aus der Anlage entfernen?`))) return;
            c.change(() => {
              d.inverters = (d.inverters ?? []).filter(x => x.id !== inst.id);
              d.strDefs = (d.strDefs ?? []).map(s => s.inv === inst.id ? { ...s, inv: undefined } : s);
            });
          } }])),
        ptxt(inst.serial, v => c.change(() => { inst.serial = v; }), `Seriennummer ${inst.name}`, 'Seriennummer'));
    }),
    db.wechselrichter.length
      ? h('button', { class: 'btn small', style: 'align-self:flex-start', onclick: addInv }, icon('plus', 14), 'Wechselrichter')
      : h('p', { class: 'pnote' }, 'Keine Wechselrichter in der Datenbank (Projektliste → Datenbank).'),
  ], !d.pvModule || !invs.length));
  return box;
}
