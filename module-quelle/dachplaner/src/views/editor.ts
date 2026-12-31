import Map from 'ol/Map';
import View from 'ol/View';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import Feature from 'ol/Feature';
import { defaults as defaultControls, ScaleLine } from 'ol/control';
import { Style, Stroke, Fill, Text } from 'ol/style';
import type TileLayer from 'ol/layer/Tile';
import type TileWMS from 'ol/source/TileWMS';
import { h, toast, formDialog, popMenu } from '../ui';
import { icon } from '../icons';
import { Project, ParcelRef } from '../types';
import { saveProject, loadDatabase } from '../platform';
import { sendProject } from './sendProject';
import { Database, defaultDatabase } from '../db';
import {
  PROJ, SUEDTIROL_CENTER, ORTHO_LAYERS, DEFAULT_ORTHO, CADASTRE_MAX_RES,
  createBasemap, createOrtho, setOrthoSource, createCadastre,
  searchParcels, parcelAt, parcelLabel, kgName, featureToGeoJSONGeometry, geometryFromGeoJSON,
} from '../map/geo';
import { showProjects, projektFeld } from './projects';
import { httProjekte } from '../htt/buero';
import { showOutput } from './output';
import { appHeader, Mode } from './header';
import { buildStringsPanel } from '../drawing/stringsPanel';
import { buildOptPanel } from '../drawing/optPanel';
import { openSerials, serialCount } from './serials';
import { openTigoImport, editTigoCodes, exportTigoList, tigoCount } from './tigoImport';
import { showDocs } from './docs';
import { confirmDialog } from '../platform';
import { DrawingController, TOOLS, EditMode } from '../drawing/controller';
import { buildPanel } from '../drawing/panel';
import { outputScale, strings, stringColors, colorOf } from '../drawing/model';

type EdMode = EditMode | 'strings' | 'opt';

