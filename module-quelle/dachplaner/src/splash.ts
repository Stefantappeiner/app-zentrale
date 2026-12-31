/** Startanimation mit dem HTT-Logo und Schalter „Animationen reduziert“. */
import { MARK, WORD } from './logoPaths';

export function applyMotion(m: 'normal' | 'reduziert') {
  document.documentElement.classList.toggle('reduce-motion', m === 'reduziert');
}

const NS = 'http://www.w3.org/2000/svg';
function el(tag: string, attrs: Record<string, string>): SVGElement {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

/** Zeigt die Startanimation (ca. 2,4 s); Klick oder Taste überspringt sie. */
export function showSplash(version: string, speed: 'schnell' | 'normal' = 'schnell'): Promise<void> {
  const k = speed === 'schnell' ? 0.55 : 1; // Zeitfaktor
  return new Promise(resolve => {
    const box = document.createElement('div');
    box.className = 'splash';
    box.style.setProperty('--k', String(k));
    box.setAttribute('role', 'presentation');

    const mark = el('svg', { viewBox: '0 0 700 768', class: 'splash-mark', 'aria-hidden': 'true' });
    const defs = el('defs', {});
    const grad = el('radialGradient', { id: 'splash-glow' });
    grad.append(el('stop', { offset: '0', 'stop-color': '#FFD54A', 'stop-opacity': '.95' }),
      el('stop', { offset: '.45', 'stop-color': '#FFB300', 'stop-opacity': '.35' }),
      el('stop', { offset: '1', 'stop-color': '#FFB300', 'stop-opacity': '0' }));
    defs.append(grad);
    const g = el('g', { transform: 'translate(0,768) scale(0.1,-0.1)' });
    g.append(el('path', { class: 'fi', d: MARK }), el('path', { class: 'dr', d: MARK, pathLength: '1' }));
    mark.append(defs, el('circle', { class: 'gl', cx: '575', cy: '150', r: '190', fill: 'url(#splash-glow)' }), g);

    const word = el('svg', { viewBox: '0 0 2692 768', class: 'splash-word', 'aria-label': 'Haustechnik Tappeiner' });
    const gw = el('g', { transform: 'translate(0,768) scale(0.1,-0.1)' });
    WORD.forEach((d, i) => { const p = el('path', { class: 'l', d }); p.style.animationDelay = `${(1.2 + i * 0.028) * k}s`; gw.append(p); });
    word.append(gw);

    const logo = document.createElement('div');
    logo.className = 'splash-logo';
    logo.append(mark, word);
    const sub = document.createElement('div');
    sub.className = 'splash-sub';
    sub.innerHTML = `PhotoVolt <span>· by HTT · ${version}</span>`;
    box.append(logo, sub);
    document.body.append(box);

    let done = false;
    const finish = () => {
      if (done) return; done = true;
      box.classList.add('out');
      window.removeEventListener('keydown', finish, true);
      setTimeout(() => { box.remove(); resolve(); }, 420);
    };
    box.addEventListener('pointerdown', finish);
    window.addEventListener('keydown', finish, true);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('reduce-motion');
    if (reduce) box.classList.add('instant');
    setTimeout(finish, reduce ? 700 : 2350 * k);
  });
}
