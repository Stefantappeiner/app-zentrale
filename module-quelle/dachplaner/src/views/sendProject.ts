/** Projekt als JSON senden (optional mit Datenblättern) und beim Import Produkte in die Datenbank übernehmen. */
import { h, toast, modal } from '../ui';
import { Project } from '../types';
import { Database, SheetRef, invName } from '../db';
import { loadDatabase, saveDatabase, exportProjectJson, readSheet, toB64, fromB64, putSheet, confirmDialog, takeImportSheets, readProjectDoc } from '../platform';
import { computeMaterial } from '../material';
import { optimizedModules } from '../drawing/model';

export interface UsedSheet { ref: SheetRef; label: string; art?: string }

/** Datenblätter der im Projekt verwendeten Produkte (Modul, Wechselrichter, Montageartikel der Materialliste). */
export function usedSheets(project: Project, db: Database): UsedSheet[] {
  const d = project.drawing;
  const out = new Map<string, UsedSheet>();
  const add = (ref: SheetRef | undefined, label: string, art?: string) => { if (ref && !out.has(ref.file)) out.set(ref.file, { ref, label, art }); };
  if (d.pvModule) add(db.module.find(m => m.id === d.pvModule!.id)?.datenblatt ?? d.pvModule.datenblatt, invName(d.pvModule));
  for (const inv of d.inverters ?? []) add(db.wechselrichter.find(m => m.id === inv.model.id)?.datenblatt ?? inv.model.datenblatt, invName(inv.model));
  if (d.optimizer && optimizedModules(d).length) add(db.optimierer.find(m => m.id === d.optimizer!.id)?.datenblatt ?? d.optimizer.datenblatt, invName(d.optimizer));
  for (const r of computeMaterial(d, db).rows) if (r.key !== 'optimierer') add(r.datenblatt, [r.hersteller, r.name].filter(Boolean).join(' '), r.key);
  return [...out.values()];
}

const fmtMB = (b: number) => b > 1e6 ? `${(b / 1e6).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1e3))} kB`;

export async function sendProject(project: Project, beforeSave?: () => Promise<void>) {
  const db = await loadDatabase();
  const used = usedSheets(project, db);
  const size = used.reduce((t, x) => t + x.ref.size, 0);
  const cb = h('input', { type: 'checkbox', checked: used.length > 0, disabled: !used.length });
  const docs = project.docs?.items ?? [];
  const docSize = docs.reduce((t, x) => t + x.size, 0);
  const cbDocs = h('input', { type: 'checkbox', checked: docs.length > 0, disabled: !docs.length });
  const body = h('div', { class: 'stack', style: 'gap:12px; max-width:460px' },
    h('label', { class: 'check' }, cb, used.length ? `Datenblätter der verwendeten Produkte mitsenden (${used.length} PDFs · ca. ${fmtMB(size)})` : 'Keine Datenblätter zu den verwendeten Produkten hinterlegt'),
    used.length ? h('p', { class: 'muted', style: 'margin:0; line-height:1.5' }, used.map(u => u.label).join(' · ')) : h('span'),
    h('label', { class: 'check' }, cbDocs, docs.length ? `Zusatzdokumente mitsenden (${docs.length} Dateien · ca. ${fmtMB(docSize)})` : 'Keine Zusatzdokumente im Projekt'),
    h('p', { class: 'muted', style: 'margin:0; line-height:1.5' }, 'Beim Öffnen auf einem anderen Rechner werden fehlende Produkte samt Datenblatt zur Übernahme in die Datenbank angeboten.'));
  const close = modal('Projekt als JSON senden', body, [
    h('button', { class: 'btn', onclick: () => close() }, 'Abbrechen'),
    h('button', { class: 'btn primary', onclick: async () => {
      close();
      try {
        await beforeSave?.();
        let sheets: Record<string, { name: string; data: string; art?: string }> | undefined;
        if (cb.checked) {
          sheets = {};
          for (const u of used) { const b = await readSheet(u.ref.file); if (b) sheets[u.ref.file] = { name: u.ref.name, data: toB64(b), art: u.art }; }
        }
        let docData: Record<string, string> | undefined;
        if (cbDocs.checked) {
          docData = {};
          for (const dc of docs) { const b = await readProjectDoc(project, dc.file); if (b) docData[dc.file] = toB64(b); }
        }
        if (await exportProjectJson(project, sheets, docData)) toast('JSON gespeichert');
      } catch (e: any) { toast('Speichern fehlgeschlagen: ' + (e?.message ?? e), 'error'); }
    } }, 'Speichern'),
  ]);
}

