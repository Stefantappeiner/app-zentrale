/** Reiter „Eigenschaften“: Auswahl bearbeiten oder Einstellungen für neue Module. */
import { h, segmented, acc, prow, pnum, ptxt, psel, phead, moreBtn } from '../ui';
import { icon } from '../icons';
import { DrawingController, fmtM } from './controller';
import {
  ModuleSpec, Kind, ModuleField, SingleModule, RoofArea, compass, ringArea, lineLength, syncAreaModules,
  MATERIALS, stringColors, colorOf, openingGeom, openingRing, areaAt, areaAngle, moduleString, fieldModules,
  ROOF_TYPES, RoofType, Drawing, strings,
} from './model';
import { Database, invName, setFor } from '../db';

const pdel = (label: string, fn: () => void, disabled = false) => disabled ? null : { label, icon: icon('trash', 16), danger: true, onClick: fn };

let openStrings: () => void = () => {};

/** String-Auswahl für Feld bzw. Einzelmodul (Standard-String neuer/zugeordneter Module). */
function stringRow(c: DrawingController, kind: Kind, def: string, keys: string[], setDef: (v: string) => void) {
  const colors = stringColors(c.d);
  const names = new Set(strings(c.d).filter(x => x.kind === kind).map(x => x.name));
  names.add(def);
  const opts = [...names].sort((a, b) => a.localeCompare(b, 'de', { numeric: true })).map(n => ({ value: n, label: n, swatch: colorOf(colors, kind, n).stroke }));
  const counts = new Map<string, number>();
  for (const k of keys) { const sn = moduleString(c.d, k, def); if (sn) counts.set(sn, (counts.get(sn) ?? 0) + 1); }
  const sum = [...counts].map(([n, cnt]) => `${n} · ${cnt}`).join(', ') || '–';
  return acc('p-string', 'String', sum, [
    prow('String', psel(opts, def, v => setDef(v), 'String'), 'Gilt für alle Module des Felds, die keinen eigenen String haben. Einzelne Module ordnest du im Reiter Strings zu.'),
    prow('', h('button', { class: 'btn small', onclick: () => openStrings() }, 'Im Reiter Strings zuordnen')),
  ]);
}

const kindSeg = (value: Kind, apply: (v: Kind) => void) => segmented<Kind>([['pv', 'PV'], ['sol', 'Solar']], value, apply, 'Modultyp');

function moduleAcc(spec: ModuleSpec & { kind?: Kind }, apply: (fn: () => void) => void, withKind: Kind | null, setKind?: (v: Kind) => void) {
  return acc('p-modul', 'Modul', `${withKind ? (withKind === 'pv' ? 'PV' : 'Solar') + ' · ' : ''}${spec.modW} × ${spec.modL} · ${spec.portrait ? 'hoch' : 'quer'}`, [
    withKind && setKind ? prow('Art', kindSeg(withKind, setKind)) : null,
    prow('Größe', [pnum(spec.modW, 'mm', { min: 200, max: 3000, label: 'Breite' }, v => apply(() => { spec.modW = v; })), pnum(spec.modL, 'mm', { min: 200, max: 3000, label: 'Länge' }, v => apply(() => { spec.modL = v; }))], 'Breite × Länge des Moduls in mm (echte Maße; auf geneigten Dächern wird automatisch projiziert).'),
    prow('Ausrichtung', segmented<'hoch' | 'quer'>([['hoch', 'Hoch'], ['quer', 'Quer']], spec.portrait ? 'hoch' : 'quer', v => apply(() => { spec.portrait = v === 'hoch'; }), 'Lage')),
  ]);
}

/** PV-Modul der Anlage (Datenbank) als kompakte Zeile. */
export function moduleRow(c: DrawingController, db: Database) {
  const d: Drawing = c.d;
  const cur = d.pvModule;
  const opts = [{ value: '', label: '– kein Modul gewählt –' }, ...db.module.map(m => ({ value: m.id, label: `${invName(m)} · ${m.wp} Wp` }))];
  if (cur && !db.module.some(m => m.id === cur.id)) opts.push({ value: cur.id, label: `${invName(cur)} (im Projekt)` });
  return prow('PV-Modul', psel(opts, cur?.id ?? '', v => {
    const m = db.module.find(x => x.id === v);
    c.change(() => {
      if (!m) { delete d.pvModule; return; }
      d.pvModule = { ...m };
      d.defaults.modW = m.breite; d.defaults.modL = m.laenge;
    });
  }, 'PV-Modul aus Datenbank'), 'Aus der Datenbank (Projektliste → Datenbank). Liefert kWp, Maße für neue Module und die Werte für die Stringgrenzen.');
}

