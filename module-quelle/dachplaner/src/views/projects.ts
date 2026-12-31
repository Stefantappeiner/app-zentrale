import { h, toast, formDialog, fmtDate, popMenu } from '../ui';
import { icon } from '../icons';
import { Project, newProject } from '../types';
import {
  listProjects, saveProject, deleteProject, importProjectJson,
  confirmDialog,
} from '../platform';
import { moduleCount } from '../drawing/model';
import { showEditor } from './editor';
import { httProjekte, type HttProjekt, altePruefen, alteUebernehmen } from '../htt/buero';
import { openDatabase } from './database';
import { sendProject, absorbProducts } from './sendProject';
import { openSettings } from './settings';

export async function showProjects() {
  const app = document.getElementById('app')!;
  app.replaceChildren(h('div', { class: 'empty' }, 'Projekte werden geladen …'));
  let projects = await listProjects();
  let query = '';

  const listEl = h('div', { class: 'list' });
  const renderRows = () => {
    const q = query.toLowerCase();
    const rows = projects.filter(p => !q || [p.projekt, p.name, p.bauherr, p.gemeinde, p.kg, p.parzelle, ...p.parcels.map(x => x.label)].join(' ').toLowerCase().includes(q));
    const head = h('div', { class: 'list-row head' }, h('span', {}, 'Projekt'), h('span', {}, 'Ort'), h('span', {}, 'Module'), h('span', {}, 'Geändert'), h('span'), h('span'));
    if (!rows.length) {
      listEl.replaceChildren(head, h('div', { class: 'empty' }, projects.length ? 'Kein Projekt passt zur Suche.' : 'Noch kein Dachplan. Mit „Neuer Dachplan“ beginnen.'));
      return;
    }
    listEl.replaceChildren(head, ...rows.map(p => {
      const m = moduleCount(p.drawing);
      const ort = [p.gemeinde || p.kg, p.parcels.map(x => x.label).join(', ') || p.parzelle].filter(Boolean).join(' · ') || '–';
      const more: HTMLButtonElement = h('button', { class: 'icon-btn', title: 'Weitere Aktionen', 'aria-label': `Weitere Aktionen für ${p.name}`, onclick: () => popMenu(more, [
        { label: 'Duplizieren', icon: icon('copy', 16), onClick: () => duplicate(p) },
        { label: 'Als JSON senden', icon: icon('json', 16), onClick: () => exportJson(p) },
        null,
        { label: 'Löschen', icon: icon('trash', 16), danger: true, onClick: () => remove(p) },
      ]) }, icon('dots'));
      return h('div', { class: 'list-row' },
        h('div', { class: 'name', onclick: () => showEditor(p) }, h('b', {}, p.name), h('span', {}, [p.projekt, p.bauherr].filter(Boolean).join(' · ') || '–')),
        h('span', {}, ort),
        h('span', {}, m.total ? [m.pv ? `${m.pv} PV` : '', m.sol ? `${m.sol} Solar` : ''].filter(Boolean).join(' · ') : '–'),
        h('span', { class: 'muted' }, fmtDate(p.updatedAt)),
        h('button', { class: 'btn primary small', style: 'height:32px', onclick: () => showEditor(p) }, 'Öffnen'),
        more);
    }));
  };
  const reload = async () => { projects = await listProjects(); renderRows(); };

  const create = () => neuesProjekt();
  async function duplicate(p: Project) {
    const copy: Project = { ...structuredClone(p), id: crypto.randomUUID(), name: p.name + ' (Kopie)', createdAt: new Date().toISOString() };
    await saveProject(copy);
    toast('Kopie angelegt');
    reload();
  }
  async function exportJson(p: Project) { await sendProject(p); }
  async function remove(p: Project) {
    if (!(await confirmDialog(`Projekt „${p.name}“ mit allen Dateien löschen? Das kann nicht rückgängig gemacht werden.`))) return;
    await deleteProject(p);
    toast('Projekt gelöscht');
    reload();
  }
  async function importJson() {
    try {
      const p = await importProjectJson(projects);
      if (p) { toast(`„${p.name}“ importiert`); reload(); await absorbProducts(p); }
    } catch (e: any) { toast(e.message, 'error'); }
  }

  const search = h('input', { placeholder: 'Bauherr, Gemeinde, Parzelle', 'aria-label': 'Projekte suchen' });
  search.addEventListener('input', () => { query = search.value; renderRows(); });

  const banner = h('div', {});
  altePruefen().then(n => { if (n) banner.replaceChildren(h('div', { class: 'htt-hinweis' },
    h('span', {}, h('b', {}, `${n} Projekt${n === 1 ? '' : 'e'} aus dem Programm PV-Dachplaner gefunden. `), 'Projekte, Datenbank und Datenblätter werden kopiert, das alte Programm bleibt unverändert.'),
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn', onclick: async () => { await alteUebernehmen(false); banner.replaceChildren(); } }, 'Nicht übernehmen'),
    h('button', { class: 'btn primary', onclick: async () => { const k = await alteUebernehmen(true); banner.replaceChildren(); toast(`${k} Projekt${k === 1 ? '' : 'e'} übernommen`); reload(); } }, 'Übernehmen'))); });

  const mehr: HTMLButtonElement = h('button', { class: 'btn', style: 'height:36px', title: 'Weitere Aktionen', 'aria-label': 'Weitere Aktionen', onclick: () => popMenu(mehr, [
    { label: 'Datenbank (Module, Wechselrichter, Montage)', icon: icon('db', 16), onClick: () => openDatabase() },
    { label: 'Projektdatei importieren', icon: icon('upload', 16), onClick: importJson },
    { label: 'Einstellungen', icon: icon('gear', 16), onClick: () => openSettings(() => showProjects()) },
  ]) }, icon('dots', 16));
  app.replaceChildren(
    h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('h1', {}, 'Dachplaner'),
        h('label', { class: 'searchbox' }, icon('search', 16), search),
        h('button', { class: 'btn primary', style: 'height:36px', onclick: create }, icon('plus', 16), 'Neuer Dachplan'), mehr),
      banner, listEl));
  renderRows();
}


