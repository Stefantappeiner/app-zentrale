/**
 * Materialberechnung Montagesystem für die PV-Module.
 * Annahme: zwei waagrechte Schienen je Modulreihe (quer zur Fallrichtung),
 * Module einer Reihe ohne Lücke bilden einen Schienenstrang.
 */
import { Database, ArticleKey, Bezug, BEZUG, SetItem, SheetRef, setFor } from './db';
import {
  Drawing, axes, dot, footprint, rafterPositions, optimizedModules, optimizerAreas, allModules, numbering, len, sub, RoofArea, material,
} from './drawing/model';

export interface MaterialRow { key: string; name: string; hersteller: string; artnr: string; menge: number; einheit: string; hinweis: string; datenblatt?: SheetRef }
/** Gruppe der Materialliste „nach Dachfläche“. */
export interface MaterialGroup { title: string; sub: string; rows: MaterialRow[] }
export interface MaterialResult { rows: MaterialRow[]; groups: MaterialGroup[]; railMeters: number; runs: number; modules: number; setBases: Map<string, Bases> }

interface Run { lengthM: number; uStart: number; uEnd: number; area: RoofArea | undefined; modules: number }

export type Bases = Record<Bezug, number>;
const zero = (): Bases => ({ modul: 0, reihe: 0, befest: 0, schiene: 0, schieneM: 0, stoss: 0, ende: 0, endklemme: 0, mittelklemme: 0, flaeche: 0, anlage: 0 });