export function showEditor(project: Project, startMode: EdMode = 'roof') {
  let mode: EdMode = startMode;
  let db: Database = defaultDatabase();
  loadDatabase().then(x => { db = x; refreshUi(); }).catch(() => {});
  const app = document.getElementById('app')!;
  const ac = new AbortController(); // entfernt globale Listener beim Verlassen
  let saveTimer: number | undefined;
  let dirty = false;
  const saveState = h('span', { class: 'save-state' }, 'Automatisch gespeichert');

  async function save() {
    window.clearTimeout(saveTimer);
    const v = map.getView();
    project.view = { center: v.getCenter() as [number, number], resolution: v.getResolution()! };
    await saveProject(project);
    dirty = false;
    saveState.textContent = 'Automatisch gespeichert';
  }
  function markDirty() {
    dirty = true;
    saveState.textContent = 'Speichert …';
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => save().catch(e => { saveState.textContent = 'Nicht gespeichert'; toast('Speichern fehlgeschlagen: ' + e.message, 'error'); }), 1200);
  }
  async function leave(next: () => void) {
    if (dirty) await save().catch(() => {});
    ac.abort();
    document.querySelectorAll('.menu').forEach(m => m.remove());
    next();
  }

  // ---------- Kopfzeile ----------
  const titleEl = h('b', {});
  const metaEl = h('span');
  const renderTitle = () => {
    titleEl.textContent = project.name;
    metaEl.textContent = [project.projekt, project.bauherr, project.gemeinde, project.parcels.map(p => p.label).join(', ') || project.parzelle].filter(Boolean).join(' · ') || 'Keine Projektdaten';
  };
  renderTitle();

  async function editData() {
    const v = await formDialog('Projektdaten', [
      projektFeld(await httProjekte(), project.projekt, true),
      { key: 'name', label: 'Projektname', value: project.name, required: true },
      { key: 'bauherr', label: 'Bauherr', value: project.bauherr },
      { key: 'gemeinde', label: 'Gemeinde', value: project.gemeinde },
      { key: 'kg', label: 'Katastralgemeinde', value: project.kg },
      { key: 'parzelle', label: 'Parzelle', value: project.parzelle },
    ]);
    if (!v) return;
    Object.assign(project, v);
    renderTitle();
    markDirty();
  }

  const undoBtn = h('button', { class: 'icon-btn', title: 'Rückgängig (Strg+Z)', 'aria-label': 'Rückgängig', onclick: () => ctrl.undo() }, icon('undo'));
  const redoBtn = h('button', { class: 'icon-btn', title: 'Wiederholen (Strg+Y)', 'aria-label': 'Wiederholen', onclick: () => ctrl.redo() }, icon('redo'));
  const moreBtn: HTMLButtonElement = h('button', { class: 'icon-btn outlined', title: 'Weitere Aktionen', 'aria-label': 'Weitere Aktionen', onclick: () => popMenu(moreBtn, [
    { label: 'Projektdaten bearbeiten', icon: icon('edit', 16), onClick: editData },
    { label: 'Als JSON senden', icon: icon('json', 16), onClick: () => sendProject(project, save) },
    { label: 'Auf Zeichnung zoomen', icon: icon('zoomfit', 16), onClick: () => ctrl.zoomToDrawing() },
  ]) }, icon('dots'));

  const makeHeader = () => appHeader({
    title: titleEl, meta: metaEl, active: mode,
    extraLeft: [h('button', { class: 'icon-btn', title: 'Projektdaten bearbeiten', 'aria-label': 'Projektdaten bearbeiten', onclick: editData }, icon('edit', 16))],
    onBack: () => leave(showProjects),
    onSwitch: (m: Mode) => { if (m === 'print') leave(() => showOutput(project)); else if (m === 'docs') leave(() => showDocs(project)); else setMode(m); },
    right: [undoBtn, redoBtn, saveState, moreBtn],
  });
  let header = makeHeader();

  // ---------- Karte ----------
  const mapEl = h('div', { id: 'map' });
  const statusEl = h('div', { class: 'float map-status' }, '');
  const toolStatus = h('div', { class: 'float map-tool-status', hidden: true });
  const msg = h('div', { class: 'float map-msg', hidden: true });

  const basemap = createBasemap();
  const ortho = createOrtho(DEFAULT_ORTHO) as TileLayer<TileWMS>;
  ortho.setOpacity(0.85);
  let layersBtn: HTMLButtonElement | null = null;
  const cadastre = createCadastre(err => {
    // keine rote Dauermeldung: kleiner Warnpunkt am Knopf „Unterlagen“
    layersBtn?.classList.add('warn');
    if (layersBtn) layersBtn.title = 'Katastermappe nicht erreichbar: ' + err;
  });
  const parcelSource = new VectorSource();
  const parcelLayer = new VectorLayer({
    source: parcelSource,
    style: f => new Style({
      stroke: new Stroke({ color: '#2E6A4F', width: 2.5 }),
      fill: new Fill({ color: 'rgba(143,168,124,0.18)' }),
      text: new Text({ text: f.get('label') ?? '', font: '600 13px Inter, Segoe UI, sans-serif', fill: new Fill({ color: '#1F4A37' }), stroke: new Stroke({ color: 'rgba(255,255,255,0.9)', width: 3 }) }),
    }),
  });

  const map = new Map({
    target: mapEl,
    layers: [basemap, ortho, cadastre, parcelLayer],
    controls: defaultControls({ rotate: false, attributionOptions: { collapsible: true } }).extend([new ScaleLine({ units: 'metric' })]),
    view: new View({
      projection: PROJ,
      center: project.view?.center ?? SUEDTIROL_CENTER,
      resolution: project.view?.resolution ?? 60,
      minResolution: 0.02, maxResolution: 400,
      constrainResolution: false,
    }),
  });

  const loadParcels = () => {
    parcelSource.clear();
    for (const p of project.parcels) {
      const f = new Feature(geometryFromGeoJSON(p.geometry));
      f.set('label', p.label);
      parcelSource.addFeature(f);
    }
  };
  loadParcels();

  // ---------- Zeichnung ----------
  const hintEl = h('div', { class: 'float map-hint bottom' });
  // Hinweis blendet nach 4 s aus; bei neuem Text erscheint er wieder
  let hintTimer = 0;
  new MutationObserver(() => {
    hintEl.classList.remove('faded');
    clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => hintEl.classList.add('faded'), 4000);
  }).observe(hintEl, { childList: true, characterData: true, subtree: true });
  const ctrl = new DrawingController(map, project.drawing, {
    changed: () => markDirty(),
    ui: () => refreshUi(),
    status: t => { toolStatus.textContent = t; toolStatus.hidden = !t; },
    askArea: async (name, type) => {
      const def = type === 'haus' ? 30 : 5;
      const v = await formDialog(type === 'haus' ? 'Neuer Dachflügel' : 'Neuer Carport / Überdachung', [
        { key: 'name', label: 'Name', value: name, required: true },
        { key: 'slope', label: 'Neigung in Grad', value: String(def), required: true },
      ], 'Weiter');
      if (!v) return null;
      const slope = Number(v.slope.replace(',', '.'));
      if (!isFinite(slope) || slope < 0 || slope > 75) { toast('Neigung muss zwischen 0 und 75° liegen. Bitte unter Eigenschaften korrigieren.', 'error'); return { name: v.name, slope: def }; }
      return { name: v.name, slope };
    },
  });

  // Werkzeugleiste unten in der Mitte
  const rail = h('nav', { class: 'toolbar', 'aria-label': 'Werkzeuge' });
  let toolButtons: [string, HTMLButtonElement][] = [];
  function buildRail(m: EditMode) {
    toolButtons = [];
    rail.replaceChildren();
    let lastGroup = '';
    for (const t of TOOLS.filter(x => x.modes.includes(m))) {
      if (lastGroup && t.group !== lastGroup) rail.append(h('div', { class: 'sep' }));
      lastGroup = t.group;
      const b = h('button', { class: 'tool', title: `${t.label} (${t.key})`, 'aria-label': t.label, onclick: () => { setPickMode(false); ctrl.setTool(t.id); } }, icon(t.icon, 20), t.label);
      toolButtons.push([t.id, b]);
      rail.append(b);
    }
  }

  // ---------- Seitenleiste mit Reitern ----------
  const tabProps = h('button', { role: 'tab', onclick: () => setTab('props') }, 'Eigenschaften');
  const tabSite = h('button', { role: 'tab', onclick: () => setTab('site') }, 'Grundstück');
  const propsBody = h('div', {});
  const stringsBody = h('div', { class: 'side-body' });
  const siteBody = h('div', { class: 'stack', style: 'gap:18px' });
  function setTab(t: 'props' | 'site') {
    tabProps.className = t === 'props' ? 'on' : '';
    tabSite.className = t === 'site' ? 'on' : '';
    tabProps.setAttribute('aria-selected', String(t === 'props'));
    tabSite.setAttribute('aria-selected', String(t === 'site'));
    propsBody.hidden = t !== 'props';
    siteBody.hidden = t !== 'site';
  }

  // Fußzeile
  const pills = h('div', { class: 'row', style: 'flex-wrap:nowrap; overflow:hidden' });
  const scaleInfo = h('span', { class: 'muted', style: 'white-space:nowrap' });

  let lastSel = '';
  let lastTool = '';
  function refreshUi() {
    for (const [id, b] of toolButtons) b.classList.toggle('active', ctrl.tool === id);
    if (mode === 'opt') {
      hintEl.textContent = ctrl.d.optimizer ? 'Modul anklicken: Optimierer an / aus · Umschalt + Rahmen: mehrere' : 'Rechts einen Optimierer wählen';
      stringsBody.replaceChildren(buildOptPanel(ctrl, db, {
        count: () => tigoCount({ ...project, drawing: ctrl.d }),
        read: () => { const p = { ...project, drawing: ctrl.d }; openTigoImport(p, () => { const t = p.drawing.tigo; ctrl.change(() => { ctrl.d.tigo = t; }); }); },
        edit: () => { const before = { ...(ctrl.d.tigo ?? {}) }; const p = { ...project, drawing: { ...ctrl.d, tigo: before } }; editTigoCodes(p, () => { const t = p.drawing.tigo; ctrl.change(() => { ctrl.d.tigo = t; }); }); },
        list: () => exportTigoList({ ...project, drawing: ctrl.d }),
        serialCount: () => serialCount({ ...project, drawing: ctrl.d }),
        serials: () => openSerials({ ...project, drawing: ctrl.d }, s => ctrl.change(() => { Object.assign(ctrl.d, s); })),
      }));
    } else if (mode === 'strings') {
      const a = ctrl.activeString;
      hintEl.textContent = a ? `Module anklicken: zu ${a.name} hinzufügen · nochmal: entfernen · Umschalt + Rahmen: mehrere` : 'Rechts einen String anlegen oder wählen';
      stringsBody.replaceChildren(buildStringsPanel(ctrl, db, msg => confirmDialog(msg)));
    } else {
      hintEl.textContent = ctrl.eaveArea ? 'Traufkante (unteren Dachrand) des markierten Dachflügels anklicken' : (TOOLS.find(t => t.id === ctrl.tool)?.hint ?? '');
      propsBody.replaceChildren(buildPanel(ctrl, db, markDirty, () => setMode('strings')));
    }
    // bei neuer Auswahl oder Modul-Werkzeug zu „Eigenschaften“ wechseln
    const selKey = ctrl.selected ? ctrl.selected.type + ctrl.selected.id : '';
    if (mode !== 'strings' && mode !== 'opt' && ((selKey && selKey !== lastSel) || (ctrl.tool !== lastTool && ['field', 'pv', 'sol'].includes(ctrl.tool)) || ctrl.eaveArea)) setTab('props');
    lastSel = selKey; lastTool = ctrl.tool;
    undoBtn.disabled = !ctrl.canUndo;
    redoBtn.disabled = !ctrl.canRedo;
    const list = strings(ctrl.d);
    const cols = stringColors(ctrl.d);
    pills.replaceChildren(...(list.length ? list.map(s => h('span', { class: 'pill' }, h('span', { class: 'dot', style: `background:${colorOf(cols, s.kind, s.name).stroke}` }), `${s.name} · ${s.count}${s.kind === 'sol' ? ' Solar' : ''}`))
      : [h('span', { class: 'muted' }, 'Noch keine Module')]));
    const sc = outputScale(ctrl.d);
    scaleInfo.textContent = sc ? `Aufkleber 2 × 2 cm füllen die Module · Ausgabe 1:${sc.denom}` : '';
  }

  // ---------- Unterlagen (schwebend oben rechts) ----------
  const cadastreCheck = h('input', { type: 'checkbox', checked: true });
  cadastreCheck.addEventListener('change', () => { cadastre.setVisible(cadastreCheck.checked); updateStatus(); });
  const orthoCheck = h('input', { type: 'checkbox', checked: true });
  orthoCheck.addEventListener('change', () => ortho.setVisible(orthoCheck.checked));
  const orthoSel = h('select', { 'aria-label': 'Orthofoto-Jahrgang' }, ...ORTHO_LAYERS.map(o => h('option', { value: o.id }, o.label)));
  orthoSel.addEventListener('change', () => setOrthoSource(ortho, orthoSel.value));
  const opacity = h('input', { type: 'range', min: 20, max: 100, step: 5, value: 85, 'aria-label': 'Deckkraft Orthofoto' });
  opacity.addEventListener('input', () => ortho.setOpacity(Number(opacity.value) / 100));
  const layersPop = h('div', { class: 'layers-pop', hidden: true },
    h('label', { class: 'check' }, orthoCheck, 'Orthofoto'),
    orthoSel,
    h('label', { class: 'field' }, 'Deckkraft', opacity),
    h('label', { class: 'check' }, cadastreCheck, 'Katastermappe'));
  layersBtn = h('button', { class: 'btn layers-btn', 'aria-expanded': 'false', onclick: () => {
    layersPop.hidden = !layersPop.hidden;
    layersBtn!.setAttribute('aria-expanded', String(!layersPop.hidden));
  } }, icon('layers'), 'Unterlagen', h('span', { class: 'warn-dot', 'aria-hidden': 'true' }));

  // ---------- Parzellen ----------
  const keyOf = (label: string, kg: string) => `${kg}|${label}`;
  const hasParcel = (f: Feature) => project.parcels.some(p => keyOf(p.label, p.kg) === keyOf(parcelLabel(f), kgName(f)));
  function addParcel(f: Feature, zoom: boolean) {
    if (zoom) map.getView().fit(f.getGeometry()!.getExtent(), { padding: [80, 80, 80, 80], duration: 400 });
    if (hasParcel(f)) { toast(`${parcelLabel(f)} ist schon im Projekt`); return; }
    project.parcels.push({ label: parcelLabel(f), kg: kgName(f), geometry: featureToGeoJSONGeometry(f) });
    loadParcels(); renderSite(); renderTitle(); markDirty();
    toast(`${parcelLabel(f)} · KG ${kgName(f)} hinzugefügt`);
  }
  function removeParcel(i: number) {
    project.parcels.splice(i, 1);
    loadParcels(); renderSite(); renderTitle(); markDirty();
  }

  // Suche (schwebend oben links): „Naturns Bp. 123“
  const searchInput = h('input', { placeholder: 'Parzelle suchen, z. B. Naturns Bp. 123', 'aria-label': 'Parzelle suchen' });
  const results = h('div', { class: 'results', hidden: true });
  searchInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); doSearch(); }
    if (e.key === 'Escape') { results.hidden = true; searchInput.blur(); }
  });
  searchInput.addEventListener('input', () => { if (!searchInput.value.trim()) results.hidden = true; });
  async function doSearch() {
    const q = searchInput.value.trim();
    const m = q.match(/^(.*?)\s*((?:b\.?\s?p\.?|g\.?\s?p\.?)?\s*\.?\s*\d+(?:\s*\/\s*\d+)?)\s*$/i);
    results.hidden = false;
    if (!m) { results.replaceChildren(h('div', { class: 'msg' }, 'Bitte Gemeinde und Nummer eingeben, z. B. „Naturns Bp. 123“.')); return; }
    const kg = m[1].trim() || project.kg || project.gemeinde;
    results.replaceChildren(h('div', { class: 'msg' }, 'Suche …'));
    try {
      const feats = await searchParcels(kg, m[2]);
      if (!feats.length) { results.replaceChildren(h('div', { class: 'msg' }, `Keine Parzelle gefunden${kg ? ` in „${kg}“` : ''}.`)); return; }
      if (feats.length === 1) { addParcel(feats[0], true); results.hidden = true; searchInput.value = ''; return; }
      results.replaceChildren(...feats.map(f => h('button', { onclick: () => { addParcel(f, true); results.hidden = true; searchInput.value = ''; } },
        h('span', { style: 'font-weight:500' }, parcelLabel(f)), h('span', { class: 'muted' }, ` · KG ${kgName(f)}`))));
    } catch (err: any) {
      results.replaceChildren(h('div', { class: 'msg', style: 'color:var(--danger)' }, 'Suche fehlgeschlagen: ' + (err.message ?? err)));
    }
  }

  // Auswahl per Klick in der Karte
  let pickMode = false;
  const pickBtn = h('button', { class: 'btn', style: 'flex:1', onclick: () => setPickMode(!pickMode) }, 'Auf Karte wählen');
  function setPickMode(on: boolean) {
    if (on) { ctrl.setTool('select'); ctrl.select(null); setTab('site'); }
    pickMode = on;
    pickBtn.className = on ? 'btn primary' : 'btn';
    pickBtn.textContent = on ? 'Wählen beenden' : 'Auf Karte wählen';
    hintEl.textContent = on ? 'Parzelle anklicken: hinzufügen · nochmal anklicken: entfernen · Esc beendet' : (TOOLS.find(t => t.id === ctrl.tool)?.hint ?? '');
    mapEl.style.cursor = on ? 'pointer' : '';
  }
  map.on('singleclick', async e => {
    if (!pickMode) return;
    const hit = parcelSource.getFeaturesAtCoordinate(e.coordinate)[0];
    if (hit) {
      const i = project.parcels.findIndex(p => p.label === hit.get('label') && geometryFromGeoJSON(p.geometry).intersectsCoordinate(e.coordinate));
      if (i >= 0) { const l = project.parcels[i].label; removeParcel(i); toast(`${l} entfernt`); return; }
    }
    try {
      mapEl.style.cursor = 'progress';
      const f = await parcelAt(e.coordinate[0], e.coordinate[1]);
      if (!f) { toast('An dieser Stelle ist keine Parzelle.', 'error'); return; }
      addParcel(f, false);
    } catch (err: any) {
      toast('Kataster nicht erreichbar: ' + (err.message ?? err), 'error');
    } finally {
      mapEl.style.cursor = pickMode ? 'pointer' : '';
    }
  });

  function renderSite() {
    const list = project.parcels.length
      ? h('div', { class: 'parcel-list' }, ...project.parcels.map((p: ParcelRef, i) => h('div', { class: 'parcel-row' },
        h('button', { class: 'parcel-name', title: 'Hinzoomen', onclick: () => map.getView().fit(geometryFromGeoJSON(p.geometry).getExtent(), { padding: [80, 80, 80, 80], duration: 300 }) },
          h('span', { style: 'font-weight:500' }, p.label), h('span', { class: 'muted' }, ` · KG ${p.kg}`)),
        h('button', { class: 'icon-btn', style: 'width:28px;height:28px', title: 'Entfernen', 'aria-label': `${p.label} entfernen`, onclick: () => removeParcel(i) }, icon('x', 14)))))
      : h('p', { class: 'note' }, 'Noch keine Parzelle. Oben links in der Karte suchen oder „Auf Karte wählen“.');
    siteBody.replaceChildren(
      h('section', {},
        h('div', { class: 'row' }, h('span', { class: 'sec', style: 'flex:1' }, 'Parzellen im Projekt'),
          project.parcels.length > 1 ? h('button', { class: 'btn small', onclick: () => { const ext = parcelSource.getExtent(); if (ext) map.getView().fit(ext, { padding: [80, 80, 80, 80], duration: 300 }); } }, 'Alle zeigen') : null),
        list,
        h('div', { class: 'row', style: 'flex-wrap:nowrap' },
          h('button', { class: 'btn', style: 'flex:1', onclick: () => { searchInput.focus(); } }, icon('search', 16), 'Suchen'),
          pickBtn)),
      h('section', {},
        h('span', { class: 'sec' }, 'Projekt'),
        h('p', { class: 'note' }, [project.bauherr && `Bauherr: ${project.bauherr}`, project.gemeinde && `Gemeinde: ${project.gemeinde}`, project.kg && `KG: ${project.kg}`].filter(Boolean).join(' · ') || 'Keine Projektdaten eingetragen.'),
        h('button', { class: 'btn', onclick: editData }, icon('edit', 16), 'Projektdaten bearbeiten')));
  }
  renderSite();

  // ---------- Status ----------
  let coordText = '';
  function updateStatus() {
    const r = map.getView().getResolution() ?? 1;
    const s = Math.round(r / 0.00028 / 10) * 10;
    statusEl.textContent = `Bildschirm 1:${s.toLocaleString('de-DE')}${coordText}`;
    const need = cadastreCheck.checked && r > CADASTRE_MAX_RES;
    msg.hidden = !need;
    msg.textContent = need ? 'Weiter hineinzoomen, um die Katastermappe zu sehen' : '';
  }
  map.on('pointermove', e => {
    const [x, y] = e.coordinate;
    coordText = ` · E ${Math.round(x).toLocaleString('de-DE')} · N ${Math.round(y).toLocaleString('de-DE')}`;
    updateStatus();
  });
  map.getView().on('change:resolution', updateStatus);
  map.on('moveend', () => { if (project.view) markDirty(); else project.view = { center: map.getView().getCenter() as [number, number], resolution: map.getView().getResolution()! }; });

  // ---------- Modus Zeichnung / Strings ----------
  const tabsEl = h('div', { class: 'tabs', role: 'tablist' }, tabProps, tabSite);
  const sideBody = h('div', { class: 'side-body' }, propsBody, siteBody);
  function setMode(m: EdMode) {
    mode = m;
    setPickMode(false);
    const side = m === 'strings' || m === 'opt';
    if (!side) { ctrl.editMode = m as EditMode; buildRail(m as EditMode); }
    ctrl.selected = null;
    ctrl.setTool(m === 'strings' ? 'assign' : m === 'opt' ? 'optim' : 'select');
    const nh = makeHeader();
    header.replaceWith(nh);
    header = nh;
    rail.hidden = side;
    tabsEl.hidden = side;
    sideBody.hidden = side;
    stringsBody.hidden = !side;
    refreshUi();
  }

  // ---------- Tastatur ----------
  document.addEventListener('keydown', e => {
    const tgt = e.target as HTMLElement;
    if (tgt.closest('input, select, textarea, .dialog, .menu')) return;
    const k = e.key;
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) ctrl.redo(); else ctrl.undo(); return; }
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'y') { e.preventDefault(); ctrl.redo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); ctrl.deleteSelected(); return; }
    if (k === 'Escape') { if (pickMode) setPickMode(false); else if (mode !== 'strings' && mode !== 'opt') ctrl.cancel(); return; }
    if (mode === 'strings' || mode === 'opt') return;
    if (k.startsWith('Arrow') && ctrl.selected) {
      e.preventDefault();
      const st = e.shiftKey ? 0.5 : 0.05;
      ctrl.nudge(k === 'ArrowLeft' ? -st : k === 'ArrowRight' ? st : 0, k === 'ArrowDown' ? -st : k === 'ArrowUp' ? st : 0);
      return;
    }
    const t = TOOLS.find(x => x.key.toLowerCase() === k.toLowerCase() && x.modes.includes(mode as EditMode));
    if (t) { setPickMode(false); ctrl.setTool(t.id); }
  }, { signal: ac.signal });

  // ---------- Aufbau ----------
  app.replaceChildren(h('div', { class: 'editor' },
    header,
    h('div', { class: 'editor-body' },
      h('main', { class: 'map-wrap' },
        mapEl,
        rail,
        h('div', { class: 'float map-search' }, h('label', { class: 'searchbox' }, icon('search', 16), searchInput), results),
        hintEl,
        h('div', { class: 'float map-layers' }, layersBtn, layersPop),
        msg, statusEl, toolStatus, h('div', { class: 'float map-scaleinfo' }, scaleInfo)),
      h('aside', { class: 'side' }, tabsEl, sideBody, stringsBody)),
    ));
  setTab(project.parcels.length || ctrl.d.areas.length ? 'props' : 'site');
  setMode(mode);
  map.updateSize();
  updateStatus();
  refreshUi();
  if (!project.parcels.length && !ctrl.d.areas.length) {
    const q = [project.kg || project.gemeinde, project.parzelle].filter(Boolean).join(' ');
    if (q) searchInput.value = q;
  }
  if (!project.view && project.parcels.length) { const ext = parcelSource.getExtent(); if (ext) map.getView().fit(ext, { padding: [80, 80, 80, 80] }); }
}
