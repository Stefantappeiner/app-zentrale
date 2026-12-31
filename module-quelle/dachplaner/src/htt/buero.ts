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
export const firmaOeffnen = () => (window as any).HTT_BUERO?.einstellungen?.('firma');

/** Materialliste beim HTT-Projekt ablegen (projekte.json „dach“), wie Elektroplan und Badplaner. */
export async function materialUebergeben(p: Project, mat: MaterialResult): Promise<boolean> {
  const T = (window as any).__TAURI__, inv = T.core.invoke, k = await kernPfad();
  const HTT = (window as any).HTT_DATEN;
  return HTT.sperre(k, async () => {
    const pf = await kernDatei('projekte.json'), x = pf?.eintraege?.find((e: any) => e.id === p.projekt);
    if (!x) return false;
    const n = moduleCount(p.drawing), datum = new Date().toISOString();
    x.dach = { plan: p.id, name: p.name, rev: (x.dach?.rev || 0) + 1, datum, module: n.total, kwp: p.drawing.pvModule ? Math.round(n.pv * p.drawing.pvModule.wp / 10) / 100 : 0,
      material: mat.rows.map(r => ({ text: [r.hersteller, r.name].filter(Boolean).join(' '), nr: r.artnr, menge: r.menge, e: r.einheit, hinweis: r.hinweis })) };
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