export function computeMaterial(d: Drawing, db: Database): MaterialResult {
  const m = db.montage;
  const runs: Run[] = [];
  const setOf = (area: RoofArea | undefined) => setFor(m, area);

  for (const fd of d.fields) {
    if (fd.kind !== 'pv') continue;
    const area = d.areas.find(a => a.id === fd.areaId);
    const over = (setOf(area)?.ueberstand ?? m.ueberstand) / 1000;
    const { u } = axes(fd.fall);
    const { su, gu } = footprint(fd, fd.slope);
    const removed = new Set(fd.removed);
    const u0 = dot(fd.origin, u);
    for (let r = 0; r < fd.rows; r++) {
      let c = 0;
      while (c < fd.cols) {
        if (removed.has(`${r},${c}`)) { c++; continue; }
        let e = c;
        while (e + 1 < fd.cols && !removed.has(`${r},${e + 1}`)) e++;
        const n = e - c + 1;
        const start = u0 + c * (su + gu) - over, end = u0 + c * (su + gu) + n * su + (n - 1) * gu + over;
        runs.push({ lengthM: end - start, uStart: start, uEnd: end, area, modules: n });
        c = e + 1;
      }
    }
  }
  for (const s of d.singles) {
    if (s.kind !== 'pv') continue;
    const area = d.areas.find(a => a.id === s.areaId);
    const over = (setOf(area)?.ueberstand ?? m.ueberstand) / 1000;
    const { u } = axes(s.fall);
    const { su } = footprint(s, s.slope);
    const cu = dot(s.center, u);
    runs.push({ lengthM: su + 2 * over, uStart: cu - su / 2 - over, uEnd: cu + su / 2 + over, area, modules: 1 });
  }

  // Bezugsgrößen je Dachfläche
  const perArea = new Map<string, { area: RoofArea | undefined; b: Bases }>();
  let railM = 0, modules = 0;
  for (const r of runs) {
    const set = setOf(r.area);
    const key = r.area?.id ?? '';
    const g = perArea.get(key) ?? perArea.set(key, { area: r.area, b: { ...zero(), flaeche: 1 } }).get(key)!;
    const b = g.b;
    const railLen = (set?.schienenLaenge ?? m.schienenLaenge) / 1000;
    const hakenAbstand = set?.hakenAbstand ?? m.hakenAbstand;
    modules += r.modules;
    const pieces = Math.ceil(r.lengthM / railLen - 1e-6);
    b.modul += r.modules;
    b.reihe += 1;
    b.schiene += 2 * pieces;
    b.stoss += 2 * (pieces - 1);
    b.schieneM += 2 * r.lengthM;
    railM += 2 * r.lengthM;
    b.ende += 4;
    b.endklemme += 4;
    b.mittelklemme += 2 * (r.modules - 1);
    // Befestigungspunkte je Schiene: Sparren unter dem Strang, nur jeder n-te (max. Hakenabstand)
    let perRail: number;
    const rafters = r.area?.rafter ? rafterPositions(r.area).filter(t => t >= r.uStart && t <= r.uEnd) : [];
    if (rafters.length) {
      const step = Math.max(1, Math.floor(hakenAbstand / r.area!.rafter!.spacing / 10));
      perRail = Math.max(2, Math.ceil((rafters.length - 1) / step) + 1);
    } else {
      perRail = Math.max(2, Math.ceil(r.lengthM / (hakenAbstand / 1000)) + 1);
    }
    b.befest += 2 * perRail;
  }

  // Positionen der Montagesätze je Dachfläche
  const groups: MaterialGroup[] = [];
  const usedSets = new Set<string>();
  const qty = (base: number, it: SetItem) => Math.ceil(base * it.faktor * (1 + (it.reserve || 0) / 100) - 1e-9);
  const cover = (a: RoofArea | undefined) => a?.type === 'carport' ? 'Carport' : a?.type === 'ueberdachung' ? 'Überdachung' : material(a?.material).label;
  const setBases = new Map<string, Bases>();
  for (const { area, b } of perArea.values()) {
    const set = setOf(area);
    if (!set) continue;
    const acc = setBases.get(set.id) ?? setBases.set(set.id, zero()).get(set.id)!;
    for (const k of Object.keys(b) as Bezug[]) acc[k] += b[k];
    acc.anlage = 1;
    const rows: MaterialRow[] = [];
    for (const it of set.items) {
      if (it.bezug === 'anlage') { usedSets.add(set.id); continue; }
      const menge = qty(b[it.bezug], it);
      if (menge > 0) rows.push({ key: it.id, name: it.name, hersteller: it.hersteller, artnr: it.artnr, menge, einheit: it.einheit, datenblatt: it.datenblatt,
        hinweis: hint(it, b) });
    }
    groups.push({ title: area?.name || 'Ohne Dachfläche', sub: `${cover(area)} · Satz „${set.name}“ · ${b.modul} Module`, rows });
  }
  const pauschal: MaterialRow[] = [];
  for (const id of usedSets) {
    const set = m.saetze.find(x => x.id === id)!;
    for (const it of set.items) if (it.bezug === 'anlage') { const menge = qty(1, it); if (menge > 0) pauschal.push({ key: it.id, name: it.name, hersteller: it.hersteller, artnr: it.artnr, menge, einheit: it.einheit, hinweis: 'pauschal', datenblatt: it.datenblatt }); }
  }
  const nRuns = runs.length;

  // Kabel: je String Hin- und Rückleitung zum Wechselrichter, dazu Sprünge zwischen weit entfernten Modulen
  const strs = new Map<string, ReturnType<typeof allModules>>();
  for (const mod of allModules(d)) {
    if (mod.kind !== 'pv' || !mod.string) continue;
    (strs.get(mod.string) ?? strs.set(mod.string, []).get(mod.string)!).push(mod);
  }
  const labels = numbering(d);
  let kabel = 0, stecker = 0;
  for (const list of strs.values()) {
    list.sort((a, b) => (labels.get(a.key) ?? '').localeCompare(labels.get(b.key) ?? '', 'de', { numeric: true }));
    kabel += 2 * m.kabelweg;
    stecker += 2;
    for (let i = 1; i < list.length; i++) {
      const dist = len(sub(list[i].center, list[i - 1].center));
      if (dist > 2.5) { kabel += dist; stecker += 1; } // Modulkabel reichen nicht
    }
  }
  kabel = Math.ceil(kabel * (1 + m.kabelZuschlag / 100));
  const erdkabel = runs.length ? Math.ceil(m.kabelweg + railM / 4) : 0;

  // Anlage: Kabel, Stecker, Erdung, Optimierer
  const anl: MaterialRow[] = [...pauschal];
  const art = (k: ArticleKey, menge: number, hinweis: string) => {
    if (!menge) return;
    const a = m.artikel[k];
    anl.push({ key: k, name: a.name, hersteller: a.hersteller, artnr: a.artnr, menge, einheit: a.einheit, hinweis, datenblatt: a.datenblatt });
  };
  // Optimierer: einer je PV-Modul mit Optimierer, dazu 1 CCA je Anlage und TAP je Wechselrichter
  // plus 1 TAP je weiterem Modulfeld (Dachflügel / Carport)
  const nOpt = optimizedModules(d).length;
  if (nOpt && d.optimizer) {
    const o = db.optimierer.find(x => x.id === d.optimizer!.id) ?? d.optimizer;
    anl.push({ key: 'optimierer', name: o.modell, hersteller: o.hersteller, artnr: o.artnr ?? '', menge: nOpt, einheit: 'Stk', hinweis: 'je Modul mit Optimierung' });
  }
  art('kabel', kabel, `geschätzt, Kabelweg ${m.kabelweg} m + ${m.kabelZuschlag} %`);
  art('stecker', stecker, 'geschätzt');
  art('erdkabel', erdkabel, 'geschätzt');
  if (nOpt && d.optimizer) {
    const felder = optimizerAreas(d);
    const wr = Math.max(1, (d.inverters ?? []).length);
    art('cca', 1, 'je Anlage');
    art('tap', wr + Math.max(0, felder - 1), `${wr} je Wechselrichter${felder > 1 ? ` + ${felder - 1} für weitere Modulfelder` : ''}`);
  }
  if (anl.length) groups.push({ title: 'Anlage', sub: 'Kabel, Stecker, Erdung, Optimierer', rows: anl });

  // Zusammengefasst: gleiche Artikel (Hersteller + Art.-Nr. bzw. Name) addieren
  const merged = new Map<string, MaterialRow>();
  for (const g of groups) for (const r of g.rows) {
    const k = `${r.hersteller}|${r.artnr || r.name}|${r.einheit}`;
    const x = merged.get(k);
    if (x) { x.menge += r.menge; if (x.hinweis !== r.hinweis) x.hinweis = ''; }
    else merged.set(k, { ...r });
  }
  const rows = [...merged.values()];
  return { rows, groups, railMeters: railM, runs: nRuns, modules, setBases };
}

function hint(it: SetItem, b: Bases): string {
  const lab = BEZUG.find(x => x[0] === it.bezug)?.[1] ?? '';
  const f = it.faktor !== 1 ? `${String(it.faktor).replace('.', ',')} × ` : '';
  const base = it.bezug === 'schieneM' ? `${b.schieneM.toFixed(1).replace('.', ',')} m` : String(b[it.bezug]);
  return `${f}${lab} (${base})${it.reserve ? ` + ${it.reserve} %` : ''}`;
}
