import 'ol/ol.css';
import './styles.css';
import { showProjects, neuesProjekt } from './views/projects';
import { showEditor } from './views/editor';
import { toast } from './ui';
import { applyMotion } from './splash';
import { cachedSettings, listProjects } from './platform';
import { kernDatei } from './htt/tauri';

window.addEventListener('unhandledrejection', e => {
  console.error(e.reason);
  toast('Fehler: ' + (e.reason?.message ?? String(e.reason)), 'error');
});

/** Sprung aus einem anderen Modul: ziel „projekt“ (HTT-Projektnummer) oder „plan“ (ID). */
let letzter = '';
(window as any).dpAuftrag = async () => {
  const a = await kernDatei('_auftrag\\dachplaner.json');
  if (!a?.id || a.id === letzter || Date.now() - (a.zeit || 0) > 600000) return;
  letzter = a.id;
  const L = await listProjects();
  const p = a.ziel === 'plan' ? L.find(x => x.id === a.id2) : L.find(x => x.projekt === a.projekt);
  if (p) showEditor(p); else if (a.ziel === 'projekt') { await showProjects(); neuesProjekt(a.projekt); }
};

(async () => {
  const s = await cachedSettings().catch(() => null);
  applyMotion(s?.motion ?? 'normal');
  await showProjects();
})();
