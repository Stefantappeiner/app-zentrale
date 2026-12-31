/** Gemeinsame Kopfzeile: Projekte, Logo, Projekt, Umschalter Zeichnung / Ausgabe. */
import { h } from '../ui';
import { icon } from '../icons';
import logoUrl from '../assets/logo-tappeiner.png';

export type Mode = 'roof' | 'mod' | 'strings' | 'opt' | 'docs' | 'print';

export function appHeader(o: {
  title: Node;
  meta: Node;
  extraLeft?: Node[];
  active: Mode;
  onBack: () => void;
  onSwitch: (m: Mode) => void;
  right: Node[];
}): HTMLElement {
  const sw = (m: Mode, label: string) => h('button', {
    class: o.active === m ? 'on' : '', 'aria-pressed': String(o.active === m),
    onclick: () => { if (o.active !== m) o.onSwitch(m); },
  }, label);
  const ms = h('div', { class: 'mode-switch', role: 'group', 'aria-label': 'Ansicht' }, h('i', { class: 'ms-pill', 'aria-hidden': 'true' }),
    sw('roof', 'Dach'), sw('mod', 'Module'), sw('strings', 'Strings'), sw('opt', 'Optimierung'), sw('docs', 'Dokumente'), sw('print', 'Ausgabe'));
  slidePill(ms);
  return h('header', { class: 'topbar app-head' },
    h('button', { class: 'btn', title: 'Zurück zur Übersicht', onclick: o.onBack }, icon('back', 18), 'Übersicht'),
    h('div', { class: 'head-sep' }),
    h('div', { class: 'title-block' }, o.title, o.meta),
    ...(o.extraLeft ?? []),
    ms,
    h('span', { class: 'spacer' }),
    ...o.right);
}

export { logoUrl };

/** Schwarzer Balken unter dem aktiven Reiter gleitet zum neuen Reiter (auch über Seitenwechsel hinweg). */
let lastPill: { left: number; width: number } | null = null;
function slidePill(ms: HTMLElement) {
  const pill = ms.querySelector('.ms-pill') as HTMLElement;
  const place = (animate: boolean) => {
    const on = ms.querySelector('button.on') as HTMLElement | null;
    if (!on || !ms.isConnected) return;
    pill.classList.toggle('anim', animate);
    pill.style.left = on.offsetLeft + 'px';
    pill.style.width = on.offsetWidth + 'px';
    lastPill = { left: on.offsetLeft, width: on.offsetWidth };
  };
  const start = () => {
    if (!ms.isConnected) { requestAnimationFrame(start); return; }
    if (lastPill) { pill.style.left = lastPill.left + 'px'; pill.style.width = lastPill.width + 'px'; pill.getBoundingClientRect(); place(true); }
    else place(false);
    ms.classList.add('has-pill');
  };
  requestAnimationFrame(start);
  new MutationObserver(() => place(true)).observe(ms, { subtree: true, attributes: true, attributeFilter: ['class'] });
  window.addEventListener('resize', () => place(false));
}
