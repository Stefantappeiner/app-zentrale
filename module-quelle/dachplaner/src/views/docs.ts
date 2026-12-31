/** Reiter „Zusatzdokumente“: Abnahme, Messprotokolle, Konformitäten … hochladen und für den Export vormerken. */
import { h, toast, formDialog, popMenu } from '../ui';
import { icon } from '../icons';
import { Project, DocItem, defaultDocs } from '../types';
import { saveProject, storeProjectDoc, removeProjectDoc, openProjectDoc, pickDocs, confirmDialog } from '../platform';
import { appHeader, Mode } from './header';
import { showEditor } from './editor';
import { showOutput } from './output';
import { showProjects } from './projects';

const fmtMB = (b: number) => b > 1e6 ? `${(b / 1e6).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1e3))} kB`;
const fmtDate = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? '' : d.toLocaleDateString('de-DE'); };

/** Seitenzahl eines PDFs (für die Anzeige); bei Fehlern unbekannt. */
async function pageCount(bytes: Uint8Array): Promise<number | undefined> {
  try {
    const { PDFDocument } = await import('pdf-lib');
    return (await PDFDocument.load(bytes, { ignoreEncryption: true })).getPageCount();
  } catch { return undefined; }
}

export function ensureDocs(project: Project) {
  if (!project.docs) project.docs = defaultDocs();
  // neue Standardkategorien (z. B. Batteriespeicher) in bestehende Projekte übernehmen
  const defs = defaultDocs().cats;
  defs.forEach((c, i) => {
    if (project.docs!.cats.some(x => x.id === c.id)) return;
    const prev = defs[i - 1] && project.docs!.cats.findIndex(x => x.id === defs[i - 1].id);
    project.docs!.cats.splice(prev != null && prev >= 0 ? prev + 1 : project.docs!.cats.length, 0, c);
  });
  return project.docs;
}

