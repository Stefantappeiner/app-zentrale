/** Seriennummern der Module und Optimierer: Plan-Fotos, Excel-Liste und Strichcode-Fotos einlesen, prüfen, ausgeben. */
import { h, toast, modal } from '../ui';
import { icon } from '../icons';
import { Project } from '../types';
import { numbering } from '../drawing/model';
import { planCells, analyze, pages, findSerial, similarSerials, norm, allKeys } from '../photo/serien';
import { readXlsx } from '../output/xlsxRead';
import { buildXlsx } from '../output/xlsx';
import { serialRows } from '../output/sheet';

const RED = '#D90745', GRN = '#2E8B57', AMB = '#E0A100';
type Rec = Record<string, string>;
export interface SerialData { tigo: Rec; serials: Rec; serialOk: Rec; serialNote: Rec }

export function serialCount(p: Project) { const k = allKeys(p), d = p.drawing; return { total: k.length, have: k.filter(x => d.serials?.[x]).length, ok: k.filter(x => d.serials?.[x] && d.serialOk?.[x] === d.serials[x]).length }; }

export function serialXlsx(p: Project): Uint8Array {
  const r = serialRows(p);
  return buildXlsx({ name: 'Seriennummern', widths: [10, 9, 24, 24, 11, 44], boldRows: [0], rows: [['Modul', 'String', 'Optimierer (Tigo-Nr.)', 'Seriennummer Modul', 'Bestätigt', 'Bitte prüfen'], ...r.map(x => [x.modul, x.string, x.tigo, x.serial, x.ok ? 'ja' : '', x.note])] });
}

