/** Tigo-Codes per Foto einlesen, prüfen, von Hand nachtragen und als Excel-Liste ausgeben. */
import { h, toast, modal, formDialog } from '../ui';
import { icon } from '../icons';
import { Project, PhotoPrint } from '../types';
import { optimizedModules, numbering, allModules } from '../drawing/model';
import { photoZones } from '../photo/marks';
import { analyzePhoto, PhotoResult } from '../photo/reader';
import { buildXlsx } from '../output/xlsx';
import { saveProjectFile, confirmDialog } from '../platform';

const RED = '#D90745', GRN = '#2E8B57', AMB = '#E0A100', BLU = '#2F6FD0';

/** Module mit Optimierer, die auf dem gedruckten Plan ein Aufkleberfeld haben. */
function expected(project: Project, print?: PhotoPrint) {
  const keys = new Set(optimizedModules(project.drawing).map(m => m.key));
  return print ? print.stickers.filter(s => keys.has(s.key)).map(s => s.key) : [...keys];
}

const svgBox = (svg: string) => { const d = h('div', {}); d.innerHTML = svg; return d; };

function sheetSvg(print: PhotoPrint, state: (key: string) => 'ok' | 'bad' | 'dup' | 'none', zones?: { x0: number; x1: number; col: string; done: boolean }[]) {
  const { W, H } = print;
  const col = { ok: [GRN, '#E3F2E9'], bad: [RED, '#FBE3E3'], dup: [AMB, '#FFF2D6'], none: ['#9AA19C', '#F4F4F2'] } as const;
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;display:block;background:#fff;border:1px solid #DDD;border-radius:6px">`;
  s += `<rect x="20" y="10" width="${W - 30}" height="${H - 20}" fill="none" stroke="#999" stroke-width="0.6"/>`;
  for (const t of print.stickers) {
    const [st, fi] = col[state(t.key)];
    s += `<rect x="${t.x - t.s * 0.9}" y="${t.y - t.s * 0.9}" width="${t.s * 1.8}" height="${t.s * 1.8}" fill="${fi}" stroke="${st}" stroke-width="${Math.max(0.4, t.s * 0.06)}"/>`;
  }
  (zones ?? []).forEach((z, i) => {
    s += `<rect x="${z.x0 + 2}" y="3" width="${z.x1 - z.x0 - 4}" height="${H - 6}" fill="${z.col}" fill-opacity="${z.done ? 0.06 : 0.03}" stroke="${z.col}" stroke-width="1.6" stroke-dasharray="6 4"/>`;
    s += `<circle cx="${z.x0 + 16}" cy="20" r="9" fill="${z.done ? GRN : z.col}"/><text x="${z.x0 + 16}" y="24" font-size="11" font-weight="700" fill="#fff" text-anchor="middle" font-family="Inter, sans-serif">${z.done ? '✓' : i + 1}</text>`;
  });
  return s + '</svg>';
}