export function showDocs(project: Project) {
  const app = document.getElementById('app')!;
  const docs = ensureDocs(project);
  const save = () => saveProject(project).catch(e => toast('Speichern fehlgeschlagen: ' + e, 'error'));

  async function addFiles(cat: string, files: { name: string; bytes: Uint8Array }[]) {
    let n = 0;
    for (const f of files) {
      const isPdf = /\.pdf$/i.test(f.name) || (f.bytes[0] === 0x25 && f.bytes[1] === 0x50);
      const isImg = /\.(jpe?g|png)$/i.test(f.name);
      if (!isPdf && !isImg) { toast(`${f.name}: nur PDF, JPG oder PNG`, 'error'); continue; }
      try {
        const file = await storeProjectDoc(project, f.bytes, f.name);
        docs.items.push({
          id: crypto.randomUUID().slice(0, 8), cat, name: f.name, file, size: f.bytes.length,
          pages: isPdf ? await pageCount(f.bytes) : 1, date: new Date().toISOString(), export: true, kind: isPdf ? 'pdf' : 'image',
        });
        n++;
      } catch (e: any) { toast(`${f.name}: ${e?.message ?? e}`, 'error'); }
    }
    if (n) { await save(); render(); toast(n === 1 ? 'Dokument hinzugefügt' : `${n} Dokumente hinzugefügt`); }
  }

  async function remove(d: DocItem) {
    if (!(await confirmDialog(`„${d.name}“ löschen? Die Datei wird aus dem Projektordner entfernt.`))) return;
    docs.items = docs.items.filter(x => x.id !== d.id);
    await removeProjectDoc(project, d.file).catch(() => {});
    await save(); render();
  }

  function docRow(d: DocItem) {
    const cb = h('input', { type: 'checkbox', checked: d.export, 'aria-label': `${d.name} im Export` });
    cb.addEventListener('change', () => { d.export = cb.checked; save(); render(); });
    const more: HTMLButtonElement = h('button', { class: 'icon-btn', title: 'Weitere Aktionen', 'aria-label': 'Weitere Aktionen', onclick: () => popMenu(more, [
      { label: 'Öffnen', icon: icon('json', 16), onClick: () => openProjectDoc(project, d).catch(e => toast('Öffnen fehlgeschlagen: ' + e, 'error')) },
      { label: 'Umbenennen', icon: icon('edit', 16), onClick: async () => {
        const v = await formDialog('Dokument umbenennen', [{ key: 'name', label: 'Name', value: d.name, required: true }]);
        if (v) { d.name = v.name; await save(); render(); }
      } },
      ...docs.cats.filter(c => c.id !== d.cat).map(c => ({ label: `Nach „${c.name}“ verschieben`, onClick: async () => { d.cat = c.id; await save(); render(); } })),
      null,
      { label: 'Löschen', icon: icon('trash', 16), danger: true, onClick: () => remove(d) },
    ]) }, icon('dots', 16));
    const meta = [fmtDate(d.date), d.kind === 'image' ? 'Foto' : d.pages ? `${d.pages} Seite${d.pages > 1 ? 'n' : ''}` : '', fmtMB(d.size)].filter(Boolean).join(' · ');
    return h('div', { class: 'doc-row' },
      h('button', { class: 'doc-ic', title: 'Öffnen', 'aria-label': `${d.name} öffnen`, onclick: () => openProjectDoc(project, d).catch(e => toast('Öffnen fehlgeschlagen: ' + e, 'error')) }, icon('json', 18)),
      h('div', { class: 'doc-main' }, h('span', { class: 'doc-name' }, d.name), h('span', { class: 'muted', style: 'font-size:12px' }, meta)),
      h('label', { class: 'check doc-check' }, cb, 'im Export'),
      more);
  }

  function dropZone(cat: string, big: boolean) {
    const z = h('button', { class: 'drop-zone' + (big ? ' big' : ''), onclick: async () => addFiles(cat, await pickDocs()) },
      icon('plus', 16), h('span', {}, 'PDF oder Foto hierher ziehen oder ', h('b', {}, 'auswählen')));
    z.addEventListener('dragover', e => { e.preventDefault(); z.classList.add('over'); });
    z.addEventListener('dragleave', () => z.classList.remove('over'));
    z.addEventListener('drop', async e => {
      e.preventDefault(); z.classList.remove('over');
      const files = [...(e.dataTransfer?.files ?? [])];
      addFiles(cat, await Promise.all(files.map(async f => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))));
    });
    return z;
  }

  const main = h('div', { class: 'docs-main' });
  const aside = h('aside', { class: 'docs-side' });

  function render() {
    main.replaceChildren(
      h('div', { class: 'row', style: 'flex-wrap:nowrap' },
        h('h1', { style: 'margin:0; font-size:20px; font-weight:600; flex:1' }, 'Zusatzdokumente'),
        h('button', { class: 'btn', onclick: async () => {
          const v = await formDialog('Eigene Kategorie', [{ key: 'name', label: 'Name', value: '', required: true }, { key: 'hint', label: 'Beschreibung (optional)', value: '' }]);
          if (!v) return;
          docs.cats.push({ id: crypto.randomUUID().slice(0, 8), name: v.name, hint: v.hint || undefined });
          await save(); render();
        } }, icon('plus', 16), 'Eigene Kategorie')),
      ...docs.cats.map(c => {
        const items = docs.items.filter(d => d.cat === c.id);
        const custom = !defaultDocs().cats.some(x => x.id === c.id);
        return h('section', { class: 'doc-cat' },
          h('div', { class: 'row', style: 'flex-wrap:nowrap; align-items:baseline; gap:10px' },
            h('b', { style: 'font-weight:600; font-size:14px' }, c.name),
            c.hint ? h('span', { class: 'muted', style: 'font-size:12px; flex:1' }, c.hint) : h('span', { style: 'flex:1' }),
            custom && !items.length ? h('button', { class: 'link-danger', onclick: async () => { docs.cats = docs.cats.filter(x => x.id !== c.id); await save(); render(); } }, 'Kategorie entfernen') : null),
          ...items.map(docRow),
          dropZone(c.id, !items.length));
      }));
    const total = docs.items.reduce((t, d) => t + d.size, 0);
    const inExp = docs.items.filter(d => d.export).length;
    aside.replaceChildren(
      h('span', { class: 'sec' }, 'Übersicht'),
      h('p', { class: 'info-box' }, h('b', {}, `${docs.items.length} Dokument${docs.items.length === 1 ? '' : 'e'}`), ` · ${fmtMB(total)}`, h('br'), `${inExp} davon im Export`),
      h('div', { class: 'stack', style: 'gap:6px' }, ...docs.cats.map(c => {
        const has = docs.items.some(d => d.cat === c.id);
        return h('div', { class: 'row', style: 'gap:8px; flex-wrap:nowrap' }, h('span', { style: `color:${has ? '#1F6B33' : '#B07A00'}` }, has ? '✓' : '○'), has ? c.name : `${c.name} fehlt`);
      })),
      h('p', { class: 'note' }, 'Die Dateien liegen im Projektordner unter „dokumente“. Beim Export wählst du, welche ins PDF kommen; Fotos werden als eigene Seite eingefügt.'));
  }

  const leave = (next: () => void) => { saveProject(project).catch(() => {}); next(); };
  app.replaceChildren(h('div', { class: 'editor' },
    appHeader({
      title: h('b', {}, project.name),
      meta: h('span', {}, [project.bauherr, project.gemeinde].filter(Boolean).join(' · ')),
      active: 'docs',
      onBack: () => leave(showProjects),
      onSwitch: (m: Mode) => leave(() => m === 'print' ? showOutput(project) : m === 'docs' ? showDocs(project) : showEditor(project, m)),
      right: [],
    }),
    h('div', { class: 'docs-body' }, main, aside)));
  render();
}
