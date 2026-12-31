/** Bildschirm „Plan ausgeben“: Vorschau (verschiebbar), Blatt, Ausschnitt, Hintergrund, Plankopf, PDF. */
import { h, toast, segmented, modal, acc, prow } from '../ui';
const fmtMm = (v: number) => String(v).replace('.', ',');
import { icon } from '../icons';
import { Project, Settings } from '../types';
import { loadSettings, saveSettings, saveProject, openFile, pdfFileName, isTauri, loadDatabase, saveProjectFiles, projectFileName, readSheet, readProjectDoc } from '../platform';
import { buildMaterialXml } from '../output/xml';
import { coverSheet, tocSheet, addTocLinks, TocEntry } from '../output/cover';
import { usedSheets } from './sendProject';
import { computeMaterial, MaterialResult, MaterialRow } from '../material';
import { buildXlsx } from '../output/xlsx';
import { openDatabase } from './database';
import { kwp } from '../checks';
import { parcelsInExtent, orthoImage } from '../map/geo';
import {
  OutputOptions, defaultOutput, buildSheet, SERIES, FORMATS, fitFormat, smallestFitting, plankopfHeight,
  autoDenom, SCALES, drawingExtent, BgParcel, today, prepare, Prepared, backgroundExtent, overviewExtent,
  OverviewData, planRegion, overviewBox, sheetSize, TEXT_LIMITS, anlageBox, materialSheet, serialSheets, fmtKwp, strBox, ExportChoice, defaultExport, defaultStr, PlanKind,
} from '../output/sheet';
import { moduleCount, strings, optimizedModules } from '../drawing/model';
import { showEditor } from './editor';
import { showDocs } from './docs';
import { showProjects } from './projects';
import { appHeader, logoUrl } from './header';
import { serialXlsx } from './serials';
import { materialUebergeben, insProjekt } from '../htt/buero';