export function openTigoImport(project: Project, onDone: () => void) {
  const print = project.photoPrints?.[0];
  if (!print) {
    const close = modal('Tigo-Codes einlesen', h('div', { class: 'stack', style: 'gap:10px; max-width:460px' },
      h('p', { style: 'margin:0' }, 'Es gibt noch keinen gedruckten Belegungsplan mit Passmarken.'),
      h('p', { class: 'muted', style: 'margin:0' }, 'Reiter Ausgabe → Darstellung → „Passmarken für Foto-Einlesen“ einschalten, Belegungsplan exportieren und drucken. Danach Tigo-Aufkleber in die Felder kleben und den Plan fotografieren.')),
      [h('button', { class: 'btn primary', onclick: () => close() }, 'OK')]);
    return;
  }
  const { zones, pxmm } = photoZones(print.W, print.H);
  const ZC = [BLU, RED, '#7457C8', '#13878A', '#E07B00', '#5B6460', BLU, RED];
  const want = expected(project, print);
  const labels = numbering(project.drawing);
  const results: PhotoResult[] = [];
  const found = new Map<string, string>(); // key → code
  let step: 'fotos' | 'pruefen' = 'fotos';
  const manual = new Map<string, string>();

  const body = h('div', { class: 'tigo-dlg' });
  const status = h('div', { class: 'muted', 'aria-live': 'polite', style: 'font-size:12.5px; min-height:18px' });
  const fileIn = h('input', { type: 'file', multiple: true, accept: 'image/*,.heic,.heif', style: 'display:none' }) as HTMLInputElement;
  fileIn.addEventListener('change', () => { if (fileIn.files?.length) addFiles([...fileIn.files]); fileIn.value = ''; });

  const zoneDone = (z: { x0: number; x1: number }) => results.some(r => r.cover && r.cover[0] <= z.x0 + 20 && r.cover[1] >= z.x1 - 20);
  const codeOf = (k: string) => manual.get(k) ?? found.get(k);
  const dups = () => {
    const by = new Map<string, string[]>();
    for (const k of want) { const c = codeOf(k); if (c) (by.get(c) ?? by.set(c, []).get(c)!).push(k); }
    return [...by.entries()].filter(([, ks]) => ks.length > 1);
  };
  const stateOf = (k: string): 'ok' | 'bad' | 'dup' | 'none' => {
    if (!want.includes(k)) return 'none';
    if (dups().some(([, ks]) => ks.includes(k))) return 'dup';
    return codeOf(k) ? 'ok' : 'bad';
  };

  async function addFiles(files: File[]) {
    for (const f of files) {
      try {
        const r = await analyzePhoto(f, project.photoPrints ?? [], t => { status.textContent = `${f.name}: ${t}`; });
        if (r.printId && r.printId !== print!.id) r.error = r.error ?? `Foto gehört zu Plan ${r.printId}, eingelesen wird Plan ${print!.id}.`;
        results.push(r);
        if (!r.error) for (const [k, c] of r.codes) if (!found.has(k)) found.set(k, c);
        status.textContent = r.error ? `${f.name}: ${r.error}` : `${f.name}: ${r.codes.size} Codes gelesen, ${r.markers} Passmarken`;
      } catch (e: any) {
        status.textContent = `${f.name}: konnte nicht gelesen werden (${e?.message ?? e})`;
      }
      render();
    }
  }

  function render() {
    const ok = want.filter(k => codeOf(k)).length;
    if (step === 'fotos') {
      const zlist = zones.map((z, i) => {
        const done = zoneDone(z);
        const r = results.filter(x => !x.error && x.cover && x.cover[0] <= z.x0 + 20 && x.cover[1] >= z.x1 - 20);
        return h('div', { class: 'tigo-zone' + (done ? ' done' : '') },
          h('span', { class: 'tigo-zn', style: `background:${done ? GRN : ZC[i]}` }, done ? '✓' : String(i + 1)),
          h('div', { class: 'stack', style: 'gap:2px; flex:1' },
            h('b', {}, `Zone ${i + 1}${zones.length > 1 ? ` · ${i === 0 ? 'links' : i === zones.length - 1 ? 'rechts' : 'Mitte'}` : ''}`),
            h('span', { class: 'muted', style: 'font-size:12px' }, done ? `${r.map(x => x.file).join(', ')} · ${r.reduce((t, x) => t + x.codes.size, 0)} Codes` : 'Foto fehlt')));
      });
      const errs = results.filter(r => r.error);
      const drop = h('div', { class: 'tigo-drop', onclick: () => fileIn.click() },
        icon('upload', 22), h('b', {}, 'Fotos hierher ziehen oder klicken'),
        h('span', { class: 'muted', style: 'font-size:12px' }, 'HEIC, JPG oder PNG – auch mehrere auf einmal. Die Zone wird über die Passmarken erkannt.'));
      drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); const fs = [...(e.dataTransfer?.files ?? [])].filter(f => /image|hei[cf]/i.test(f.type) || /\.(jpe?g|png|heic|heif)$/i.test(f.name)); if (fs.length) addFiles(fs); });
      const left = h('div', { class: 'stack', style: 'gap:8px; flex:1; min-width:0' },
        h('span', { class: 'muted', style: 'font-size:12.5px' }, `Belegungsplan ${print!.format} · Plan ${print!.id} · ${zones.length} ${zones.length === 1 ? 'Foto' : 'Fotos'} nötig`),
        svgBox(sheetSvg(print!, k => (want.includes(k) ? (codeOf(k) ? 'ok' : 'none') : 'none'), zones.map((z, i) => ({ ...z, col: ZC[i], done: zoneDone(z) })))),
        pxmm < 9 ? h('p', { class: 'pnote warn', style: 'margin:0' }, 'Großes Blatt: am iPhone unter Einstellungen → Kamera → Formate „HEIF Max (48 MP)“ einschalten.') : null);
      const right = h('div', { class: 'stack', style: 'gap:10px; width:380px; flex:none' },
        ...zlist, drop, fileIn, status,
        errs.length ? h('div', { class: 'pnote warn' }, ...errs.map(r => h('div', {}, `${r.file}: ${r.error}`))) : null,
        h('div', { class: 'tigo-tips' }, h('b', {}, 'So gelingt das Foto'),
          h('div', {}, '• Plan flach hinlegen, iPhone gerade darüber'),
          h('div', {}, '• Zone füllt das Bild, Passmarken oben und unten sichtbar'),
          h('div', {}, '• Kein Blitz, keine Spiegelung auf den Aufklebern'),
          h('div', {}, '• Fotos per AirDrop, Mail oder iCloud auf den PC')));
      body.replaceChildren(h('div', { class: 'row', style: 'flex-wrap:nowrap; align-items:flex-start; gap:22px' }, left, right));
      next.textContent = 'Weiter zum Prüfen';
      next.disabled = !results.some(r => !r.error);
      back.hidden = true;
    } else {
      const open = want.filter(k => !codeOf(k));
      const dd = dups();
      const rows = [
        ...open.map(k => h('div', { class: 'tigo-open' }, h('span', { class: 'dot', style: `background:${RED}` }), h('b', {}, labels.get(k) ?? k),
          h('span', { class: 'muted', style: 'flex:1' }, results.some(r => r.unread.has(k)) ? 'nicht lesbar' : 'kein Code gefunden'), typeBtn(k))),
        ...dd.map(([c, ks]) => h('div', { class: 'tigo-open' }, h('span', { class: 'dot', style: `background:${AMB}` }), h('b', {}, ks.map(k => labels.get(k) ?? k).join(' / ')),
          h('span', { class: 'muted', style: 'flex:1' }, `gleicher Code: ${c}`), typeBtn(ks[1]))),
      ];
      const left = h('div', { class: 'stack', style: 'gap:8px; flex:1; min-width:0' },
        svgBox(sheetSvg(print!, stateOf)),
        h('div', { class: 'row', style: 'gap:14px; font-size:12px', }, h('span', {}, h('span', { style: `color:${GRN}` }, '■ '), 'gelesen'), h('span', {}, h('span', { style: `color:${RED}` }, '■ '), 'fehlt / unlesbar'), h('span', {}, h('span', { style: `color:${AMB}` }, '■ '), 'doppelt'), h('span', { class: 'muted' }, 'grau: Modul ohne Optimierer')));
      const right = h('div', { class: 'stack', style: 'gap:10px; width:380px; flex:none' },
        h('div', { class: 'row', style: 'align-items:baseline; gap:10px' }, h('b', { style: `font-size:28px; color:${GRN}` }, String(ok)), h('span', { class: 'muted' }, `von ${want.length} Modulen mit Optimierer`)),
        h('div', { class: 'tigo-bar' }, h('div', { style: `width:${want.length ? (ok / want.length) * 100 : 0}%` })),
        rows.length ? h('div', {}, h('b', {}, `Offen (${open.length + dd.length})`), ...rows) : h('p', { class: 'pnote' }, 'Alles erfasst.'),
        h('p', { class: 'pnote' }, 'Offene Module kannst du später im Reiter Optimierung unter „Tigo-Codes“ nachtragen.'));
      body.replaceChildren(h('div', { class: 'row', style: 'flex-wrap:nowrap; align-items:flex-start; gap:22px' }, left, right));
      next.textContent = `${ok} Codes übernehmen`;
      next.disabled = ok === 0;
      back.hidden = false;
    }
  }
  const typeBtn = (k: string) => h('button', { class: 'btn small', onclick: async () => {
    const r = await formDialog(`Tigo-Nr. für ${labels.get(k) ?? k}`, [{ key: 'c', label: 'Tigo-Nr.', value: codeOf(k) ?? '', placeholder: 'z. B. 4-A71C2E9' }], 'Übernehmen');
    if (!r) return;
    const v = r.c.trim();
    if (v) manual.set(k, v); else manual.delete(k);
    render();
  } }, 'Eintippen');

  const back = h('button', { class: 'btn', onclick: () => { step = 'fotos'; render(); } }, 'Zurück');
  const next: HTMLButtonElement = h('button', { class: 'btn primary', onclick: async () => {
    if (step === 'fotos') { step = 'pruefen'; render(); return; }
    const d = project.drawing;
    const cur = { ...(d.tigo ?? {}) };
    const changed = want.filter(k => codeOf(k) && cur[k] && cur[k] !== codeOf(k));
    let overwrite = false;
    if (changed.length) overwrite = await confirmDialog(`${changed.length} Module haben schon einen anderen Tigo-Code. Mit den neu gelesenen ersetzen?`);
    let n = 0;
    for (const k of want) { const c = codeOf(k); if (!c) continue; if (cur[k] && cur[k] !== c && !overwrite) continue; if (cur[k] !== c) n++; cur[k] = c; }
    d.tigo = cur;
    close();
    onDone();
    toast(`${n} Tigo-Codes übernommen`);
  } }, 'Weiter');
  const close = modal('Tigo-Codes einlesen', body, [back, next]);
  body.closest('.dialog')?.classList.add('xwide');
  render();
}