/** Neuer Dachplan: HTT-Projekt wählen füllt Name, Bauherr und Ort aus. */
export async function neuesProjekt(nr?: string) {
  const L = await httProjekte();
  const v = await formDialog('Neuer Dachplan', [
    { ...projektFeld(L, nr, false), sofort: true },
    { key: 'name', label: 'Bezeichnung', required: true, placeholder: 'PV-Anlage Wohnhaus' },
    { key: 'bauherr', label: 'Bauherr' },
    { key: 'gemeinde', label: 'Gemeinde', placeholder: 'Naturns' },
    { key: 'kg', label: 'Katastralgemeinde', placeholder: 'Naturns' },
    { key: 'parzelle', label: 'Parzelle', placeholder: 'Bp. 123' },
  ], 'Anlegen');
  if (!v) return;
  const p = newProject(v as any);
  await saveProject(p);
  showEditor(p);
}
/** Auswahlfeld „Projekt aus HTT Büro“; füllt die übrigen Felder aus (beim Bearbeiten nur leere). */
export function projektFeld(L: HttProjekt[], nr: string | undefined, nurLeer: boolean) {
  const o = L.map(p => [p.id, [p.id, p.titel, p.kundeName].filter(Boolean).join(' · ')] as [string, string]);
  if (nr && !L.some(p => p.id === nr)) o.unshift([nr, nr + ' (nicht mehr vorhanden)']);
  return { key: 'projekt', label: 'Projekt aus HTT Büro', value: nr, options: [['', '– ohne Projekt –'] as [string, string], ...o],
    onChange: (id: string, set: (k: string, v: string, nurLeer?: boolean) => void) => { const p = L.find(x => x.id === id); if (!p) return; set('name', p.titel || p.id, nurLeer); set('bauherr', p.kundeName || '', nurLeer); set('gemeinde', ortAus(p.baustelle), nurLeer); } };
}
/** Gemeinde aus der Baustellenadresse („Hauptstraße 1, 39025 Naturns“). */
function ortAus(b = '') { const m = b.match(/\b\d{5}\s+([^,(]+)/); return (m ? m[1] : '').trim(); }
