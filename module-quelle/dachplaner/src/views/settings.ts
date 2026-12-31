/** Fenster „Einstellungen“ (Zahnrad in der Projektliste): Allgemein, Firmendaten, Pläne, Updates. */
import { h, toast, segmented } from '../ui';
import { icon } from '../icons';
import { Settings, PLANKOPF_FELDER, defaultPlanDefaults } from '../types';
import {
  loadSettings, saveSettings, isTauri, pickFolder, exportRoot,
} from '../platform';
import { firmaOeffnen } from '../htt/buero';
import { applyMotion } from '../splash';

type Tab = 'allg' | 'firma' | 'plan';

export async function openSettings(onSaved?: () => void, start: Tab = 'allg') {
  const s: Settings = structuredClone(await loadSettings());
  let tab: Tab = start;
  const content = h('div', { class: 'set-body' });
  const nav = h('nav', { class: 'set-nav' });

  const row = (label: string, ctrl: Node | (Node | null)[], sub = '') => h('div', { class: 'set-row' },
    h('div', { class: 'set-l' }, h('span', {}, label), sub ? h('small', {}, sub) : null),
    h('div', { class: 'set-c' }, ...(Array.isArray(ctrl) ? ctrl : [ctrl]).filter((x): x is Node => !!x)));
  const head = (t: string) => h('div', { class: 'set-h' }, t);
  const toggle = (on: boolean, apply: (v: boolean) => void, label: string) => {
    const c = h('input', { type: 'checkbox', class: 'switch', checked: on, 'aria-label': label });
    c.addEventListener('change', () => apply(c.checked));
    return c;
  };
  const pathBox = (p: string) => h('span', { class: 'path-box', title: p }, icon('folder', 15), h('span', {}, p));
  const text = (v: string, apply: (v: string) => void, w = 130) => {
    const i = h('input', { value: v, style: `width:${w}px` });
    i.addEventListener('input', () => apply(i.value));
    return i;
  };
  const num = (v: number, apply: (v: number) => void) => {
    const i = h('input', { type: 'number', step: '0.1', min: '1.5', max: '8', value: String(v), style: 'width:64px' });
    i.addEventListener('change', () => { const n = Number(i.value.replace(',', '.')); if (isFinite(n) && n >= 1.5 && n <= 8) apply(Math.round(n * 10) / 10); else i.value = String(v); });
    return i;
  };

  async function renderAllg() {
    const exp = await exportRoot().catch(() => 'Desktop');
    content.replaceChildren(
      h('h3', {}, 'Allgemein'),
      head('Speicherorte'),
      row('Exporte speichern in', [
        pathBox(s.exportDir ? exp : (isTauri ? exp : 'Desktop')),
        h('button', { class: 'btn small', disabled: !isTauri, onclick: async () => { const d = await pickFolder('Exportordner wählen', exp); if (d) { s.exportDir = d; render(); } } }, 'Ändern …'),
        s.exportDir ? h('button', { class: 'btn small', title: 'Zurück auf Desktop', onclick: () => { s.exportDir = undefined; render(); } }, 'Desktop') : null,
      ], 'PDF, Excel und XML landen hier.'),
      row('', segmented<Settings['exportMode']>([['direkt', 'Immer dort'], ['fragen', 'Jedes Mal fragen']], s.exportMode, v => { s.exportMode = v; }, 'Speichern'),
        s.exportMode === 'direkt' ? '' : 'Speichern-Fenster startet im gewählten Ordner'),
      row('Nach dem Export Ordner öffnen', toggle(s.openAfterExport, v => { s.openAfterExport = v; }, 'Ordner öffnen')),
      row('Animationen', segmented<Settings['motion']>([['normal', 'Normal'], ['reduziert', 'Reduziert']], s.motion, v => { s.motion = v; applyMotion(v); }, 'Animationen'), '„Reduziert“ für langsame Rechner'),
      h('p', { class: 'pnote' }, 'Dachpläne, Datenbank und Datenblätter liegen in HTT-Daten\\dachplaner und sind in der Datensicherung von HTT Büro enthalten.'),
    );
  }

  function renderFirma() {
    content.replaceChildren(
      h('h3', {}, 'Plankopf'),
      h('div', { class: 'stack', style: 'gap:12px' },
        h('div', { class: 'row' }, h('span', {}, h('b', {}, s.firma || 'Firma fehlt'), ' · Firmendaten und Logo kommen aus HTT Büro'), h('button', { class: 'btn small', onclick: () => firmaOeffnen() }, 'In HTT Büro ändern')),
        row('Kürzel (gezeichnet)', text(s.kuerzel, v => { s.kuerzel = v; }, 90)),
        head('Felder im Plankopf'),
        h('div', { class: 'grid2' }, ...PLANKOPF_FELDER.map(([k, label]) => {
          const c = h('input', { type: 'checkbox', checked: s.plankopf[k] });
          c.addEventListener('change', () => { s.plankopf[k] = c.checked; });
          return h('label', { class: 'check' }, c, label);
        }))),
    );
  }

  function renderPlan() {
    const pd = s.planDefaults;
    const pick = (key: keyof typeof pd.exportPick, label: string) => {
      const c = h('input', { type: 'checkbox', checked: pd.exportPick[key] });
      c.addEventListener('change', () => { pd.exportPick[key] = c.checked; });
      return h('label', { class: 'check' }, c, label);
    };
    content.replaceChildren(
      h('h3', {}, 'Pläne'),
      h('p', { class: 'muted', style: 'margin:0' }, 'Vorgaben für neue Projekte. Bestehende Projekte bleiben unverändert.'),
      head('Plankopf'),
      row('Plan-Nr. Belegungsplan', text(pd.plannr, v => { pd.plannr = v; })),
      row('Plan-Nr. Stringplan', text(pd.plannrStr, v => { pd.plannrStr = v; })),
      row('Erster Index', text(pd.index, v => { pd.index = v; }, 60)),
      head('Blatt und Darstellung'),
      row('Hintergrund', segmented<'zart' | 'weiss'>([['zart', 'Zart'], ['weiss', 'Weiß']], pd.background, v => { pd.background = v; }, 'Hintergrund')),
      row('Übersicht 1:500', toggle(pd.overview, v => { pd.overview = v; }, 'Übersicht')),
      row('Schriftgrößen in mm', [num(pd.text.legend, v => { pd.text.legend = v; }), num(pd.text.modules, v => { pd.text.modules = v; }), num(pd.text.labels, v => { pd.text.labels = v; })], 'Legende / Modulnummern / Bezeichnungen'),
      head('Export – Vorauswahl'),
      h('div', { class: 'grid2', style: 'margin-top:6px' },
        pick('title', 'Titelblatt'), pick('toc', 'Inhaltsverzeichnis'), pick('belegung', 'Modulbelegungsplan'), pick('string', 'Stringplan'),
        pick('matPdf', 'Materialliste im PDF'), pick('xlsx', 'Materialliste Excel'), pick('xml', 'Materialliste XML'), pick('sheets', 'Datenblätter')),
      h('button', { class: 'btn small', style: 'align-self:flex-start; margin-top:14px', onclick: () => { s.planDefaults = defaultPlanDefaults(); render(); } }, 'Standardwerte'),
    );
  }

  const tabs: [Tab, string][] = [['allg', 'Allgemein'], ['firma', 'Plankopf'], ['plan', 'Pläne']];
  function render() {
    nav.replaceChildren(h('b', { class: 'set-title' }, 'Einstellungen'),
      ...tabs.map(([k, l]) => h('button', { class: 'set-tab' + (k === tab ? ' active' : ''), onclick: () => { tab = k; render(); } }, l)),
      h('span', { class: 'spacer' }), h('small', { class: 'muted', style: 'padding:0 10px' }, `PV-Dachplaner ${__APP_VERSION__}`));
    if (tab === 'allg') renderAllg(); else if (tab === 'firma') renderFirma(); else renderPlan();
    content.scrollTop = 0;
  }

  const savedMotion = s.motion;
  const close = () => { applyMotion(savedMotion); back.remove(); };
  const saveBtn: HTMLButtonElement = h('button', { class: 'btn primary', onclick: async () => {
    saveBtn.disabled = true;
    try {
      await saveSettings(s);
      applyMotion(s.motion);
      back.remove();
      toast('Einstellungen gespeichert');
      onSaved?.();
    } catch (e: any) {
      saveBtn.disabled = false;
      toast('Speichern fehlgeschlagen: ' + (e?.message ?? e), 'error');
    }
  } }, 'Speichern');
  const box = h('div', { class: 'dialog settings', role: 'dialog', 'aria-label': 'Einstellungen' },
    nav, h('div', { class: 'set-main' }, content,
      h('div', { class: 'set-foot' }, h('button', { class: 'btn', onclick: () => close() }, 'Abbrechen'), saveBtn)));
  const back = h('div', { class: 'backdrop', onkeydown: (e: Event) => { if ((e as KeyboardEvent).key === 'Escape') close(); } }, box);
  document.body.append(back);
  render();
}