export async function showOutput(project: Project) {
  const app = document.getElementById('app')!;
  const settings: Settings = await loadSettings();
  const def = defaultOutput();
  const pd = settings.planDefaults;
  const fresh = !project.output;
  if (fresh) Object.assign(def, { plannr: pd.plannr, index: pd.index, background: pd.background, overview: { show: pd.overview, pos: null }, text: { ...pd.text } });
  const opts: OutputOptions = { ...def, ...(project.output ?? {}) };
  if (fresh) { opts.str = { ...defaultStr(), plannr: pd.plannrStr }; opts.export = { ...pd.exportPick }; }
  // Passmarken bei Anlagen mit Optimierern standardmäßig an
  if (opts.photoMarks === undefined) opts.photoMarks = optimizedModules(project.drawing).length > 0;
  if (!opts.datum) opts.datum = today();
  if (!Array.isArray(opts.offset)) opts.offset = [0, 0];
  if (!opts.overview || typeof opts.overview !== 'object') opts.overview = def.overview;
  opts.text = { ...def.text, ...(opts.text ?? {}) };
  if (!opts.anlage || typeof opts.anlage !== 'object') opts.anlage = def.anlage;
  if (opts.showRafters === undefined) opts.showRafters = true;
  if (!opts.str) opts.str = defaultStr();
  if (!opts.view) opts.view = 'belegung';
  let db = await loadDatabase();
  let mat: MaterialResult = computeMaterial(project.drawing, db);
  const logoSrc = settings.logo === '' ? undefined : (settings.logo || await urlToDataUrl(logoUrl).catch(() => undefined));
  const logo = logoSrc ? await rasterLogo(logoSrc).catch(() => undefined) : undefined;

  let prep: Prepared = prepare(project, opts);
  let bg: BgParcel[] = [];
  let bgKey = '';
  let ov: OverviewData | undefined;
  let ovKey = '';
  let bgState = '';

  const preview = h('div', { class: 'sheet-preview' });
  const side = h('aside', { class: 'out-side' });
  const summary = h('span', { class: 'save-state' });
  const saveBtn: HTMLButtonElement = h('button', { class: 'btn primary', onclick: () => exportDialog() }, icon('download', 16), 'Exportieren', icon('chev', 14));

  let persistTimer: number | undefined;
  const persist = () => {
    project.output = structuredClone(opts);
    window.clearTimeout(persistTimer);
    persistTimer = window.setTimeout(() => saveProject(project).catch(() => {}), 500);
  };

  function current() {
    const d = prep.d;
    const denom = opts.denom && SCALES.includes(opts.denom) ? opts.denom : autoDenom(d);
    const pkH = plankopfHeight(project, settings, opts);
    let format = opts.format && FORMATS[opts.format] ? opts.format : '';
    if (!format || !fitFormat(d, format, denom, opts, pkH).fits) {
      const series = format ? format[0] : 'A';
      format = smallestFitting(d, series, denom, opts, pkH) ?? smallestFitting(d, 'A', denom, opts, pkH) ?? (format || 'A0');
    }
    return { denom, format, pkH };
  }

  /** Katasterparzellen und Orthofoto für Hintergrund und Übersicht laden (einmal je Ausschnitt). */
  async function loadData(format: string, denom: number, pkH: number) {
    const { W, H } = sheetSize(prep.d, format, denom, opts, pkH);
    const needBg = opts.background === 'zart' || opts.overview.show;
    const ext = needBg ? backgroundExtent(project, W, H, denom, opts) : null;
    const jobs: Promise<void>[] = [];
    if (ext) {
      const key = ext.map(v => Math.round(v / 10) * 10).join(',');
      if (key !== bgKey) {
        bgKey = key;
        bgState = 'Katasterdaten werden geladen …';
        jobs.push(parcelsInExtent(ext).then(r => { bg = r; bgState = ''; }).catch(e => { bg = []; bgState = 'Kataster nicht erreichbar, Parzellen fehlen.'; console.warn(e); }));
      }
    }
    const oext = opts.overview.show ? overviewExtent(project, W) : null;
    if (oext) {
      const key = oext.map(v => Math.round(v)).join(',');
      if (key !== ovKey) {
        ovKey = key;
        ov = { ext: oext };
        // ca. 200 dpi
        const wpx = ((oext[2] - oext[0]) * 2) / 25.4 * 200, hpx = ((oext[3] - oext[1]) * 2) / 25.4 * 200;
        jobs.push(orthoImage(oext, wpx, hpx).then(img => { ov = { ext: oext, image: img }; }).catch(e => { console.warn('Orthofoto:', e); }));
      }
    }
    if (jobs.length) { renderSide(); await Promise.all(jobs); render(false); }
  }

  function sheetInput(forPreview: boolean) {
    const { denom, format } = current();
    return { project, settings, opts, prep, format, denom, bg, overview: ov, logo, preview: forPreview, kind: opts.view, mount: db.montage };
  }

  function render(load = true) {
    const inp = sheetInput(true);
    const sheet = buildSheet(inp);
    preview.innerHTML = sheet.svg;
    const svg = preview.querySelector('svg')!;
    svg.removeAttribute('width'); svg.removeAttribute('height');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `Vorschau ${inp.format}, Maßstab 1:${inp.denom}. Ziehen verschiebt den Ausschnitt.`);
    enableDrag(svg, inp.denom, inp.format);
    const m = moduleCount(project.drawing);
    const kw = kwp(project.drawing, m.pv);
    summary.textContent = `${inp.format} ${sheet.width > sheet.height ? 'quer' : 'hoch'} · 1:${inp.denom} · ${m.total} Aufkleberfelder${kw ? ` · ${fmtKwp(kw)}` : ''}`;
    renderSide();
    if (load) loadData(inp.format, inp.denom, current().pkH);
  }

  /** Plan bzw. Übersicht in der Vorschau mit der Maus verschieben; × entfernt die Übersicht. */
  function enableDrag(svg: SVGSVGElement, denom: number, format: string) {
    const planG = svg.querySelector('#plan-g') as SVGGElement | null;
    const ovG = svg.querySelector('#ov-g') as SVGGElement | null;
    const anlG = svg.querySelector('#anl-g') as SVGGElement | null;
    const removeBtn = svg.querySelector('[data-ui="remove-overview"]');
    removeBtn?.addEventListener('pointerdown', e => { e.stopPropagation(); });
    removeBtn?.addEventListener('click', e => { e.stopPropagation(); opts.overview = { ...opts.overview, show: false }; persist(); render(); });
    const removeAnl = svg.querySelector('[data-ui="remove-anlage"]');
    removeAnl?.addEventListener('pointerdown', e => { e.stopPropagation(); });
    removeAnl?.addEventListener('click', e => {
      e.stopPropagation();
      if (opts.view === 'string') opts.str = { ...opts.str!, box: { ...opts.str!.box, show: false } };
      else opts.anlage = { ...opts.anlage, show: false };
      persist(); render(); renderSide();
    });

    let start: { x: number; y: number; scale: number; target: 'plan' | 'ov' | 'label' | 'anl'; base: string; el: SVGGElement | null; id?: string } | null = null;
    let dx = 0, dy = 0;
    svg.addEventListener('pointerdown', e => {
      const ctm = svg.getScreenCTM();
      if (!ctm) return;
      const onOv = !!ovG && ovG.contains(e.target as Node);
      const onAnl = !!anlG && anlG.contains(e.target as Node);
      const lab = (e.target as Element).closest?.('[data-label]') as SVGGElement | null;
      const g = onAnl ? anlG! : lab ?? (onOv ? ovG! : planG);
      start = { x: e.clientX, y: e.clientY, scale: 1 / ctm.a, target: onAnl ? 'anl' : lab ? 'label' : onOv ? 'ov' : 'plan', base: g?.getAttribute('transform') ?? '', el: g, id: lab?.getAttribute('data-label') ?? undefined };
      dx = dy = 0;
      svg.setPointerCapture(e.pointerId);
      svg.classList.add('dragging');
    });
    svg.addEventListener('pointermove', e => {
      if (!start) return;
      dx = (e.clientX - start.x) * start.scale;
      dy = (e.clientY - start.y) * start.scale;
      start.el?.setAttribute('transform', `translate(${dx} ${dy}) ${start.base}`);
    });
    const end = () => {
      if (!start) return;
      const target = start.target, labelId = start.id;
      start = null;
      svg.classList.remove('dragging');
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
      if (target === 'label' && labelId) {
        const cur = opts.labelOffsets?.[labelId] ?? [0, 0];
        opts.labelOffsets = { ...(opts.labelOffsets ?? {}), [labelId]: [cur[0] + dx, cur[1] + dy] };
      } else if (target === 'anl') {
        const { region } = planRegion(project, settings, opts, prep, format, denom);
        if (opts.view === 'string') {
          const box = strBox(project, opts, region, opts.str!.box.pos, db.montage);
          const nb = strBox(project, opts, region, [box.x + dx, box.y + dy], db.montage);
          opts.str = { ...opts.str!, box: { ...opts.str!.box, pos: [nb.x, nb.y] } };
        } else {
          const box = anlageBox(project, opts, region, opts.anlage.pos);
          const nb = anlageBox(project, opts, region, [box.x + dx, box.y + dy]);
          opts.anlage = { ...opts.anlage, pos: [nb.x, nb.y] };
        }
      } else if (target === 'plan') {
        const k = 1000 / denom;
        opts.offset = [opts.offset[0] - dx / k, opts.offset[1] + dy / k];
      } else {
        const { W, region } = planRegion(project, settings, opts, prep, format, denom);
        const box = overviewBox(W, region, opts.overview.pos);
        const nb = overviewBox(W, region, [box.x + dx, box.y + dy]);
        opts.overview = { ...opts.overview, pos: [nb.x, nb.y] };
      }
      persist();
      render();
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
  }

  function renderSide() {
    const d = prep.d;
    const { denom, format, pkH } = current();
    const auto = autoDenom(d);
    const empty = !drawingExtent(d);
    const series = format[0];

    const fmtButtons = h('div', { class: 'fmts' }, ...SERIES[series].map(f => {
      const ok = fitFormat(d, f, denom, opts, pkH).fits;
      return h('button', {
        class: 'fmt' + (f === format ? ' active' : ''),
        title: ok ? `${f}: ${FORMATS[f][0]} × ${FORMATS[f][1]} mm` : `${f} ist zu klein für den Ausschnitt`,
        disabled: !ok,
        onclick: () => { opts.format = f; persist(); render(); },
      }, f);
    }));
    const seriesSeg = segmented<string>([['A', 'A-Reihe'], ['B', 'B-Reihe'], ['C', 'C-Reihe']], series, v => {
      opts.format = smallestFitting(d, v, denom, opts, pkH) ?? `${v}0`; persist(); render();
    }, 'Formatreihe');
    const orient = segmented<OutputOptions['orientation']>([['auto', 'Automatisch'], ['quer', 'Quer'], ['hoch', 'Hoch']], opts.orientation,
      v => { opts.orientation = v; persist(); render(); }, 'Ausrichtung');
    const scaleSel = h('select', { 'aria-label': 'Maßstab' },
      ...SCALES.map(sv => h('option', { value: String(sv), selected: sv === denom }, `1:${sv}${sv === auto ? ' (automatisch)' : ''}`)));
    scaleSel.addEventListener('change', () => { const v = Number(scaleSel.value); opts.denom = v === auto ? null : v; persist(); render(); });
    const crop = segmented<OutputOptions['crop']>([['module', 'Nur Module'], ['roof', 'Ganzes Dach']], opts.crop,
      v => { opts.crop = v; opts.offset = [0, 0]; persist(); render(); }, 'Ausschnitt');
    const bgSeg = segmented<OutputOptions['background']>([['zart', 'Zart'], ['weiss', 'Weiß']], opts.background,
      v => { opts.background = v; persist(); render(); }, 'Hintergrund');
    const check = (label: string, value: boolean, apply: (v: boolean) => void) => {
      const c = h('input', { type: 'checkbox', checked: value });
      c.addEventListener('change', () => { apply(c.checked); persist(); render(); });
      return h('label', { class: 'check' }, c, label);
    };
    const textIn = (key: 'planinhalt' | 'plannr' | 'index' | 'datum', label: string) => {
      const isS = opts.view === 'string' && (key === 'planinhalt' || key === 'plannr');
      const i = h('input', { value: isS ? opts.str![key as 'planinhalt' | 'plannr'] : opts[key] });
      i.addEventListener('change', () => { if (isS) opts.str = { ...opts.str!, [key]: i.value }; else opts[key] = i.value; persist(); render(false); });
      i.setAttribute('aria-label', key); return label ? h('label', { class: 'field' }, label, i) : i;
    };
    const sizeIn = (key: 'legend' | 'modules' | 'labels', label: string) => {
      const i = h('input', { type: 'number', step: '0.1', min: String(TEXT_LIMITS.min), max: String(TEXT_LIMITS.max), value: String(opts.text[key]) });
      const err = h('span', { class: 'form-error' });
      i.addEventListener('input', () => { err.textContent = ''; });
      i.addEventListener('change', () => {
        const v = Number(i.value.replace(',', '.'));
        if (!isFinite(v) || v < TEXT_LIMITS.min || v > TEXT_LIMITS.max) { err.textContent = `${TEXT_LIMITS.min}–${TEXT_LIMITS.max} mm`; return; }
        opts.text = { ...opts.text, [key]: Math.round(v * 10) / 10 }; persist(); render(false);
      });
      i.setAttribute('aria-label', key); return label ? h('label', { class: 'field' }, label, i, err) : h('div', { class: 'stack', style: 'gap:2px' }, i, err);
    };
    const fits = fitFormat(d, format, denom, opts, pkH).fits;
    const isStr = opts.view === 'string';
    const viewSeg = segmented<PlanKind>([['belegung', 'Belegungsplan'], ['string', 'Stringplan']], opts.view ?? 'belegung',
      v => { opts.view = v; persist(); render(); renderSide(); }, 'Plan');
    const blattWarn = denom > auto || !fits;
    const pk = isStr ? opts.str! : opts;
    side.replaceChildren(h('div', { class: 'pstack' },
      h('div', { style: 'padding:12px 16px; border-bottom:1px solid var(--line)' }, viewSeg),
      empty ? h('p', { class: 'pnote warn', style: 'margin:12px 16px' }, 'Noch nichts gezeichnet. Zurück zum Zeichnen und Module anlegen.') : null,
      acc('out-blatt', 'Blatt', `${format} · ${opts.orientation === 'auto' ? 'auto' : opts.orientation} · 1:${denom}`, [
        prow('Reihe', seriesSeg), fmtButtons,
        prow('Ausrichtung', orient),
        prow('Maßstab', scaleSel),
        denom > auto ? h('p', { class: 'pnote warn' }, `Bei 1:${denom} sind die Module kleiner als die Aufkleber.`) : null,
        fits ? null : h('p', { class: 'pnote warn' }, `Passt bei 1:${denom} nicht auf ${format}. Größeres Blatt wählen.`),
      ], true, blattWarn),
      acc('out-aus', 'Ausschnitt', `${opts.crop === 'module' ? 'Nur Module' : 'Ganzes Dach'}${opts.rotate ? ' · gedreht' : ''}`, [
        crop,
        check('Plan drehen (Traufe waagrecht)', opts.rotate, v => { opts.rotate = v; opts.offset = [0, 0]; prep = prepare(project, opts); }),
        h('p', { class: 'pnote' }, 'Plan und Übersicht lassen sich in der Vorschau verschieben.'),
      ], false),
      acc('out-dar', 'Darstellung', [opts.background === 'zart' ? 'Orthofoto zart' : 'Weiß', opts.overview.show && 'Übersicht'].filter(Boolean).join(' · '), [
        prow('Hintergrund', bgSeg), bgState ? h('p', { class: 'pnote' }, bgState) : null,
        check('Übersicht 1:500 mit Orthofoto', opts.overview.show, v => { opts.overview = { ...opts.overview, show: v }; }),
        isStr
          ? check('Kasten Stringtabelle und Schaltbild', opts.str!.box.show, v => { opts.str = { ...opts.str!, box: { ...opts.str!.box, show: v } }; })
          : check('Kasten Anlagendaten', opts.anlage.show, v => { opts.anlage = { ...opts.anlage, show: v }; }),
        check('Sparren', opts.showRafters, v => { opts.showRafters = v; }),
        isStr ? null : check('Tigo-Nummern anzeigen', !!opts.showTigo, v => { opts.showTigo = v; }),
        isStr ? null : check('Seriennummern der Module anzeigen', !!opts.showSerial, v => { opts.showSerial = v; }),
        isStr ? null : check('Passmarken für Foto-Einlesen (Tigo-Codes)', !!opts.photoMarks, v => { opts.photoMarks = v; }),
        check('Modulnummern', opts.showNumbers, v => { opts.showNumbers = v; }),
        check('Eckmarken der Aufkleberfelder', opts.showStickers, v => { opts.showStickers = v; }),
        check('Legende, Maßstab, Nordpfeil', opts.showLegend, v => { opts.showLegend = v; }),
        check('Parzellennummern', opts.showParcelNumbers, v => { opts.showParcelNumbers = v; }),
      ], false),
      acc('out-pk', 'Plankopf', `${pk.plannr || '–'} · Index ${opts.index || '–'} · ${opts.datum}`, [
        prow('Inhalt', textIn('planinhalt', '')), prow('Plan-Nr.', textIn('plannr', '')),
        prow('Index', textIn('index', '')), prow('Datum', textIn('datum', '')),
        settings.firma ? null : h('p', { class: 'pnote' }, 'Firmendaten fehlen: HTT Büro → Einstellungen → Firma.'),
      ], false),
      acc('out-schrift', 'Schrift', `${fmtMm(opts.text.legend)} / ${fmtMm(opts.text.modules)} / ${fmtMm(opts.text.labels)} mm`, [
        prow('Legende', sizeIn('legend', '')), prow('Modulnr.', sizeIn('modules', '')),
        prow('Bezeichn.', sizeIn('labels', ''), 'Dachflügel, String-Etiketten, Parzellennummern. Großbuchstaben etwa 70 % davon.'),
        h('button', { class: 'btn small', style: 'align-self:flex-start', onclick: () => { opts.text = { ...pd.text }; persist(); render(false); } }, `Standard (${fmtMm(pd.text.legend)} / ${fmtMm(pd.text.modules)} / ${fmtMm(pd.text.labels)})`),
      ], false),
      h('div', { class: 'out-mat' },
        h('span', {}, 'Materialliste: ', h('b', {}, `${mat.rows.length} Positionen`)),
        h('button', { class: 'linkish', onclick: () => materialModal() }, 'ansehen')),
      project.drawing.pvModule ? null : h('p', { class: 'pnote', style: 'margin:0 16px' }, 'Für kWp: Reiter Strings → „Anlage“ → PV-Modul wählen.'),
      h('p', { class: 'pnote', style: 'margin:12px 16px' }, 'Beim Drucken „Tatsächliche Größe“ wählen, damit die Felder genau 2 × 2 cm groß sind.'),
    ));
    saveBtn.disabled = empty;
  }

  let matView: 'flaeche' | 'gesamt' = 'flaeche';
  function materialModal() {
    const wrap = h('div', { style: 'width:min(500px, 74vw); max-height:62vh; overflow:auto; padding-right:8px; box-sizing:border-box' });
    const seg = h('div', {});
    const fill = () => {
      seg.replaceChildren(segmented<'flaeche' | 'gesamt'>([['flaeche', 'nach Dachfläche'], ['gesamt', 'zusammengefasst']], matView, v => { matView = v; fill(); }, 'Ansicht'));
      wrap.replaceChildren(materialTable());
    };
    fill();
    const close = modal('Materialliste', h('div', { class: 'stack', style: 'gap:10px' }, seg, wrap), [
      h('button', { class: 'btn', onclick: () => openDatabase('mont', n => { db = n; mat = computeMaterial(project.drawing, db); fill(); renderSide(); }, x => computeMaterial(project.drawing, x).setBases) }, 'Montagesätze …'),
      h('button', { class: 'btn', onclick: () => close() }, 'Schließen'),
      h('button', { class: 'btn primary', disabled: !mat.rows.length || !project.projekt, title: project.projekt ? `Legt die Liste beim Projekt ${project.projekt} ab` : 'Nur mit einem Projekt aus HTT Büro', onclick: async () => {
        const ok = await materialUebergeben(project, mat).catch(() => false);
        toast(ok ? `Materialliste beim Projekt ${project.projekt} abgelegt` : 'Projekt nicht gefunden', ok ? 'ok' : 'error');
        if (ok) close();
      } }, 'Ans Angebot übergeben')]);
  }

  function materialTable() {
    if (!mat.rows.length) return h('p', { class: 'muted', style: 'margin:0' }, 'Noch keine PV-Module für die Materialliste.');
    const row = (r: MaterialRow) => h('div', { class: 'mat-row', title: r.hinweis }, h('span', {}, [r.hersteller, r.name].filter(Boolean).join(' ')), h('b', {}, `${r.menge} ${r.einheit}`));
    if (matView === 'gesamt') return h('div', { class: 'mat-table' }, ...mat.rows.map(row));
    return h('div', { class: 'stack', style: 'gap:14px' }, ...mat.groups.map(g => h('div', { class: 'mat-group' },
      h('div', { class: 'mat-gh' }, h('b', {}, g.title), h('span', {}, g.sub)),
      h('div', { class: 'mat-table' }, ...g.rows.map(row)))));
  }

  function busy(on: boolean, label = 'Exportieren') {
    saveBtn.disabled = on;
    saveBtn.classList.toggle('busy', on);
    saveBtn.replaceChildren(icon('download', 16), on ? 'Wird erstellt …' : label, icon('chev', 14));
  }

  function xlsxBytes() {
    const m = moduleCount(project.drawing);
    const kw = kwp(project.drawing, m.pv);
    const rows: (string | number | null)[][] = [
      ['Materialliste Montagesystem'],
      [[project.name, project.bauherr, project.gemeinde].filter(Boolean).join(' · ')],
      [`${m.pv} PV-Module${kw ? ` · ${fmtKwp(kw)}` : ''} · Datum ${opts.datum}`],
      [],
      ['Pos.', 'Hersteller', 'Artikel', 'Art.-Nr.', 'Menge', 'Einheit', 'Hinweis'],
      ...mat.rows.map((r, i) => [i + 1, r.hersteller, r.name, r.artnr, r.menge, r.einheit, r.hinweis]),
    ];
    return buildXlsx({ name: 'Material', rows, widths: [6, 16, 36, 16, 10, 9, 48], boldRows: [0, 4] });
  }

  /** Fenster „Was willst du alles exportieren?“ */
  function exportDialog() {
    const ch: ExportChoice = { ...defaultExport(), ...settings.planDefaults.exportPick, ...(opts.export ?? {}) };
    const used = usedSheets(project, db);
    const docItems = project.docs?.items ?? [];
    const hasStrings = strings(project.drawing).some(x => x.kind === 'pv' && x.count);
    const hasSer = Object.keys(project.drawing.serials ?? {}).length > 0 || Object.keys(project.drawing.tigo ?? {}).length > 0;
    if (!hasSer) { ch.serPdf = false; ch.serXlsx = false; }
    const summaryEl = h('p', { class: 'muted', style: 'margin:0; line-height:1.5' });
    const goBtn: HTMLButtonElement = h('button', { class: 'btn primary', onclick: () => { close(); opts.export = ch; persist(); runExport(ch, pc.checked && !pc.disabled); } }, 'Exportieren');
    const upd = () => {
      const nDocs = docItems.filter(x => x.export).length;
      const pdfParts = [ch.title && 'Titelblatt', ch.toc && 'Inhalt', ch.belegung && 'Modulbelegungsplan', ch.string && 'Stringplan', ch.matPdf && 'Materialliste', ch.serPdf && 'Seriennummern', nDocs && `${nDocs} Zusatzdokument${nDocs > 1 ? 'e' : ''}`, ch.sheets && used.length && `${used.length} Datenblätter`].filter(Boolean);
      const files = [pdfParts.length ? `1 PDF (${pdfParts.join(' + ')})` : '', +!!ch.xlsx + +!!ch.serXlsx ? `${+!!ch.xlsx + +!!ch.serXlsx} Excel-Datei${ch.xlsx && ch.serXlsx ? 'en' : ''}` : '', ch.xml ? '1 XML-Datei' : ''].filter(Boolean);
      summaryEl.textContent = files.length ? `Ergibt: ${files.join(', ')}.` : 'Bitte mindestens etwas auswählen.';
      goBtn.disabled = !files.length;
    };
    const cb = (key: keyof ExportChoice, label: string, sub = '', disabled = false) => {
      const c = h('input', { type: 'checkbox', checked: ch[key] && !disabled, disabled });
      c.addEventListener('change', () => { ch[key] = c.checked; upd(); });
      return h('label', { class: 'check menu-check', style: 'max-width:none; padding:6px 0' }, c, h('span', {}, h('span', {}, label), sub ? h('small', {}, sub) : null));
    };
    const pc = h('input', { type: 'checkbox', checked: !!project.projekt && settings.projAblage !== false, disabled: !project.projekt });
    pc.addEventListener('change', () => { settings.projAblage = pc.checked; saveSettings(settings).catch(() => {}); });
    const { denom, format } = current();
    const body = h('div', { class: 'stack', style: 'gap:6px; min-width:min(420px, 80vw); max-height:68vh; overflow-y:auto; padding-right:4px' },
      h('span', { class: 'sec' }, 'Titel'),
      cb('title', 'Titelblatt', 'mit Übersicht (Orthofoto) und Anlagendaten'),
      cb('toc', 'Inhaltsverzeichnis', 'anklickbar, mit Lesezeichen im PDF'),
      h('span', { class: 'sec', style: 'margin-top:8px' }, 'Pläne'),
      cb('belegung', 'Modulbelegungsplan', `${opts.plannr} · ${format} · 1:${denom}`),
      cb('string', 'Stringplan', hasStrings ? `${opts.str!.plannr} · gleiches Format und gleicher Maßstab` : 'Noch keine PV-Strings angelegt', !hasStrings),
      h('span', { class: 'sec', style: 'margin-top:8px' }, 'Materialliste'),
      cb('matPdf', 'als Seite im PDF'),
      cb('xlsx', 'als Excel (.xlsx)'),
      cb('xml', 'als XML', 'Artikelzeilen wie in der Würth-Rechnung (DettaglioLinee)'),
      ...(hasSer ? [h('span', { class: 'sec', style: 'margin-top:8px' }, 'Seriennummern'), cb('serPdf', 'als Seite im PDF', 'Modul, Optimierer und Seriennummer'), cb('serXlsx', 'als Excel (.xlsx)')] : []),
      h('span', { class: 'sec', style: 'margin-top:8px' }, 'Anhänge'),
      cb('sheets', 'Datenblätter anhängen', used.length ? `${used.length} PDF${used.length > 1 ? 's' : ''}: ${used.map(u => u.label).join(', ')}` : 'Für die verwendeten Produkte sind keine Datenblätter hinterlegt', !used.length),
      ...(docItems.length ? [h('span', { class: 'sec', style: 'margin-top:8px' }, 'Zusatzdokumente'), ...docItems.map(dc => {
        const c = h('input', { type: 'checkbox', checked: dc.export });
        c.addEventListener('change', () => { dc.export = c.checked; persist(); upd(); });
        const catName = project.docs?.cats.find(x => x.id === dc.cat)?.name ?? '';
        return h('label', { class: 'check menu-check', style: 'max-width:none; padding:6px 0' }, c, h('span', {}, h('span', {}, dc.name), h('small', {}, catName)));
      })] : []),
      summaryEl);
    const ablage = h('label', { class: 'check menu-check', style: 'max-width:none; padding:10px 0 0; margin-top:8px; border-top:1px solid var(--line)' }, pc, h('span', {},
      h('span', {}, project.projekt ? `Auch beim Projekt ${project.projekt} ablegen` : 'Auch beim Projekt ablegen'),
      h('small', {}, project.projekt ? 'Gleicher Name wird ersetzt' : 'Erst in der Zeichnung über den Stift neben dem Namen ein Projekt wählen')));
    if (!hasStrings) ch.string = false;
    if (!used.length) ch.sheets = false;
    upd();
    const close = modal('Was willst du alles exportieren?', h('div', {}, body, ablage), [h('button', { class: 'btn', onclick: () => close() }, 'Abbrechen'), goBtn]);
  }

  /** Belegungsplan mit Passmarken: Lage der Aufkleberfelder merken, damit Fotos später zugeordnet werden können. */
  function rememberPrint(sh: ReturnType<typeof buildSheet>) {
    if (!sh.photoId) return;
    const list = (project.photoPrints ?? []).filter(x => x.id !== sh.photoId);
    list.unshift({ id: sh.photoId, date: new Date().toISOString(), format: `${current().format}`, W: sh.width, H: sh.height, stickers: sh.stickers });
    project.photoPrints = list.slice(0, 6);
    persist();
  }

  async function runExport(ch: ExportChoice, projekt: boolean) {
    busy(true);
    try {
      const files: { name: string; bytes: Uint8Array; filter: string; ext: string; mime: string }[] = [];
      const base = sheetInput(false);
      // SVG-Seiten (Pläne, Materialliste) und angehängte Dateien sammeln, mit Einträgen fürs Inhaltsverzeichnis
      type Part = { title: string; group?: 'docs' | 'sheets'; svg?: { svg: string; w: number; h: number }; file?: { bytes: Uint8Array; kind: 'pdf' | 'image'; name: string } };
      const parts: Part[] = [];
      if (ch.belegung) { const sh = buildSheet({ ...base, kind: 'belegung' }); rememberPrint(sh); parts.push({ title: `${opts.planinhalt || 'Modulbelegungsplan'} ${opts.plannr}`, svg: { svg: sh.svg, w: sh.width, h: sh.height } }); }
      if (ch.string) { const sh = buildSheet({ ...base, kind: 'string' }); parts.push({ title: `${opts.str!.planinhalt || 'Stringplan'} ${opts.str!.plannr}`, svg: { svg: sh.svg, w: sh.width, h: sh.height } }); }
      if (ch.matPdf) { const ms = materialSheet(project, settings, mat, logo, opts.datum); parts.push({ title: 'Materialliste', svg: { svg: ms.svg, w: ms.width, h: ms.height } }); }
      if (ch.serPdf) serialSheets(project, settings, logo, opts.datum).forEach((s, i) => parts.push({ title: i ? `Seriennummern (${i + 1})` : 'Seriennummern', svg: s }));
      const skipped: string[] = [];
      for (const dc of (project.docs?.items ?? []).filter(x => x.export)) {
        const b = await readProjectDoc(project, dc.file);
        const cat = project.docs?.cats.find(c => c.id === dc.cat)?.name;
        if (b) parts.push({ title: cat ? `${cat}: ${dc.name.replace(/\.(pdf|jpe?g|png)$/i, '')}` : dc.name, group: 'docs', file: { bytes: b, kind: dc.kind, name: dc.name } }); else skipped.push(dc.name);
      }
      if (ch.sheets) for (const u of usedSheets(project, db)) {
        const b = await readSheet(u.ref.file);
        if (b) parts.push({ title: u.label, group: 'sheets', file: { bytes: b, kind: 'pdf', name: u.label } }); else skipped.push(u.label);
      }
      const anyPlan = parts.some(p => p.svg);
      if (parts.length) {
        // Seitenzahlen: Titel und Inhalt vorne, dann die Teile
        const { PDFDocument } = await import('pdf-lib');
        const pagesOf = async (pt: Part) => {
          if (pt.svg || pt.file?.kind === 'image') return 1;
          try { return (await PDFDocument.load(pt.file!.bytes, { ignoreEncryption: true })).getPageCount(); } catch { return 0; }
        };
        const counts: number[] = [];
        for (const pt of parts) counts.push(await pagesOf(pt));
        const front = (ch.title ? 1 : 0) + (ch.toc ? 1 : 0);
        const entries: TocEntry[] = [];
        let pg = front + 1, nr = 0, grpNr = 0, sub = 0, lastGroup: string | undefined;
        parts.forEach((pt, i) => {
          if (!counts[i]) return;
          if (!pt.group) { nr++; entries.push({ nr: String(nr), title: pt.title, page: pg, level: 0 }); lastGroup = undefined; }
          else {
            if (pt.group !== lastGroup) { nr++; grpNr = nr; sub = 0; lastGroup = pt.group; entries.push({ nr: String(nr), title: pt.group === 'docs' ? 'Zusatzdokumente' : 'Datenblätter', page: pg, level: 0 }); }
            sub++; entries.push({ nr: `${grpNr}.${sub}`, title: pt.title, page: pg, level: 1 });
          }
          pg += counts[i];
        });
        const svgPages: { svg: string; w: number; h: number }[] = [];
        if (ch.title) svgPages.push({ svg: coverSheet(project, settings, logo, ov, opts.datum), w: 210, h: 297 });
        let toc: ReturnType<typeof tocSheet> | null = null;
        if (ch.toc) { toc = tocSheet(project, logo, entries, ch.title ? 2 : 1); svgPages.push({ svg: toc.svg, w: 210, h: 297 }); }
        for (const pt of parts) if (pt.svg) svgPages.push(pt.svg);
        let bytes: Uint8Array | null = svgPages.length ? await svgsToPdf(svgPages) : null;
        const r = await appendPdfs(bytes, parts.filter(p => p.file).map(p => p.file!));
        bytes = r.bytes;
        if (ch.toc || ch.title) bytes = await addTocLinks(bytes, toc ? (ch.title ? 1 : 0) : -1, toc?.links ?? [], entries);
        if (skipped.length || r.failed.length) toast(`Nicht angehängt: ${[...skipped, ...r.failed].join(', ')}`, 'error');
        const nrName = ch.belegung ? opts.plannr : ch.string ? opts.str!.plannr : anyPlan ? 'Material' : 'Dokumente';
        const suffix = [ch.title || ch.toc ? '_Dokumentation' : '', ch.belegung && ch.string ? '_Stringplan' : '', ch.matPdf && (ch.belegung || ch.string) ? '_Material' : ''].join('');
        files.push({ name: pdfFileName(project, nrName + suffix), bytes, filter: 'PDF', ext: 'pdf', mime: 'application/pdf' });
      }
      if (ch.xlsx) files.push({ name: projectFileName(project, 'Materialliste', 'xlsx'), bytes: xlsxBytes(), filter: 'Excel', ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      if (ch.serXlsx) files.push({ name: projectFileName(project, 'Seriennummern', 'xlsx'), bytes: serialXlsx(project), filter: 'Excel', ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      if (ch.xml) {
        const m = moduleCount(project.drawing);
        const xml = buildMaterialXml(project, settings, mat, { kwp: kwp(project.drawing, m.pv), datum: opts.datum, plannr: opts.plannr });
        files.push({ name: projectFileName(project, 'Materialliste', 'xml'), bytes: new TextEncoder().encode(xml), filter: 'XML', ext: 'xml', mime: 'application/xml' });
      }
      if (!files.length) return;
      // Druckvorschau von HTT Büro: zeigt genau die Datei, die gespeichert wird
      const V = (window as any).HTT_VORSCHAU, pdfDatei = files.find(f => f.ext === 'pdf');
      if (V?.an() && pdfDatei) {
        busy(false);
        if (await V({ bytes: pdfDatei.bytes, titel: pdfDatei.name, dateien: files.filter(f => f !== pdfDatei).map(f => f.name), ziel: projekt && project.projekt ? `auch beim Projekt ${project.projekt}` : '' }) !== 'speichern') return;
        busy(true);
      }
      const path = await saveProjectFiles(project, files);
      if (path) {
        persist();
        let msg = files.length === 1 ? `${files[0].ext.toUpperCase()} gespeichert` : `${files.length} Dateien gespeichert`;
        if (projekt && project.projekt) {
          try { await insProjekt(project.projekt, files); msg += `, auch beim Projekt ${project.projekt}`; }
          catch (e: any) { toast(`Beim Projekt ${project.projekt} nicht abgelegt (ist die Datei dort noch geöffnet?): ` + (e?.message ?? e), 'error'); }
        }
        if (isTauri) showSaved(path, msg); else toast(msg);
      }
    } catch (e: any) {
      toast('Export fehlgeschlagen: ' + (e?.message ?? e), 'error');
    } finally {
      busy(false);
    }
  }

  function showSaved(path: string, msg: string) {
    const t = h('div', { class: 'toast', role: 'status', style: 'display:flex; gap:12px; align-items:center' },
      h('span', {}, msg),
      h('button', { class: 'btn small', onclick: () => { openFile(path).catch(e => toast('Öffnen fehlgeschlagen: ' + e, 'error')); t.remove(); } }, 'Öffnen'));
    document.body.append(t);
    setTimeout(() => t.remove(), 8000);
  }

  const leave = (next: () => void) => { project.output = structuredClone(opts); saveProject(project).catch(() => {}); next(); };
  app.replaceChildren(h('div', { class: 'editor' },
    appHeader({
      title: h('b', {}, project.name),
      meta: h('span', {}, [project.bauherr, project.gemeinde, project.parcels.map(p => p.label).join(', ') || project.parzelle].filter(Boolean).join(' · ')),
      active: 'print',
      onBack: () => leave(showProjects),
      onSwitch: m => leave(() => m === 'docs' ? showDocs(project) : showEditor(project, m === 'print' ? 'roof' : m)),
      right: [summary, saveBtn],
    }),
    h('div', { class: 'editor-body' },
      h('main', { class: 'sheet-wrap' }, preview,
        h('div', { class: 'drag-bar' }, icon('hand', 16), 'Plan, Übersicht, Anlagendaten oder Beschriftungen ziehen',
          h('button', { class: 'btn small', onclick: () => { opts.offset = [0, 0]; opts.overview = { ...opts.overview, pos: null }; opts.anlage = { ...opts.anlage, pos: null }; opts.labelOffsets = {}; persist(); render(); } }, icon('center', 16), 'Zurücksetzen'))),
      side)));
  render();
}

/** Weitere PDFs bzw. Fotos (als A4-Seite) hinten anhängen. */
async function appendPdfs(base: Uint8Array | null, extra: { bytes: Uint8Array; kind: 'pdf' | 'image'; name: string }[]): Promise<{ bytes: Uint8Array; failed: string[] }> {
  const { PDFDocument } = await import('pdf-lib');
  const doc = base ? await PDFDocument.load(base) : await PDFDocument.create();
  const failed: string[] = [];
  for (const x of extra) {
    try {
      if (x.kind === 'image') {
        const img = x.bytes[0] === 0x89 ? await doc.embedPng(x.bytes) : await doc.embedJpg(x.bytes);
        const landscape = img.width > img.height;
        const [W, H] = landscape ? [841.89, 595.28] : [595.28, 841.89];
        const m = 28, sc = Math.min((W - 2 * m) / img.width, (H - 2 * m) / img.height);
        const pg = doc.addPage([W, H]);
        pg.drawImage(img, { x: (W - img.width * sc) / 2, y: (H - img.height * sc) / 2, width: img.width * sc, height: img.height * sc });
      } else {
        const src = await PDFDocument.load(x.bytes, { ignoreEncryption: true });
        const pages = await doc.copyPages(src, src.getPageIndices());
        pages.forEach(p => doc.addPage(p));
      }
    } catch { failed.push(x.name); }
  }
  return { bytes: await doc.save(), failed };
}

/** SVG-Seiten (mm) → PDF-Bytes über jsPDF + svg2pdf. */
export async function svgsToPdf(pages: { svg: string; w: number; h: number }[]): Promise<Uint8Array> {
  const { jsPDF } = await import('jspdf');
  await import('svg2pdf.js');
  const first = pages[0];
  const doc = new jsPDF({ unit: 'mm', format: [first.w, first.h], orientation: first.w > first.h ? 'landscape' : 'portrait', compress: true });
  for (let i = 0; i < pages.length; i++) {
    const pg = pages[i];
    if (i) doc.addPage([pg.w, pg.h], pg.w > pg.h ? 'landscape' : 'portrait');
    const host = h('div', { style: 'position:fixed; left:-10000px; top:0; width:10px; height:10px; overflow:hidden' });
    host.innerHTML = pg.svg;
    document.body.append(host);
    try {
      await (doc as any).svg(host.querySelector('svg'), { x: 0, y: 0, width: pg.w, height: pg.h });
    } finally {
      host.remove();
    }
  }
  return new Uint8Array(doc.output('arraybuffer'));
}

async function urlToDataUrl(url: string): Promise<string> {
  const blob = await (await fetch(url)).blob();
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = rej; r.readAsDataURL(blob); });
}

/** SVG-Logos für das PDF in ein PNG umwandeln (PNG/JPEG bleiben unverändert). */
async function rasterLogo(dataUrl: string): Promise<string> {
  if (!dataUrl.startsWith('data:image/svg')) return dataUrl;
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const w = 1200, hgt = Math.round((img.naturalHeight / (img.naturalWidth || 1)) * w) || 400;
  const c = document.createElement('canvas');
  c.width = w; c.height = hgt;
  c.getContext('2d')!.drawImage(img, 0, 0, w, hgt);
  return c.toDataURL('image/png');
}