/** Alle Tigo-Codes als Tabelle bearbeiten. */
export function editTigoCodes(project: Project, onDone: () => void) {
  const d = project.drawing;
  const labels = numbering(d);
  const mods = optimizedModules(d).sort((a, b) => (labels.get(a.key) ?? '').localeCompare(labels.get(b.key) ?? '', 'de', { numeric: true }));
  const inputs = new Map<string, HTMLInputElement>();
  const list = h('div', { class: 'tigo-edit' }, ...mods.map(m => {
    const i = h('input', { value: d.tigo?.[m.key] ?? '', placeholder: 'Tigo-Nr.', 'aria-label': `Tigo-Nr. ${labels.get(m.key) ?? ''}` }) as HTMLInputElement;
    inputs.set(m.key, i);
    return h('label', { class: 'tigo-edit-row' }, h('b', {}, labels.get(m.key) ?? '–'), h('span', { class: 'muted' }, m.string || 'ohne String'), i);
  }));
  const close = modal('Tigo-Codes', h('div', { class: 'stack', style: 'gap:10px' },
    h('p', { class: 'muted', style: 'margin:0' }, `${mods.length} Module mit Optimierer. Leeres Feld = kein Code.`), list), [
    h('button', { class: 'btn', onclick: () => close() }, 'Abbrechen'),
    h('button', { class: 'btn primary', onclick: () => {
      const t: Record<string, string> = {};
      for (const [k, i] of inputs) if (i.value.trim()) t[k] = i.value.trim();
      d.tigo = t; close(); onDone();
    } }, 'Speichern')]);
}

