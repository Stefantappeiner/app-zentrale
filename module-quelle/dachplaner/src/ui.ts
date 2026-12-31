/** Kleine DOM-Hilfen. */
type Attrs = Record<string, string | number | boolean | EventListener | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, attrs: Attrs = {}, ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = String(v);
    else if (k in el && typeof v !== 'string') (el as any)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export function toast(text: string, kind: 'ok' | 'error' = 'ok') {
  const t = h('div', { class: `toast toast-${kind}`, role: 'status' }, text);
  document.body.append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 6000 : 2500);
}

/** Einfaches modales Formular. Gibt die Werte zurück oder null bei Abbruch. */
export function formDialog(title: string, fields: { key: string; label: string; value?: string; required?: boolean; placeholder?: string; options?: [string, string][]; onChange?: (v: string, set: (key: string, v: string, nurLeer?: boolean) => void) => void; sofort?: boolean }[], okLabel = 'Speichern'): Promise<Record<string, string> | null> {
  return new Promise(resolve => {
    const inputs = new Map<string, HTMLInputElement | HTMLSelectElement>();
    const err = h('p', { class: 'form-error', 'aria-live': 'polite' });
    const close = (v: Record<string, string> | null) => { back.remove(); resolve(v); };
    const form = h('form', { class: 'dialog', onsubmit: (e: Event) => {
      e.preventDefault();
      const out: Record<string, string> = {};
      for (const f of fields) {
        const v = inputs.get(f.key)!.value.trim();
        if (f.required && !v) { err.textContent = `${f.label} fehlt.`; inputs.get(f.key)!.focus(); return; }
        out[f.key] = v;
      }
      close(out);
    } },
      h('h2', {}, title),
      ...fields.map(f => {
        const i = f.options ? h('select', {}, ...f.options.map(([w, t]) => h('option', { value: w }, t))) : h('input', { value: f.value ?? '', placeholder: f.placeholder ?? '' });
        if (f.options) i.value = f.value ?? '';
        const set = (k: string, w: string, nurLeer = false) => { const e = inputs.get(k); if (e && !(nurLeer && e.value.trim())) e.value = w; };
        i.addEventListener('input', () => { err.textContent = ''; f.onChange?.(i.value, set); });
        if (f.sofort && f.value && f.onChange) queueMicrotask(() => f.onChange!(i.value, set));
        inputs.set(f.key, i);
        return h('label', { class: 'field' }, f.label + (f.required ? ' *' : ''), i);
      }),
      err,
      h('div', { class: 'row end' },
        h('button', { type: 'button', class: 'btn', onclick: () => close(null) }, 'Abbrechen'),
        h('button', { type: 'submit', class: 'btn primary' }, okLabel)),
    );
    const back = h('div', { class: 'backdrop', onkeydown: (e: Event) => { if ((e as KeyboardEvent).key === 'Escape') close(null); } }, form);
    document.body.append(back);
    inputs.values().next().value?.focus();
  });
}

export function fmtDate(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const hm = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return `heute ${hm}`;
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Segmentschalter (z. B. PV | Solar). */
export function segmented<T extends string>(options: [T, string][], value: T, onChange: (v: T) => void, label?: string): HTMLElement {
  const wrap = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label ?? '' });
  for (const [v, t] of options) {
    wrap.append(h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(v === value), class: v === value ? 'on' : '',
      onclick: () => { if (v !== value) onChange(v); },
    }, t));
  }
  return wrap;
}

/** Aufklappmenü an einem Knopf. Schließt bei Klick außerhalb oder Esc. */
export function popMenu(anchor: HTMLElement, items: ({ label: string; icon?: Node; danger?: boolean; onClick: () => void } | null)[], footer?: Node) {
  document.querySelectorAll('.menu').forEach(m => m.remove());
  const r = anchor.getBoundingClientRect();
  const menu = h('div', { class: 'menu', role: 'menu' });
  for (const it of items) {
    if (!it) { menu.append(h('div', { class: 'menu-sep' })); continue; }
    menu.append(h('button', { role: 'menuitem', class: it.danger ? 'danger' : '', onclick: () => { close(); it.onClick(); } }, it.icon ?? '', it.label));
  }
  if (footer) menu.append(h('div', { class: 'menu-sep' }), footer);
  document.body.append(menu);
  const mw = menu.offsetWidth;
  menu.style.top = `${r.bottom + 6}px`;
  menu.style.left = `${Math.max(8, Math.min(window.innerWidth - mw - 8, r.right - mw))}px`;
  const onDoc = (e: Event) => { if (!menu.contains(e.target as Node) && e.target !== anchor && !anchor.contains(e.target as Node)) close(); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  function close() { menu.remove(); document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); }
  setTimeout(() => { document.addEventListener('mousedown', onDoc); document.addEventListener('keydown', onKey); });
  (menu.querySelector('button') as HTMLButtonElement | null)?.focus();
}

/** Modales Fenster mit beliebigem Inhalt. Gibt eine Schließen-Funktion zurück. */
export function modal(title: string, body: Node, actions: Node[]): () => void {
  const close = () => back.remove();
  const box = h('div', { class: 'dialog wide', role: 'dialog', 'aria-label': title }, h('h2', {}, title), body, h('div', { class: 'row end' }, ...actions));
  const back = h('div', { class: 'backdrop', onkeydown: (e: Event) => { if ((e as KeyboardEvent).key === 'Escape') close(); } }, box);
  document.body.append(back);
  (box.querySelector('input, button') as HTMLElement | null)?.focus();
  return close;
}