/** Für den Reiter Strings: gleiche Auswahl, als eigenes Element. */
export function moduleSelect(c: DrawingController, db: Database) { return moduleRow(c, db); }

export function buildPanel(c: DrawingController, db: Database, onDefaults: () => void, onOpenStrings?: () => void): HTMLElement {
  if (onOpenStrings) openStrings = onOpenStrings;
  const box = h('div', { class: 'pstack' });
  const d = c.d;

  if (c.eaveArea) {
    box.append(phead(icon('roof', 18), 'area', 'Traufkante wählen', 'Unteren Dachrand anklicken'),
      h('div', { style: 'padding:0 16px; display:flex; flex-direction:column; gap:10px' },
        h('p', { class: 'pnote' }, 'Klick auf den unteren Rand (Traufe) der markierten Fläche. Daraus ergeben sich Fallrichtung und Ausrichtung der Module.'),
        h('button', { class: 'btn', onclick: () => c.cancel() }, 'Abbrechen')));
    return box;
  }

  const sel = c.selected;
  const item = c.find(sel);
  const ch = (fn: () => void) => c.change(fn);

  if (sel && item) {
    if (sel.type === 'area') {
      const a = item as RoofArea;
      const grund = ringArea(a.ring);
      const nMod = d.fields.filter(f => f.areaId === a.id).length + d.singles.filter(s => s.areaId === a.id).length;
      const typ = a.type ?? 'haus';
      const typName = ROOF_TYPES.find(t => t[0] === typ)![1];
      const lockBtn = h('button', {
        class: 'lock-btn' + (a.locked ? ' on' : ''), 'aria-pressed': String(!!a.locked),
        title: a.locked ? 'Gesperrt – klicken zum Entsperren' : 'Sperren, damit er nicht versehentlich verschoben wird',
        'aria-label': a.locked ? 'Dachflügel entsperren' : 'Dachflügel sperren',
        onclick: () => ch(() => { a.locked = !a.locked; }),
      }, icon(a.locked ? 'lock' : 'unlock', 18));
      const r = a.rafter ?? { spacing: 100, offset: 0 };
      const mat = MATERIALS.find(m => m.id === (a.material ?? 'none')) ?? MATERIALS[0];
      box.append(
        phead(icon(typ === 'haus' ? 'roof' : 'carport', 18), 'area', a.name, `${typName} · ${a.slope}° · ${compass(a.fall)}${a.locked ? ' · gesperrt' : ''}`,
          [lockBtn, moreBtn([pdel(typ === 'haus' ? 'Dachflügel löschen' : 'Carport löschen', () => c.deleteSelected(), !!a.locked)])]),
        acc('p-form', 'Form', `${typName} · ${a.slope}° · ${compass(a.fall).split(' ')[0]}`, [
          prow('Art', segmented<RoofType>([['haus', 'Haus'], ['carport', 'Carport'], ['ueberdachung', 'Überd.']], typ, v => ch(() => { a.type = v; }), 'Art')),
          prow('Name', ptxt(a.name, v => { if (v) ch(() => { a.name = v; }); }, 'Name')),
          prow('Neigung', pnum(a.slope, '°', { min: 0, max: 75, step: 0.5, label: 'Neigung' }, v => ch(() => { a.slope = v; syncAreaModules(d, a); }))),
          prow('Traufe', [h('span', { class: 'pfield', style: 'padding:0 10px' }, compass(a.fall)), h('button', { class: 'btn small', onclick: () => c.startEavePick(a.id) }, 'neu wählen')],
            'Die Traufe ist der untere Dachrand. Sie bestimmt Fallrichtung und Ausrichtung der Module.'),
        ]),
        acc('p-sparren', typ === 'haus' ? 'Sparren' : 'Träger', `${r.spacing} cm · ab ${r.offset} cm`, [
          prow('Abstand', pnum(r.spacing, 'cm', { min: 20, max: 300, label: 'Abstand' }, v => ch(() => { a.rafter = { ...r, spacing: v }; }))),
          prow(typ === 'haus' ? 'Erster' : 'Erster', pnum(r.offset, 'cm', { min: 0, max: 300, label: 'Erster' }, v => ch(() => { a.rafter = { ...r, offset: v }; })),
            `Gemessen ab der linken Ortgangkante (von unten gesehen). Wird im Plan gezeichnet und für die ${typ === 'haus' ? 'Dachhaken' : 'Befestigungspunkte'} in der Materialliste verwendet.`),
        ]),
        (() => {
          const auto = setFor(db.montage, { ...a, mountSet: undefined });
          const cur = a.mountSet ? db.montage.saetze.find(x => x.id === a.mountSet) : undefined;
          const shown = cur ?? auto;
          return acc('p-eindeckung', 'Eindeckung', `${mat.label}${shown ? ` · ${shown.name}` : ''}`, [
            prow('Material', psel(MATERIALS.map(m => ({ value: m.id, label: m.label, swatch: m.fill })), mat.id, v => ch(() => { a.material = v; }), 'Dacheindeckung')),
            prow('Montagesatz', psel([{ value: '', label: `${auto?.name ?? 'Standard'} (auto)` }, ...db.montage.saetze.map(x => ({ value: x.id, label: x.name }))],
              cur ? cur.id : '', v => ch(() => { a.mountSet = v || undefined; }), 'Montagesatz'),
              'Wird über die Eindeckung gewählt. Nur ändern, wenn diese Fläche anders montiert wird. Sätze bearbeiten: Datenbank → Montage.'),
          ]);
        })(),
        acc('p-flaeche', 'Fläche', `${fmtA(grund)} · schräg ${fmtA(grund / Math.cos((a.slope * Math.PI) / 180))}`, [
          h('p', { class: 'pnote' }, `Grundfläche ${fmtA(grund)} · Dachfläche schräg ${fmtA(grund / Math.cos((a.slope * Math.PI) / 180))}${nMod ? ` · ${nMod} Modulgruppe(n) darauf` : ''}`),
        ], false));
    } else if (sel.type === 'field') {
      const fd = item as ModuleField;
      const area = d.areas.find(x => x.id === fd.areaId);
      const toggling = c.toggleField === fd.id;
      const count = fd.cols * fd.rows - fd.removed.length;
      box.append(
        phead(icon('field', 18), fd.kind, 'Modulfeld', `${count} Module · ${area ? area.name : `ohne Dachflügel · ${fd.slope}°`}`, [moreBtn([pdel('Modulfeld löschen', () => c.deleteSelected())])]),
        moduleAcc(fd, ch, fd.kind, v => ch(() => { fd.kind = v; })),
        acc('p-raster', 'Raster', `${fd.cols} × ${fd.rows} · ${fd.gap} mm${fd.removed.length ? ` · ${fd.removed.length} entfernt` : ''}`, [
          prow('Spalten · Reihen', [
            pnum(fd.cols, '', { min: 1, max: 200, label: 'Spalten' }, v => ch(() => { fd.cols = v; fd.removed = fd.removed.filter(k => +k.split(',')[1] < v); })),
            pnum(fd.rows, '', { min: 1, max: 200, label: 'Reihen' }, v => ch(() => { fd.rows = v; fd.removed = fd.removed.filter(k => +k.split(',')[0] < v); }))]),
          prow('Abstand', pnum(fd.gap, 'mm', { min: 0, max: 500, label: 'Abstand' }, v => ch(() => { fd.gap = v; }))),
          prow('Module', h('button', { class: toggling ? 'btn primary small' : 'btn small', onclick: () => c.setToggleField(toggling ? null : fd.id) }, toggling ? 'Fertig' : 'einzeln an/aus'),
            'Module anklicken, um sie zu entfernen oder zurückzuholen, z. B. um Kamine herum.'),
          area ? null : prow('Neigung', pnum(fd.slope, '°', { min: 0, max: 75, step: 0.5, label: 'Neigung' }, v => ch(() => { fd.slope = v; }))),
        ]),
        stringRow(c, fd.kind, fd.string, fieldModules(fd).filter(m => !m.removed).map(m => m.key), v => ch(() => { fd.string = v; })));
    } else if (sel.type === 'single') {
      const s = item as SingleModule;
      box.append(
        phead(icon(s.kind, 18), s.kind, s.kind === 'pv' ? 'PV-Modul' : 'Solarmodul', `String ${s.string}`, [moreBtn([pdel('Modul löschen', () => c.deleteSelected())])]),
        moduleAcc(s, ch, s.kind, v => ch(() => { s.kind = v; })),
        stringRow(c, s.kind, s.string, [s.id], v => ch(() => { s.string = v; })));
    } else if (sel.type === 'line') {
      box.append(phead(icon('line', 18), '', 'Dachlinie', `Länge ${fmtM(lineLength(item.coords))}`, [moreBtn([pdel('Linie löschen', () => c.deleteSelected())])]),
        h('div', { style: 'padding:0 16px' }, h('p', { class: 'pnote' }, 'Punkte ziehen ändert den Verlauf. Auf eine Kante ziehen fügt einen Punkt ein.')));
    } else if (sel.type === 'opening') {
      const g = openingGeom(item.ring);
      const deg = Math.round((((g.angle * 180) / Math.PI) % 360 + 360) % 360 * 10) / 10;
      const setG = (patch: Partial<typeof g>) => ch(() => { item.ring = openingRing({ ...g, ...patch }); });
      const area = areaAt(d, g.center);
      box.append(phead(icon('chimney', 18), '', 'Kamin / Öffnung', `${fmtLen(g.w)} × ${fmtLen(g.l)} m · ${deg}°`, [moreBtn([pdel('Kamin löschen', () => c.deleteSelected())])]),
        acc('p-kamin', 'Größe und Drehung', `${fmtLen(g.w)} × ${fmtLen(g.l)} m · ${deg}°`, [
          prow('Größe', [pnum(Math.round(g.w * 100) / 100, 'm', { min: 0.1, max: 20, step: 0.05, label: 'Breite' }, v => setG({ w: v })), pnum(Math.round(g.l * 100) / 100, 'm', { min: 0.1, max: 20, step: 0.05, label: 'Länge' }, v => setG({ l: v }))]),
          prow('Winkel', [pnum(deg, '°', { min: -360, max: 360, step: 0.5, label: 'Winkel' }, v => setG({ angle: (v * Math.PI) / 180 })),
            area ? h('button', { class: 'btn small', title: 'An Dachflügel ausrichten', onclick: () => setG({ angle: areaAngle(area) }) }, 'am Dach') : null],
            'Drehen geht auch am runden Griff in der Karte (mit Umschalt in 15°-Schritten).'),
        ]));
    }
    return box;
  }

  // Reiter Module ohne Auswahl bzw. Werkzeug Feld / PV / Solar: PV-Modul der Anlage und Werte für neue Module
  if (c.editMode === 'mod' || c.tool === 'field' || c.tool === 'pv' || c.tool === 'sol') {
    const def = d.defaults;
    const chd = (fn: () => void) => { fn(); c.render(); onDefaults(); };
    const m = d.pvModule;
    box.append(
      phead(icon('pv', 18), 'pv', 'Module', m ? `${invName(m)} · ${m.wp} Wp` : 'Kein PV-Modul gewählt'),
      acc('p-anlage-modul', 'PV-Modul der Anlage', m ? `${m.wp} Wp` : 'nicht gewählt', [moduleRow(c, db)], true, !m),
      acc('p-neu', 'Neue Module', `${def.kind === 'pv' ? 'PV' : 'Solar'} · ${def.modW} × ${def.modL} · ${def.portrait ? 'hoch' : 'quer'}`, [
        prow('Art', kindSeg(def.kind, v => chd(() => { def.kind = v; }))),
        prow('Größe', [pnum(def.modW, 'mm', { min: 200, max: 3000, label: 'Breite' }, v => chd(() => { def.modW = v; })), pnum(def.modL, 'mm', { min: 200, max: 3000, label: 'Länge' }, v => chd(() => { def.modL = v; }))],
          'Echte Modulmaße. Wird beim Wählen des PV-Moduls automatisch gesetzt.'),
        prow('Ausrichtung', segmented<'hoch' | 'quer'>([['hoch', 'Hoch'], ['quer', 'Quer']], def.portrait ? 'hoch' : 'quer', v => chd(() => { def.portrait = v === 'hoch'; }), 'Lage')),
        prow('Abstand', pnum(def.gap, 'mm', { min: 0, max: 500, label: 'Abstand' }, v => chd(() => { def.gap = v; })), 'Abstand zwischen den Modulen in einem Feld.'),
        prow('String', [ptxt(def.stringPv, v => { if (v) chd(() => { def.stringPv = v; }); }, 'String PV', 'PV'), ptxt(def.stringSol, v => { if (v) chd(() => { def.stringSol = v; }); }, 'String Solar', 'Solar')],
          'Standard-String für neue PV- bzw. Solarmodule.'),
      ]),
      h('p', { class: 'pempty', style: 'padding:18px 16px' }, 'Modulfeld oder Modul anklicken, um es zu bearbeiten.'));
    return box;
  }

  box.append(h('div', { class: 'pempty' }, h('b', {}, 'Nichts ausgewählt'), 'Element in der Karte anklicken oder unten ein Werkzeug wählen.'));
  return box;
}

function fmtLen(m: number) { return m.toFixed(2).replace('.', ','); }

function fmtA(m2: number) { return `${m2.toFixed(1).replace('.', ',')} m²`; }
