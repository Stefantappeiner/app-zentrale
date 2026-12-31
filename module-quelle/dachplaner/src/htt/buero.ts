/** Gemeinsame Daten von HTT Büro: Firma, Projekte, Materialübergabe, Aufträge aus anderen Modulen. */
import type { Project, Settings } from '../types';
import type { MaterialResult } from '../material';
import { moduleCount } from '../drawing/model';
import { kernDatei, kernPfad, jn } from './tauri';

export interface HttProjekt { id: string; titel?: string; kundeName?: string; baustelle?: string; geloescht?: boolean; status?: string; geaendert?: string }

export async function mitFirma(s: Settings): Promise<Settings> {
  const f = (await kernDatei('firma.json'))?.daten;
  if (!f) return s;
  return { ...s, firma: f.firma || '', adresse: [f.strasse, [f.plz, f.ort].filter(Boolean).join(' ')].filter(Boolean).join(', '),
    telefon: f.tel || '', email: f.email || '', mwst: f.piva || '', logo: f.logo || undefined };
}
export async function httProjekte(): Promise<HttProjekt[]> {
  return (((await kernDatei('projekte.json'))?.eintraege ?? []) as HttProjekt[]).filter(p => !p.geloescht).sort((a, b) => b.id.localeCompare(a.id, 'de', { numeric: true }));
}
/** Liste aller Dachpläne für die Suche in HTT Büro (dachplaner\\plaene.json). */
export async function planListe(L: Project[], dazu = false) {
  const F = (window as any).__TAURI__.fs, d = jn(await kernPfad(), 'dachplaner');
  const neu = L.map(p => { const n = moduleCount(p.drawing); return { id: p.id, projekt: p.projekt || '', name: p.name, kunde: p.bauherr, ort: p.gemeinde || p.kg, parzelle: p.parcels.map(x => x.label).join(', ') || p.parzelle, module: n.total, geaendert: p.updatedAt }; });
  const alt = dazu ? ((await kernDatei('dachplaner\\plaene.json'))?.liste ?? []).filter((x: any) => !neu.some(n => n.id === x.id)) : [];
  await F.mkdir(d, { recursive: true });
  await F.writeTextFile(jn(d, 'plaene.json'), JSON.stringify({ liste: [...neu, ...alt] }));
}
/** Exportierte Dateien zusätzlich nach HTT-Daten\\Projekte\\<Nr> legen; „Dachplan_“ vorne, damit Projektseite und Mappe sie erkennen. */
export async function insProjekt(nr: string, files: { name: string; bytes: Uint8Array }[]): Promise<void> {
  const F = (window as any).__TAURI__.fs, d = jn(await kernPfad(), 'Projekte', nr);
  await F.mkdir(d, { recursive: true });
  for (const f of files) await F.writeFile(jn(d, 'Dachplan_' + f.name), f.bytes);
}
export const firmaOeffnen = () => (window as any).HTT_BUERO?.einstellungen?.('firma');

/** Module und Wechselrichter stehen im Original nicht in der Montageliste, gehören aber ins Angebot. */
function anlage(p: Project) {
  const m = p.drawing.pvModule, n = moduleCount(p.drawing), wr = new Map<string, number>();
  for (const w of p.drawing.inverters ?? []) { const k = `Wechselrichter ${w.model.hersteller} ${w.model.modell}`; wr.set(k, (wr.get(k) || 0) + 1); }
  return [...(n.pv ? [{ n: m ? `PV-Modul ${m.hersteller} ${m.modell}` : 'PV-Modul', nr: '', menge: n.pv, e: 'Stk' }] : []), ...(n.sol ? [{ n: 'Solarkollektor', nr: '', menge: n.sol, e: 'Stk' }] : []),
    ...[...wr].map(([k, menge]) => ({ n: k, nr: '', menge, e: 'Stk' }))];
}

/** Materialliste beim HTT-Projekt ablegen (projekte.json „dach“), wie Elektroplan und Badplaner. */
export async function materialUebergeben(p: Project, mat: MaterialResult): Promise<boolean> {
  const T = (window as any).__TAURI__, inv = T.core.invoke, k = await kernPfad();
  const HTT = (window as any).HTT_DATEN;
  return HTT.sperre(k, async () => {
    const pf = await kernDatei('projekte.json'), x = pf?.eintraege?.find((e: any) => e.id === p.projekt);
    if (!x) return false;
    const n = moduleCount(p.drawing), datum = new Date().toISOString();
    x.dach = { plan: p.id, name: p.name, rev: (x.dach?.rev || 0) + 1, datum, module: n.total, kwp: p.drawing.pvModule ? Math.round(n.pv * p.drawing.pvModule.wp / 10) / 100 : 0,
      material: [...anlage(p), ...mat.rows.map(r => ({ n: [r.hersteller, r.name].filter(Boolean).join(' '), nr: r.artnr, menge: r.menge, e: r.einheit }))] };
    x.dachGeaendert = pf.geaendert = datum;
    await inv('write_text', { path: jn(k, 'projekte.json'), data: JSON.stringify(pf, null, 1) });
    return true;
  });
}

// ---- Einmalige Übernahme aus dem Einzelprogramm PV-Dachplaner (kopieren, das Alte bleibt unberührt) ----
async function altOrte() {
  const T = (window as any).__TAURI__;
  return { projekte: jn(await T.path.documentDir(), 'PV-Dachplaner', 'Projekte'), daten: jn(await T.path.dataDir(), 'it.pvdachplaner.app') };
}
export async function altePruefen(): Promise<number> {
  const F = (window as any).__TAURI__.fs;
  try {
    const { datenDir } = await import('./tauri');
    if (await F.exists(jn(await datenDir(), 'uebernommen.json'))) return 0;
    const a = await altOrte();
    return (await F.exists(a.projekte)) ? (await F.readDir(a.projekte)).filter((e: any) => e.isDirectory).length : 0;
  } catch { return 0; }
}
export async function alteUebernehmen(nehmen: boolean): Promise<number> {
  const F = (window as any).__TAURI__.fs, { datenDir } = await import('./tauri');
  const a = await altOrte(), z = await datenDir();
  let n = 0;
  async function kopie(von: string, nach: string) {
    await F.mkdir(nach, { recursive: true });
    for (const e of await F.readDir(von)) {
      const s = jn(von, e.name), d = jn(nach, e.name);
      if (e.isDirectory) await kopie(s, d); else if (!(await F.exists(d))) await F.copyFile(s, d);
    }
  }
  if (nehmen) {
    for (const e of await F.readDir(a.projekte)) if (e.isDirectory) { await kopie(jn(a.projekte, e.name), jn(z, 'Projekte', e.name)); n++; }
    if (await F.exists(jn(a.daten, 'datenbank.json'))) { await F.mkdir(z, { recursive: true }); if (!(await F.exists(jn(z, 'datenbank.json')))) await F.copyFile(jn(a.daten, 'datenbank.json'), jn(z, 'datenbank.json')); }
    if (await F.exists(jn(a.daten, 'datenblaetter'))) await kopie(jn(a.daten, 'datenblaetter'), jn(z, 'datenblaetter'));
  }
  await F.mkdir(z, { recursive: true });
  await F.writeTextFile(jn(z, 'uebernommen.json'), JSON.stringify({ datum: new Date().toISOString(), projekte: n }));
  return n;
}