/** Nach dem Import: Produkte des Projekts, die in der Datenbank fehlen, samt Datenblatt übernehmen. */
export async function absorbProducts(project: Project) {
  const sheets = takeImportSheets() ?? {};
  const db = await loadDatabase();
  const d = project.drawing;
  const newMods = d.pvModule && !db.module.some(m => m.id === d.pvModule!.id) ? [d.pvModule] : [];
  const newInvs = (d.inverters ?? []).map(i => i.model).filter((m, i, a) => !db.wechselrichter.some(x => x.id === m.id) && a.findIndex(y => y.id === m.id) === i);
  const newOpts = d.optimizer && !db.optimierer.some(x => x.id === d.optimizer!.id) ? [d.optimizer] : [];
  const missing = (art: string) => {
    const a = (db.montage.artikel as Record<string, { datenblatt?: SheetRef }>)[art];
    if (a) return !a.datenblatt;
    const items = db.montage.saetze.flatMap(x => x.items).filter(it => it.id === art);
    return items.length > 0 && items.some(it => !it.datenblatt);
  };
  const artFill = Object.entries(sheets).filter(([, v]) => v.art && missing(v.art));
  const sheetFill = [...db.module, ...db.wechselrichter].filter(x => {
    const snap = x.id === d.pvModule?.id ? d.pvModule : d.inverters?.find(i => i.model.id === x.id)?.model;
    return !x.datenblatt && snap?.datenblatt && sheets[snap.datenblatt.file];
  });
  const total = newMods.length + newInvs.length + newOpts.length + artFill.length + sheetFill.length;
  if (!total) return;
  const names = [...newMods, ...newInvs, ...newOpts].map(invName);
  const msg = [
    names.length ? `Neu in der Datenbank: ${names.join(', ')}.` : '',
    artFill.length + sheetFill.length ? `Fehlende Datenblätter ergänzen: ${artFill.length + sheetFill.length}.` : '',
  ].filter(Boolean).join('\n');
  if (!(await confirmDialog(`Das Projekt enthält Produkte bzw. Datenblätter, die in deiner Datenbank fehlen.\n${msg}\nÜbernehmen?`))) return;
  const put = async (ref?: SheetRef) => { if (ref && sheets[ref.file]) await putSheet(ref.file, fromB64(sheets[ref.file].data)); };
  for (const m of newMods) { await put(m.datenblatt); if (m.datenblatt && !sheets[m.datenblatt.file]) delete m.datenblatt; db.module.push({ ...m }); }
  for (const m of newInvs) { await put(m.datenblatt); if (m.datenblatt && !sheets[m.datenblatt.file]) delete m.datenblatt; db.wechselrichter.push({ ...m }); }
  for (const m of newOpts) { await put(m.datenblatt); if (m.datenblatt && !sheets[m.datenblatt.file]) delete m.datenblatt; db.optimierer.push({ ...m }); }
  for (const x of sheetFill) {
    const snap = x.id === d.pvModule?.id ? d.pvModule : d.inverters?.find(i => i.model.id === x.id)?.model;
    await put(snap!.datenblatt); x.datenblatt = snap!.datenblatt;
  }
  for (const [file, v] of artFill) {
    await putSheet(file, fromB64(v.data));
    const ref = { file, name: v.name, size: Math.round(v.data.length * 0.75) };
    const a = (db.montage.artikel as Record<string, { datenblatt?: SheetRef }>)[v.art!];
    if (a) a.datenblatt = ref;
    for (const st of db.montage.saetze) for (const it of st.items) if (it.id === v.art && !it.datenblatt) it.datenblatt = ref;
  }
  await saveDatabase(db);
  toast(`${total} Einträge in die Datenbank übernommen`);
}