export function openSerials(project: Project, onDone: (s: SerialData) => void) {
  const d = project.drawing, labels = numbering(d);
  const w: SerialData = { tigo: { ...d.tigo }, serials: { ...d.serials }, serialOk: { ...d.serialOk }, serialNote: { ...d.serialNote } };
  const keys = allKeys(project).sort((a, b) => (labels.get(a) ?? '~').localeCompare(labels.get(b) ?? '~', 'de', { numeric: true }));
  const cells = planCells(project), crops = new Map<string, string>();
  const fremd: { code: string }[] = [], log: { t: string; bad?: boolean }[] = [];
  let busy = false;

  const doppelt = () => { const by = new Map<string, number>(), n = (m: Rec, p: string) => keys.forEach(k => { if (m[k]) by.set(p + norm(m[k]), (by.get(p + norm(m[k])) ?? 0) + 1); }); n(w.tigo, 't'); n(w.serials, 's'); return (k: string) => (by.get('t' + norm(w.tigo[k] ?? '-')) ?? 0) > 1 || (by.get('s' + norm(w.serials[k] ?? '-')) ?? 0) > 1; };
  const state = (k: string, dup: (k: string) => boolean): [string, string] => dup(k) ? [AMB, 'doppelt'] : !w.serials[k] ? [RED, 'Nummer fehlt'] : w.serialNote[k] ? [AMB, w.serialNote[k]] : w.serialOk[k] === w.serials[k] ? [GRN, 'am Typenschild bestätigt'] : [GRN, 'eingetragen'];

  const fileIn = h('input', { type: 'file', multiple: true, accept: 'image/*,.heic,.heif,.pdf,.xlsx', style: 'display:none' }) as HTMLInputElement;
  fileIn.addEventListener('change', () => { if (fileIn.files?.length) add([...fileIn.files]); fileIn.value = ''; });
  const status = h('div', { class: 'muted', 'aria-live': 'polite', style: 'font-size:12.5px; min-height:18px' });
  const head = h('div', {}), map = h('div', {}), logEl = h('div', { class: 'ser-log' }), list = h('div', { class: 'ser-list' });
  const drop = h('div', { class: 'tigo-drop', onclick: () => fileIn.click() }, icon('upload', 22), h('b', {}, 'Dateien hierher ziehen oder klicken'),
    h('span', { class: 'muted', style: 'font-size:12px' }, 'Fotos vom beklebten Plan, Fotos der Typenschilder von den Modulen oder eine Excel-Liste. Auch als PDF.'));
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); add([...(e.dataTransfer?.files ?? [])]); });

  function excel(rows: string[][]): string {
    const hi = rows.findIndex(r => r.some(c => /serien|serial/i.test(c)) && r.some(c => /^modul/i.test(c)));
    if (hi < 0) throw new Error('Spalten „Modul“ und „Seriennummer“ nicht gefunden');
    const H = rows[hi], cs = H.findIndex(c => /serien|serial/i.test(c)), ct = H.findIndex(c => /optimierer|tigo/i.test(c)), cn = H.findIndex(c => /prüf|hinweis/i.test(c)), cb = H.findIndex(c => /bestätigt/i.test(c)), cm = H.findIndex((c, i) => i !== cs && i !== ct && /^modul/i.test(c));
    const by = new Map([...labels].map(([k, l]) => [norm(l), k])); let n = 0; const un: string[] = [];
    for (const r of rows.slice(hi + 1)) {
      const m = r[cm]; if (!m) continue;
      const k = by.get(norm(m)); if (!k || !keys.includes(k)) { un.push(m); continue; }
      if (r[cs]) { w.serials[k] = r[cs]; const note = cn >= 0 ? r[cn] : ''; if (note) w.serialNote[k] = note; else delete w.serialNote[k]; if (cb >= 0 && /^(ja|x)$/i.test(r[cb] ?? '')) w.serialOk[k] = r[cs]; }
      if (ct >= 0 && r[ct]) w.tigo[k] = r[ct];
      n++;
    }
    return `${n} Module übernommen${un.length ? `, nicht im Plan: ${un.slice(0, 8).join(', ')}${un.length > 8 ? ' …' : ''}` : ''}`;
  }

  async function add(files: File[]) {
    if (busy) return; busy = true; ok.disabled = true;
    for (const f of files) {
      try {
        if (/\.xlsx$/i.test(f.name)) { log.unshift({ t: `${f.name}: ${excel(readXlsx(new Uint8Array(await f.arrayBuffer())))}` }); render(); continue; }
        for await (const p of pages(f)) {
          const r = await analyze(p.cv, p.name, cells, t => { status.textContent = `${p.name}: ${t}`; });
          if (r.plan) {
            let neu = 0, anders: string[] = [];
            for (const [k, c] of r.plan.codes) { if (!w.tigo[k]) { w.tigo[k] = c; neu++; } else if (norm(w.tigo[k]) !== norm(c)) anders.push(labels.get(k) ?? k); const old = crops.get(k); if (!old || r.plan.codes.size < 40) crops.set(k, r.plan.crops.get(k)!); }
            log.unshift({ t: `${p.name}: ${r.plan.codes.size} Optimierer gelesen und zugeordnet${neu ? `, ${neu} neu` : ''}` });
            if (anders.length) log.unshift({ t: `${p.name}: anderer Optimierer als eingetragen bei ${anders.join(', ')}`, bad: true });
          }
          if (r.serials.length) {
            const okK: string[] = [];
            for (const s of r.serials) {
              const c = findSerial(s, w.serials);
              if (c) { w.serialOk[c] = w.serials[c]; delete w.serialNote[c]; okK.push(labels.get(c) ?? c); }
              else if (!fremd.some(x => x.code === s)) fremd.push({ code: s });
            }
            if (okK.length) log.unshift({ t: `${p.name}: bestätigt ${okK.join(', ')}` });
          }
          if (r.error) log.unshift({ t: `${p.name}: ${r.error}`, bad: true });
          render();
        }
      } catch (e: any) { log.unshift({ t: `${f.name}: ${e?.message ?? e}`, bad: true }); }
    }
    status.textContent = ''; busy = false; ok.disabled = false; render();
  }

  function svgMap(dup: (k: string) => boolean) {
    const X = cells.flatMap(c => [c.box[0], c.box[2]]), Y = cells.flatMap(c => [c.box[1], c.box[3]]);
    if (!X.length) return '';
    const x0 = Math.min(...X) - .3, y0 = Math.min(...Y) - .3, W = Math.max(...X) - x0 + .3, H = Math.max(...Y) - y0 + .3;
    return `<svg viewBox="${x0} ${y0} ${W} ${H}" style="width:100%;max-height:230px;display:block">` + cells.filter(c => keys.includes(c.key)).map(c => {
      const [col, t] = state(c.key, dup), l = labels.get(c.key) ?? '';
      return `<g data-k="${c.key}" style="cursor:pointer"><title>${l}: ${t.replace(/[<>&"]/g, '')}</title><rect x="${c.box[0]}" y="${c.box[1]}" width="${c.box[2] - c.box[0]}" height="${c.box[3] - c.box[1]}" fill="${col}" fill-opacity="${w.serialOk[c.key] && w.serialOk[c.key] === w.serials[c.key] ? .55 : .18}" stroke="${col}" stroke-width=".05"/><text transform="translate(${(c.box[0] + c.box[2]) / 2} ${(c.box[1] + c.box[3]) / 2 + .13}) scale(.034)" font-size="10.5" text-anchor="middle" font-family="Inter, sans-serif">${l}</text></g>`;
    }).join('') + '</svg>';
  }

  function render() {
    const dup = doppelt(), have = keys.filter(k => w.serials[k]).length, best = keys.filter(k => w.serials[k] && w.serialOk[k] === w.serials[k]).length, tg = keys.filter(k => w.tigo[k]).length;
    head.replaceChildren(h('div', { class: 'ser-kpi' }, h('span', {}, h('b', {}, `${tg}`), ` / ${keys.length} Optimierer`), h('span', {}, h('b', {}, `${have}`), ` / ${keys.length} Seriennummern`), h('span', {}, h('b', {}, String(best)), ' bestätigt')));
    map.innerHTML = svgMap(dup);
    map.querySelectorAll<SVGGElement>('g[data-k]').forEach(g => g.addEventListener('click', () => { const r = list.querySelector<HTMLElement>(`[data-k="${CSS.escape(g.dataset.k!)}"]`); r?.scrollIntoView({ block: 'center' }); r?.querySelector<HTMLInputElement>('input.ser')?.focus(); }));
    for (let i = fremd.length - 1; i >= 0; i--) { const k = findSerial(fremd[i].code, w.serials); if (k) { w.serialOk[k] = w.serials[k]; fremd.splice(i, 1); } } // inzwischen eingetragen
    logEl.replaceChildren(...fremd.map((x, i) => {
      const near = similarSerials(x.code, w.serials, w.serialOk, w.serialNote);
      return h('div', { class: 'pnote warn' }, h('b', {}, x.code), near.length ? ` steht nicht in der Liste. Ähnlich: ${near.map(k => `${labels.get(k)} (${w.serials[k]})`).join(', ')}. ` : ' steht nicht in der Liste. ',
        ...near.map(k => h('button', { class: 'btn small', onclick: () => { w.serials[k] = x.code; w.serialOk[k] = x.code; delete w.serialNote[k]; fremd.splice(i, 1); render(); } }, `Bei ${labels.get(k)} übernehmen`)),
        h('button', { class: 'btn small', onclick: () => { fremd.splice(i, 1); render(); } }, 'Weglassen'));
    }),
      ...log.slice(0, 8).map(l => h('div', { style: `font-size:12px; ${l.bad ? 'color:' + RED : ''}` }, l.t)));
    const top = list.scrollTop;
    list.replaceChildren(...keys.map(k => {
      const st = state(k, dup), dot = h('span', { class: 'dot', style: `background:${st[0]}` }), txt = h('small', { class: 'muted' }, st[1]);
      const inp = (rec: Rec, cls: string, ph: string) => { const i = h('input', { class: cls, value: rec[k] ?? '', placeholder: ph, 'aria-label': `${ph} ${labels.get(k) ?? ''}` }) as HTMLInputElement;
        i.addEventListener('change', () => { const v = i.value.trim(); if (v) rec[k] = v; else delete rec[k]; if (cls === 'ser') delete w.serialNote[k]; render(); }); 
        i.addEventListener('keydown', e => { if (e.key !== 'Enter') return; e.preventDefault(); const n = keys[keys.indexOf(k) + 1]; i.blur(); if (n) list.querySelector<HTMLInputElement>(`[data-k="${CSS.escape(n)}"] input.${cls}`)?.focus(); }); return i; };
      const c = crops.get(k);
      return h('div', { class: 'ser-row', 'data-k': k }, dot, h('b', {}, labels.get(k) ?? '–'), c ? h('img', { src: c, alt: 'Ausschnitt vom Foto' }) : h('span', { class: 'ser-leer' }), inp(w.tigo, 'opt', 'Optimierer'), h('div', { class: 'stack', style: 'gap:2px' }, inp(w.serials, 'ser', 'Seriennummer'), 
        w.serialNote[k] ? h('span', {}, txt, ' ', h('button', { class: 'linkish', onclick: () => { delete w.serialNote[k]; render(); } }, 'stimmt')) : txt));
    }));
    list.scrollTop = top;
  }

  const body = h('div', { class: 'ser' }, h('div', { class: 'stack', style: 'gap:10px; width:390px; flex:none; min-height:0; overflow:auto' }, head, drop, fileIn, status, map, logEl), list);
  const ok: HTMLButtonElement = h('button', { class: 'btn primary', onclick: () => { close(); onDone(w); toast('Seriennummern gespeichert'); } }, 'Speichern');
  const close = modal('Seriennummern', body, [h('button', { class: 'btn', onclick: () => close() }, 'Abbrechen'), ok]);
  body.closest('.dialog')?.classList.add('xwide');
  render();
}