// ---------- Kompakte Seitenleiste (Abschnitte, Zeilen, Felder) ----------

const ACC_KEY = 'pv-acc:';

/** Aufklappbarer Abschnitt; Kopf zeigt die Werte als Kurztext. Zustand bleibt gespeichert. */
export function acc(id: string, title: string, summary: string, body: (Node | null | false)[], defaultOpen = true, warn = false): HTMLElement {
  let open = defaultOpen;
  try { const v = localStorage.getItem(ACC_KEY + id); if (v !== null) open = v === '1'; } catch { /* egal */ }
  const content = h('div', { class: 'acc-body' }, ...body.filter((x): x is Node => !!x));
  const chev = h('span', { class: 'acc-chev', 'aria-hidden': 'true' }, '▸');
  const btn = h('button', { class: 'acc-head', 'aria-expanded': String(open) },
    chev, h('b', {}, title), h('span', { class: 'acc-sum' + (warn ? ' warn' : '') }, summary));
  const box = h('section', { class: 'acc' + (open ? ' open' : '') }, btn, content);
  btn.addEventListener('click', () => {
    open = !open;
    box.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
    try { localStorage.setItem(ACC_KEY + id, open ? '1' : '0'); } catch { /* egal */ }
  });
  return box;
}

/** Zeile: Beschriftung links, Bedienelement(e) rechts; optional ⓘ mit Erklärung. */
export function prow(label: string, ctrl: Node | (Node | null)[], help?: string): HTMLElement {
  const lab = h('span', { class: 'prow-label' }, label, help ? h('span', { class: 'info-i', title: help, tabindex: '0', 'aria-label': help }, 'i') : null);
  return h('div', { class: 'prow' }, lab, h('div', { class: 'prow-ctrl' }, ...(Array.isArray(ctrl) ? ctrl : [ctrl]).filter((x): x is Node => !!x)));
}

/** Zahlenfeld mit Einheit im Feld; übernimmt bei Enter/Verlassen, ungültig → roter Rand. */
export function pnum(value: number, unit: string, o: { min?: number; max?: number; step?: number; label?: string }, apply: (v: number) => void): HTMLElement {
  const i = h('input', { type: 'number', value: String(value), step: String(o.step ?? 1), min: o.min ?? '', max: o.max ?? '', 'aria-label': o.label ?? unit });
  const wrapEl = h('label', { class: 'pfield' }, i, unit ? h('span', { class: 'unit' }, unit) : null);
  i.addEventListener('input', () => wrapEl.classList.remove('bad'));
  i.addEventListener('change', () => {
    const v = Number(i.value.replace(',', '.'));
    if (i.value.trim() === '' || !isFinite(v) || (o.min !== undefined && v < o.min) || (o.max !== undefined && v > o.max)) {
      wrapEl.classList.add('bad'); wrapEl.title = `${o.min ?? ''}–${o.max ?? ''} erlaubt`; return;
    }
    if (v !== value) apply(v);
  });
  return wrapEl;
}

/** Textfeld (übernimmt bei Enter/Verlassen). */
export function ptxt(value: string, apply: (v: string) => void, label = '', placeholder = ''): HTMLElement {
  const i = h('input', { value, placeholder, 'aria-label': label || placeholder });
  i.addEventListener('change', () => { const v = i.value.trim(); if (v !== value) apply(v); });
  return h('label', { class: 'pfield' }, i);
}

/** Auswahlliste, optional mit Farbfeld vor dem Text. */
export function psel<T extends string>(opts: { value: T; label: string; swatch?: string }[], value: T, apply: (v: T) => void, label = ''): HTMLElement {
  const s = h('select', { 'aria-label': label }, ...opts.map(x => h('option', { value: x.value, selected: x.value === value }, x.label)));
  const cur = opts.find(x => x.value === value);
  const sw = cur?.swatch ? h('span', { class: 'sw', style: `background:${cur.swatch}` }) : null;
  s.addEventListener('change', () => apply(s.value as T));
  return h('label', { class: 'pfield psel' + (sw ? ' has-sw' : '') }, sw, s);
}

/** Kopf eines Elements in der Seitenleiste mit Aktionen rechts. */
export function phead(iconNode: Node, cls: string, title: string, sub: string, actions: (Node | null)[] = []): HTMLElement {
  return h('div', { class: 'phead' },
    h('span', { class: `item-icon ${cls}` }, iconNode),
    h('div', { class: 'phead-t' }, h('b', {}, title), h('span', {}, sub)),
    ...actions.filter((x): x is Node => !!x));
}

/** ⋯-Knopf mit Menü. */
export function moreBtn(items: ({ label: string; icon?: Node; danger?: boolean; onClick: () => void } | null)[], label = 'Weitere Aktionen'): HTMLButtonElement {
  const b: HTMLButtonElement = h('button', { class: 'icon-btn bordered', title: label, 'aria-label': label, onclick: () => popMenu(b, items) });
  b.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
  return b;
}