/** Excel-Liste Modul · String · Tigo-Nr. · Dachfläche */
export async function exportTigoList(project: Project) {
  const d = project.drawing;
  const labels = numbering(d);
  const areaOf = new Map<string, string>();
  for (const fd of d.fields) for (const m of allModules({ ...d, fields: [fd], singles: [] } as typeof d)) areaOf.set(m.key, d.areas.find(a => a.id === fd.areaId)?.name ?? '');
  for (const s of d.singles) areaOf.set(s.id, d.areas.find(a => a.id === s.areaId)?.name ?? '');
  const mods = optimizedModules(d).sort((a, b) => (labels.get(a.key) ?? '').localeCompare(labels.get(b.key) ?? '', 'de', { numeric: true }));
  const rows: (string | number)[][] = [['Modul', 'String', 'Tigo-Nr.', 'Dachfläche'], ...mods.map(m => [labels.get(m.key) ?? '', m.string, d.tigo?.[m.key] ?? '', areaOf.get(m.key) ?? ''])];
  const bytes = buildXlsx({ name: 'Tigo-Codes', rows, widths: [12, 10, 22, 24], boldRows: [0] });
  const name = `${project.name || 'Projekt'} – Tigo-Codes.xlsx`.replace(/[\\/:*?"<>|]/g, '_');
  const path = await saveProjectFile(project, name, bytes, 'Excel', 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  if (path) toast('Liste gespeichert');
}

export function tigoCount(project: Project) {
  const want = expected(project);
  return { have: want.filter(k => project.drawing.tigo?.[k]).length, total: want.length, prints: project.photoPrints?.length ?? 0 };
}
