/**
 * Datenblatt auslesen (lokal): Textzeilen aus dem PDF und Suche nach typischen Begriffen.
 * Mehrere Leistungsklassen / Geräte in Spalten werden als Auswahl angeboten.
 */

export type FieldState = 'ok' | 'chk' | 'no';

export interface TextItem { x: number; y: number; s: string; h: number }

/**
 * Textzeilen aus PDF-Textelementen: gleiche Höhe → eine Zeile, von links nach rechts.
 * Erste Zeile „##TITLE …“ = größte Schrift auf Seite 1, je Seite eine Marke „##PAGE n“.
 */
export function buildLines(pages: TextItem[][]): string[] {
  const out: string[] = [];
  const p1 = pages[0] ?? [];
  const maxH = Math.max(0, ...p1.filter(i => /[A-Za-z]{2}/.test(i.s)).map(i => i.h));
  // oberste zusammenhängende Gruppe großer Schrift (Titel über mehrere Zeilen)
  const big = p1.filter(i => i.h >= maxH * 0.8 && /[A-Za-z0-9]/.test(i.s)).sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: TextItem[][] = [];
  for (const it of big) {
    const g = groups[groups.length - 1];
    if (g && g[g.length - 1].y - it.y <= it.h * 2.6) g.push(it); else groups.push([it]);
  }
  const txt = (g: TextItem[]) => g.map(i => i.s.trim()).join(' ').replace(/\s+/g, ' ');
  // reine Großbuchstaben-Schlagworte (z. B. „MULTI BUSBAR“) sind meist Grafik, nicht der Produktname
  const pickG = groups.find(g => !/^[A-ZÄÖÜ\s]+$/.test(txt(g))) ?? groups[0] ?? [];
  out.push('##TITLE ' + txt(pickG));
  pages.forEach((items, pi) => {
    out.push(`##PAGE ${pi + 1}`);
    const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
    const rows: TextItem[][] = [];
    for (const it of sorted) {
      const r = rows.find(row => Math.abs(row[0].y - it.y) < Math.max(2, it.h * 0.4));
      if (r) r.push(it); else rows.push([it]);
    }
    rows.sort((a, b) => b[0].y - a[0].y);
    for (const r of rows) {
      r.sort((a, b) => a.x - b.x);
      out.push(r.map(i => i.s.trim()).join(' ').replace(/\s+/g, ' '));
    }
  });
  return out;
}

/** Titel und Seiten aus den Zeilen lösen. */
function splitDoc(all: string[]): { title: string; lines: string[]; pageOf: number[] } {
  let title = '', page = 0;
  const lines: string[] = [], pageOf: number[] = [];
  for (const l of all) {
    if (l.startsWith('##TITLE ')) { title = l.slice(8); continue; }
    if (l.startsWith('##PAGE ')) { page = Number(l.slice(7)); continue; }
    lines.push(l); pageOf.push(page);
  }
  return { title, lines, pageOf };
}
export interface Parsed<T> { values: Partial<Record<keyof T, string>>; state: Partial<Record<keyof T, FieldState>>; classes: string[]; classLabel: string }

// ---------- Zahlen ----------

const NUM_RE = /-?\d{1,3}(?:,\d{3})+(?=\s*(?:W|V|VA|Wp|mm)\b)|-?[1-9]\d{0,2}(?:[.’']\d{3})+(?![\d,.])|-?\d+(?:[.,]\d+)?/g;

/** Zahlen einer Zeile (deutsches und englisches Format, Tausenderpunkt). */
export function numbers(s: string): number[] {
  const out: number[] = [];
  for (const m of s.matchAll(NUM_RE)) {
    let t = m[0];
    if (/^-?[1-9]\d{0,2}(?:[.’',]\d{3})+$/.test(t) && (!/,/.test(t) || /^\s*(?:W|V|VA|Wp|mm)\b/.test(s.slice((m.index ?? 0) + t.length)))) t = t.replace(/[.’',]/g, '');
    else t = t.replace(',', '.');
    const v = Number(t);
    if (isFinite(v)) out.push(v);
  }
  return out;
}

/** Bereiche „a – b“ einer Zeile. */
export function ranges(s: string): [number, number][] {
  const out: [number, number][] = [];
  const re = /(\d+(?:[.,]\d+)?)\s*(?:V\s*)?(?:-|–|~|to|bis|\.\.\.)\s*(\d[\d.,]*)/g;
  for (const m of s.matchAll(re)) {
    const a = numbers(m[1])[0], b = numbers(m[2])[0];
    if (a !== undefined && b !== undefined && b > a) out.push([a, b]);
  }
  return out;
}

const fmt = (v: number | undefined) => (v === undefined || !isFinite(v) ? '' : String(Math.round(v * 1000) / 1000).replace('.', ','));

/** Teil der Zeile nach dem Begriff (damit Zahlen im Begriff selbst nicht stören). */
function after(line: string, re: RegExp): string {
  const m = line.match(re);
  if (!m || m.index === undefined) return line;
  let rest = line.slice(m.index + m[0].length);
  // Klammerzusatz direkt nach dem Begriff überspringen, z. B. „(Pmax)“ oder „(Udc min - Udc max)“
  rest = rest.replace(/^\s*(\([^)]*\)|\[[^\]]*\])/, '');
  return rest;
}


/** Wert aus einer Zeile mit mehreren Spalten wählen. */
function pick(vals: number[], col: number, ncols: number): number | undefined {
  if (!vals.length) return undefined;
  if (ncols > 1 && vals.length >= ncols) return vals[Math.min(col, vals.length - 1)];
  return vals[0];
}

// ---------- PV-Modul ----------

/** Tiefgestellte Zeichen in eigener Zeile („V“ / „OC“) an die vorige Zeile hängen. */
function mergeSubscripts(lines: string[]): string[] {
  const out: string[] = [];
  for (const l of lines) {
    if (out.length && /^(OC|SC|MPP|MP|max|mpp|oc|sc|PMPP|ISC|VOC)$/.test(l.trim())) out[out.length - 1] += ' ' + l.trim();
    else out.push(l);
  }
  return out;
}

export interface ModuleFields { hersteller: string; modell: string; wp: string; breite: string; laenge: string; voc: string; vmp: string; isc: string; imp: string; tkVoc: string; tkP: string }

const MOD_MAKERS = ['Jinko', 'LONGi', 'Trina', 'JA Solar', 'Aiko', 'Canadian Solar', 'Meyer Burger', 'REC', 'Q CELLS', 'Qcells', 'Hanwha', 'Maxeon', 'SunPower', 'Risen', 'Astronergy', 'DAS Solar', 'Huasun', 'Tongwei', 'Bauer', 'Viessmann', 'SoliTek', 'Axitec', 'Luxor', 'Heckert', 'Solarwatt', 'Sonnenstromfabrik', 'AE Solar', 'Recom', 'Sunova', 'Ulica', 'GCL', 'Yingli', 'Talesun', 'Phono', 'Hyundai', 'LG', 'Panasonic', 'Fronius', 'Huawei', 'SMA', 'Kostal', 'SolarEdge', 'Sungrow', 'GoodWe', 'Growatt', 'Fox ESS', 'SolaX', 'Solis', 'Hoymiles', 'Deye', 'Sigenergy', 'ZCS', 'Azzurro', 'KACO', 'Delta', 'Victron', 'Enphase', 'Senec', 'E3/DC', 'sonnen', 'BYD', 'Würth', 'K2 Systems', 'Schletter', 'IBC Solar', 'IBC', 'Renusol', 'Esdec', 'FuturaSun', 'Peimar', 'Sunerg', 'Viridian', 'Longi', 'Sunrise', 'SunPower', 'Fronius', 'Sofar', 'Zucchetti', 'Tigo', 'APsystems'];

function maker(text: string): string {
  const t = text.toLowerCase();
  let best = '', at = Infinity;
  for (const m of MOD_MAKERS) {
    const i = t.indexOf(m.toLowerCase());
    if (i >= 0 && i < at && (m.length > 3 || new RegExp(`\\b${m}\\b`, 'i').test(text))) { best = m; at = i; }
  }
  return best === 'IBC' ? 'IBC Solar' : best;
}

const CODE_RE = /\b[A-Z]{2,}[A-Z0-9]*[-–][A-Z0-9][A-Z0-9.\-–/]{2,}\b/g;
const NOT_CODE = /^(IEC|UL|EN|DIN|VDE|ISO|CEI|AS|NZS|TÜV|STC|NOCT|IP\d)/;

/** Zeile mit genau n Modellkennungen (Spaltenköpfe). */
function columnCodes(lines: string[], n: number): string[] | null {
  for (const l of lines.slice(0, 60)) {
    const c = [...l.matchAll(CODE_RE)].map(m => m[0]).filter(x => !NOT_CODE.test(x));
    if (c.length === n) return c;
  }
  return null;
}


/** Modellbezeichnung: auffällige Kennung wie „JKM440N-54HL4R-B“ oder „SUN2000-10KTL-M1“. */
function modelCode(lines: string[]): string {
  for (const l of lines.slice(0, 40)) for (const m of l.matchAll(CODE_RE)) if (!NOT_CODE.test(m[0])) return m[0];
  return '';
}

const RE = {
  pmax: /(Maximum Power\b|Max(?:imum|\.)?\s*Power\s*\(?P|Nennleistung|Rated (?:Maximum )?Power|Peak Power|Nominal (?:Max(?:imum)?\.? )?Power|P\s?max\b|P\s?mpp\b|Leistung\s*P)/i,
  vmp: /(Max(?:imum|\.)?\s*Power\s*Voltage|Optimum Operating Voltage|MPP[- ]?Spannung|Spannung bei P\s?max|V\s?mpp?\b|U\s?mpp\b)/i,
  imp: /(Max(?:imum|\.)?\s*Power\s*Current|Optimum Operating Current|MPP[- ]?Strom|Strom bei P\s?max|I\s?mpp?\b)/i,
  voc: /(Open[- ]Circuit Voltage|Leerlaufspannung|V\s?oc\b|U\s?oc\b)/i,
  isc: /(Short[- ]Circuit Current|Kurzschlussstrom|I\s?sc\b)/i,
  tk: /(%\s*\/\s*(?:°C|K|℃|° C)|%\s*per\s*(?:°C|K))/i,
};

/**
 * Tabelle mit einer Zeile je Leistungsklasse (z. B. Meyer Burger): nur Zahlen, gleiche Anzahl,
 * erste Spalte aufsteigend 100–900 W. Die Spalten werden über die Physik zugeordnet:
 * Pmax = Klasse, Vmp · Imp ≈ Pmax, Voc etwas über Vmp, Isc etwas über Imp (jeweils STC, also die größten Werte).
 */
function classTable(lines: string[]): { cls: number; p: number; vmp: number; imp: number; voc?: number; isc?: number }[] | null {
  const numeric = (l: string) => /^[\d\s.,+\-–]+$/.test(l) ? numbers(l) : null;
  for (let i = 0; i < lines.length; i++) {
    const first = numeric(lines[i]);
    if (!first || first.length < 5 || first[0] < 100 || first[0] > 900) continue;
    const rows = [first];
    for (let j = i + 1; j < lines.length; j++) {
      const r = numeric(lines[j]);
      if (!r || r.length !== first.length || r[0] <= rows[rows.length - 1][0]) break;
      rows.push(r);
    }
    if (rows.length < 2) continue;
    const out = rows.map(r => {
      const cls = r[0];
      const rest = r.slice(1);
      const p = rest.find(x => Math.abs(x - cls) <= cls * 0.02) ?? cls;
      let best: { vmp: number; imp: number; err: number } | null = null;
      for (const a of rest) for (const b of rest) {
        if (a < 15 || a > 120 || b < 2 || b > 30) continue;
        const err = Math.abs(a * b - p) / p;
        if (err < 0.04 && (!best || err < best.err)) best = { vmp: a, imp: b, err };
      }
      if (!best) return null;
      const voc = rest.filter(x => x > best!.vmp && x <= best!.vmp * 1.4).sort((x, y) => y - x)[0];
      const isc = rest.filter(x => x > best!.imp && x <= best!.imp * 1.3).sort((x, y) => y - x)[0];
      return { cls, p, vmp: best.vmp, imp: best.imp, voc, isc };
    });
    if (out.every(x => x)) return out as any;
  }
  return null;
}

/** Produktname aus der Titelzeile mit dem Herstellernamen (Rest des Wortes überspringen, z. B. „JinkoSolar“). */
function productTitle(lines: string[], mk: string): string {
  if (!mk) return '';
  for (const l of lines.slice(0, 40)) {
    const i = l.toLowerCase().indexOf(mk.toLowerCase());
    if (i < 0) continue;
    const rest = l.slice(i + mk.length).replace(/^\S*\s*/, m => (/^\s/.test(m) ? '' : '') ).trim();
    const t = (/^\S/.test(l.slice(i + mk.length)) ? l.slice(i + mk.length).replace(/^\S*\s*/, '') : rest)
      .split(/\s{2,}|[.:;,|]| – | - /)[0].trim();
    if (t && t.length <= 40 && /[A-Za-z]/.test(t) && !/^(GmbH|AG|Co|Ltd|warranty|materials)/i.test(t)) return t;
  }
  return '';
}

export function parseModule(all: string[], fileName: string, cls = -1): Parsed<ModuleFields> & { col: number } {
  const doc = splitDoc(all);
  const title = doc.title;
  const lines = mergeSubscripts(doc.lines);
  const text = lines.join('\n');
  const tbl = classTable(lines);
  if (tbl) return parseModuleTable(lines, text, fileName, tbl, cls, title);
  const v: Partial<Record<keyof ModuleFields, string>> = {};
  const st: Partial<Record<keyof ModuleFields, FieldState>> = {};

  // Leistungsklassen aus der Pmax-Zeile (STC: erste passende Zeile)
  let classes: number[] = [];
  const pl = lines.find(l => RE.pmax.test(l) && numbers(after(l, RE.pmax)).some(x => x >= 100 && x <= 900));
  if (pl) classes = numbers(after(pl, RE.pmax)).filter(x => x >= 100 && x <= 900);
  // Klassen nur übernehmen, wenn sie aufsteigend sind (Spalten), sonst erste Zahl
  if (classes.length > 1 && !classes.every((x, i) => !i || x > classes[i - 1])) classes = classes.slice(0, 1);
  const n = classes.length;
  const col = cls >= 0 && cls < n ? cls : Math.max(0, Math.floor((n - 1) / 2));

  const take = (key: keyof ModuleFields, re: RegExp, lo: number, hi: number) => {
    const f = lines.find(l => re.test(l) && !RE.tk.test(l) && numbers(after(l, re)).some(x => x >= lo && x <= hi));
    if (!f) { st[key] = 'no'; return; }
    const vals = numbers(after(f, re)).filter(x => x >= lo && x <= hi);
    v[key] = fmt(pick(vals, col, n));
    st[key] = n > 1 && vals.length !== n ? 'chk' : 'ok';
  };
  if (n) { v.wp = fmt(classes[col]); st.wp = 'ok'; } else st.wp = 'no';
  take('vmp', RE.vmp, 10, 100);
  take('imp', RE.imp, 1, 30);
  take('voc', RE.voc, 10, 110);
  take('isc', RE.isc, 1, 30);

  tkFields(lines, v, st, col, n, num(v.voc));
  moduleMeta(lines, text, fileName, n ? fmt(classes[col]) : '', n, v, st, title);

  return { values: v, state: st, classes: classes.map(x => `${fmt(x)} Wp`), classLabel: 'Leistungsklasse', col };
}

/** Temperaturkoeffizienten Voc und Pmax (auch „V β … OC“ und „P γ … MPP“). */
function tkFields(lines: string[], v: Partial<Record<keyof ModuleFields, string>>, st: Partial<Record<keyof ModuleFields, FieldState>>, col = 0, n = 1, voc = NaN) {
  const tkRe = /(%\s*\/\s*(?:°C|K|℃|° C)|%\s*per\s*(?:°C|K)|mV\s*\/\s*(?:°C|K|℃))/i;
  const tkLine = (re: RegExp) => lines.find(l => re.test(l) && tkRe.test(l)) ?? lines.find((l, i) => re.test(l) && tkRe.test(lines[i + 1] ?? ''));
  const tkVal = (l: string | undefined, isVoc: boolean) => {
    if (!l) return undefined;
    const clean = l.replace(/\d+\s*°?C\b(?!\s*\))/g, ' ').replace(/\([^)]*\)/g, m => (/%|mV/.test(m) ? ' ' : m));
    if (isVoc && /mV\s*\//i.test(l)) {
      // Angabe in mV/K: auf %/K umrechnen (bezogen auf Voc)
      const vals = numbers(clean).filter(y => Math.abs(y) >= 5 && Math.abs(y) <= 400);
      const mv = pick(vals, col, n);
      if (mv === undefined || !isFinite(voc) || !voc) return undefined;
      return -Math.abs(mv / 1000 / voc * 100);
    }
    const vals = numbers(clean).filter(y => Math.abs(y) > 0.01 && Math.abs(y) < 1);
    const x = pick(vals, col, n);
    return x === undefined ? undefined : -Math.abs(x);
  };
  const tv = tkVal(tkLine(/(V\s?oc|U\s?oc|Open[- ]Circuit Voltage|Leerlaufspannung|tensione di circuito|\bOC\b|β)/i), true);
  const tp = tkVal(tkLine(/(P\s?max|P\s?mpp|Maximum Power|Nennleistung|Leistung|\bMPP\b.*γ|γ.*\bMPP\b|\bPMPP\b|potenza)/i), false);
  v.tkVoc = fmt(tv === undefined ? undefined : Math.round(tv * 1000) / 1000); st.tkVoc = tv === undefined ? 'no' : 'ok';
  v.tkP = fmt(tp); st.tkP = tp === undefined ? 'no' : 'ok';
}

const num = (s: string | undefined) => (s ? Number(s.replace(',', '.')) : NaN);

/** Produktname aus dem Titel: ohne Hersteller und ohne Liste der Leistungsklassen. */
function cleanTitle(title: string, mk: string): string {
  let t = title;
  for (const m of mk ? [mk, mk.split(' ')[0]] : []) t = t.replace(new RegExp('\\b' + m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\S*', 'i'), ' ');
  t = t.replace(/\b\d{3}(?:\s*(?:[-–\/,]|bis|to)\s*\d{3})+\b/g, ' ')   // 410 - 425, 400 / 405 / …
    .replace(/\b\d{3}\s*(?:Wp|W)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
  return t.length > 50 ? t.slice(0, 50) : t;
}

/** Maße und Hersteller/Modell (gemeinsam für beide Tabellenarten). */
function moduleMeta(lines: string[], text: string, fileName: string, wp: string, n: number, v: Partial<Record<keyof ModuleFields, string>>, st: Partial<Record<keyof ModuleFields, FieldState>>, docTitle = '') {
  const dm = text.match(/(\d{4})\s*(?:mm)?\s*[x×*X]\s*(\d{3,4})\s*(?:mm)?\s*[x×*X]\s*(\d{2})/);
  if (dm) { const a = +dm[1], b = +dm[2]; v.laenge = String(Math.max(a, b)); v.breite = String(Math.min(a, b)); st.laenge = st.breite = 'ok'; }
  else st.laenge = st.breite = 'no';
  v.hersteller = maker(text); st.hersteller = v.hersteller ? 'ok' : 'no';
  const title = cleanTitle(docTitle, v.hersteller ?? '') || productTitle(lines, v.hersteller ?? '');
  const code = modelCode(lines) || (text.match(/(?:Product type|Typ|Type|Model(?:l)?)\s*:\s*([A-Za-z0-9_\-.]{4,})/i)?.[1] ?? '');
  const base = title || code || fileName.replace(/\.pdf$/i, '');
  v.modell = wp && (n > 1 || title) ? `${base} ${wp} Wp` : base;
  st.modell = 'chk';
}

function parseModuleTable(lines: string[], text: string, fileName: string, tbl: NonNullable<ReturnType<typeof classTable>>, cls: number, docTitle = ''): Parsed<ModuleFields> & { col: number } {
  const v: Partial<Record<keyof ModuleFields, string>> = {};
  const st: Partial<Record<keyof ModuleFields, FieldState>> = {};
  const n = tbl.length;
  const col = cls >= 0 && cls < n ? cls : Math.max(0, Math.floor((n - 1) / 2));
  const r = tbl[col];
  v.wp = fmt(r.p); st.wp = 'ok';
  v.vmp = fmt(r.vmp); st.vmp = 'ok';
  v.imp = fmt(r.imp); st.imp = 'ok';
  v.voc = fmt(r.voc); st.voc = r.voc ? 'chk' : 'no';
  v.isc = fmt(r.isc); st.isc = r.isc ? 'chk' : 'no';
  tkFields(lines, v, st, col, n, r.voc ?? NaN);
  moduleMeta(lines, text, fileName, fmt(r.p), n, v, st, docTitle);
  return { values: v, state: st, classes: tbl.map(x => `${fmt(x.p)} Wp`), classLabel: 'Leistungsklasse', col };
}

// ---------- Wechselrichter ----------

export interface InverterFields { hersteller: string; modell: string; hybrid: string; phasen: string; kw: string; mppt: string; udcMax: string; mppMin: string; mppMax: string; imax: string }

const RI = {
  kw: /(AC[- ]Nennleistung|Nennausgangsleistung|AC nominal output|Nominal AC (?:output )?power|Rated (?:AC )?output power|Rated power|Nominal output power|Rated AC power|Potenza nominale(?: AC)?|Potenza AC nominale|P\s?ac,\s?r\b)/i,
  mppt: /(Number of MPP(?:T)?\s*trackers|Anzahl (?:der )?MPP(?:-?T)?(?:-Tracker)?|Number of MPPTs?|MPP[- ]?Tracker|MPPT[- ]Anzahl|No\. of MPPTs?|Numero (?:di )?MPPT|Numero inseguitori)/i,
  udc: /(Max(?:imum|\.)?\s*(?:DC )?input voltage|Max(?:imale|\.)?\s*(?:DC[- ])?Eingangsspannung|U\s?dc\s?max|Max\.?\s*DC[- ]Spannung|DC input voltage range|DC[- ]Eingangsspannungsbereich|Tensione (?:DC )?(?:di ingresso )?massima|Max\.? PV input voltage)/i,
  mppRated: /(Full[- ]load MPPT voltage range|Full power MPPT voltage range|MPPT voltage range at (?:nominal|rated) power|MPP[- ]Spannungsbereich\s*\(?bei Nenn|MPP voltage range\s*\(?at rated|U\s?mpp\s?min\s*[-–]\s*U\s?mpp\s?max)/i,
  mpp: /(MPP voltage range|MPP[- ]Spannungsbereich|MPPT voltage range|Intervallo di tensione MPP)/i,
  mppOp: /(MPPT operating voltage range|Operating voltage range|Betriebsspannungsbereich|Usable MPP voltage range|Nutzbarer MPP[- ]Spannungsbereich)/i,
  imax: /(Max(?:imum|\.)?\s*(?:usable\s*)?(?:DC |PV )?input current|Max(?:imal(?:er)?|\.)?\s*(?:nutzbarer\s*)?Eingangsstrom|I\s?dc\s?max|Max\.?\s*current per MPPT|Max(?:imum)? input current per MPPT|Corrente (?:massima )?(?:di )?ingresso)/i,
};

/** Zeilen ab einem Treffer; steht der Wert in der nächsten Zeile (zweizeilige Beschriftung), diese mitnehmen. */
function findAll(lines: string[], re: RegExp, accept: (rest: string, line: string) => boolean = r => /\d/.test(r)): { i: number; rest: string; line: string }[] {
  const out: { i: number; rest: string; line: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!re.test(l)) continue;
    let rest = after(l, re);
    if (!/\d{2}/.test(rest.replace(/\([^)]*\)/g, ''))) {
      // Wert steht in einer der nächsten beiden Zeilen (Beschriftung über zwei Zeilen, Wert mittig)
      for (const k of [i + 1, i + 2]) {
        const nx = lines[k] ?? '';
        if (/^(?:[A-Za-z]{1,6}\s+)?[\d<>~]/.test(nx.replace(/^[A-Za-z]+\s+(?=V|A|W|kW)/, ''))) { rest = rest + ' ' + nx.replace(/^[A-Za-zäöüÄÖÜ]+\s+(?=(?:V|A|W|kW|Wpeak|VA)\s)/, ''); break; }
      }
    }
    if (accept(rest, l)) out.push({ i, rest, line: l });
  }
  return out;
}

/** Spaltenköpfe wie „Verto 15.0 Plus Verto 17.5 Plus Verto 20.0 Plus“ in n Namen zerlegen (passend zu den Leistungen). */
function headerNames(lines: string[], pw: number[], near: number): string[] | null {
  const n = pw.length;
  let best: { d: number; parts: string[] } | null = null;
  for (let i = Math.max(0, near - 80); i < Math.min(lines.length, near + 40); i++) {
    const l = lines[i];
    const w = l.split(' ')[0];
    if (!w || w.length < 2 || /^\d/.test(w)) continue;
    const parts = l.split(new RegExp(`(?=\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b)`)).map(x => x.trim()).filter(Boolean);
    if (parts.length !== n || !parts.every(p => p.length <= 30)) continue;
    // Zahl im Namen muss zur Leistung der Spalte passen (30.0 ≈ 29,99 kW)
    const ok = parts.every((p, k) => { const x = numbers(p.slice(w.length))[0]; return x !== undefined && Math.abs(x - pw[k]) <= Math.max(0.2, pw[k] * 0.02); });
    if (ok && (!best || Math.abs(i - near) < best.d)) best = { d: Math.abs(i - near), parts };
  }
  return best?.parts ?? null;
}

export function parseInverter(all: string[], fileName: string, cls = -1): Parsed<InverterFields> & { col: number } {
  const doc = splitDoc(all);
  const lines = doc.lines;
  const text = lines.join('\n');
  const v: Partial<Record<keyof InverterFields, string>> = {};
  const st: Partial<Record<keyof InverterFields, FieldState>> = {};

  // Geräte in Spalten: alle Zeilen mit der AC-Nennleistung (auch mehrere Tabellen, z. B. auf verschiedenen Seiten)
  const toKw = (x: number) => (x >= 500 ? x / 1000 : x);
  const tables = findAll(lines, RI.kw, r => /\b(?:k?W|k?VA)\b/.test(r) && numbers(r).some(x => toKw(x) >= 0.5 && toKw(x) <= 250))
    .map(t => ({ i: t.i, page: doc.pageOf[t.i], pw: numbers(t.rest).filter(x => x > 0).map(toKw).filter(x => x >= 0.5 && x <= 250) }))
    .filter(t => t.pw.length);
  // gleiche Tabelle doppelt (z. B. Full Backup) nicht zweimal zählen
  const uniq: typeof tables = [];
  for (const t of tables) if (!uniq.some(u => u.pw.join() === t.pw.join())) uniq.push(t);
  const classes: { kw: number; t: number; c: number }[] = [];
  uniq.forEach((t, ti) => {
    const multi = t.pw.length > 1 && t.pw.every((x, i) => !i || x >= t.pw[i - 1]);
    (multi ? t.pw : t.pw.slice(0, 1)).forEach((kw, c) => classes.push({ kw, t: ti, c }));
  });
  const sel = classes.length ? classes[cls >= 0 && cls < classes.length ? cls : classes.length - 1] : null;
  const col = sel ? classes.indexOf(sel) : 0;
  const tab = sel ? uniq[sel.t] : null;
  const n = tab ? classes.filter(x => x.t === sel!.t).length : 1;
  const c = sel ? sel.c : 0;
  if (sel) { v.kw = fmt(sel.kw); st.kw = 'ok'; } else st.kw = 'no';

  // Suche bevorzugt auf der Seite der gewählten Tabelle
  const scoped = (re: RegExp, accept?: (rest: string, line: string) => boolean) => {
    const hits = findAll(lines, re, accept);
    if (!tab) return hits[0] ?? null;
    return hits.find(h => doc.pageOf[h.i] === tab.page) ?? hits[0] ?? null;
  };

  const mp = scoped(RI.mppt, r => numbers(r).some(x => Number.isInteger(x) && x >= 1 && x <= 12));
  const mv = mp ? numbers(mp.rest).filter(x => x >= 1 && x <= 12 && Number.isInteger(x)) : [];
  if (mv.length) { v.mppt = String(pick(mv, c, n)); st.mppt = 'ok'; } else st.mppt = 'no';

  const ud = scoped(RI.udc, r => numbers(r).some(x => x >= 100 && x <= 1600));
  if (ud) {
    const r = ranges(ud.rest), nums = numbers(ud.rest).filter(x => x >= 100 && x <= 1600);
    const val = r.length ? (n > 1 && r.length >= n ? r[c][1] : r[0][1]) : pick(nums, c, n);
    if (val) { v.udcMax = fmt(val); st.udcMax = 'ok'; } else st.udcMax = 'no';
  } else st.udcMax = 'no';

  const rangeOf = (h: { rest: string } | null) => {
    if (!h) return null;
    const r = ranges(h.rest).filter(x => x[1] >= 100);
    if (!r.length) return null;
    return { r: n > 1 && r.length >= n ? r[c] : r[0], multi: r.length > 1 && r.length < n };
  };
  const hasRange = (rest: string) => ranges(rest).some(x => x[1] >= 100);
  const notUsable = (rest: string, line: string) => hasRange(rest) && !/nutzbar|usable|operating|betrieb|start/i.test(line);
  const rated = rangeOf(scoped(RI.mppRated, hasRange));
  const plain = rated ? null : rangeOf(scoped(RI.mpp, notUsable));
  const op = rated || plain ? null : rangeOf(scoped(RI.mppOp, hasRange));
  const mr = rated ?? plain ?? op;
  if (mr) {
    v.mppMin = fmt(mr.r[0]); v.mppMax = fmt(mr.r[1]);
    st.mppMin = st.mppMax = (rated || plain) && !mr.multi ? 'ok' : 'chk';
  } else st.mppMin = st.mppMax = 'no';

  const im = scoped(RI.imax, (r, line) => !/batter/i.test(line) && numbers(r).some(x => x >= 3 && x <= 60));
  if (im) {
    const vals = numbers(im.rest).filter(x => x >= 3 && x <= 60);
    const slashes = [...im.rest.matchAll(/(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/g)];
    const sl = slashes.length ? (n > 1 && slashes.length >= n ? slashes[c] : slashes[0]) : null;
    if (sl) { v.imax = `${fmt(numbers(sl[1])[0])} / ${fmt(numbers(sl[2])[0])}`; st.imax = n > 1 && slashes.length !== n ? 'chk' : 'ok'; }
    else if (vals.length) { v.imax = fmt(pick(vals, c, n)); st.imax = n > 1 && vals.length !== n ? 'chk' : 'ok'; }
    else st.imax = 'no';
  } else st.imax = 'no';

  v.hybrid = /hybrid|batter(y|ie)|speicher|storage|accumulo/i.test(text) ? 'ja' : 'nein'; st.hybrid = 'chk';
  v.phasen = /3\s*~|three[- ]phase|dreiphasig|trifase|3\s*\/\s*N\s*\/\s*PE|3W\s*\+\s*N|3L\s*\/\s*N|400\s*V\s*\/\s*230|3~\s*\(?N\)?PE/i.test(text) ? '3'
    : /1\s*~|single[- ]phase|einphasig|monofase|1~NPE|L\s*\/\s*N\s*\/\s*PE/i.test(text) ? '1' : '';
  st.phasen = v.phasen ? 'ok' : 'no';

  v.hersteller = maker(text); st.hersteller = v.hersteller ? 'ok' : 'no';
  const names = tab && n > 1 ? headerNames(lines, classes.filter(x => x.t === sel!.t).map(x => x.kw), tab.i) : null;
  const cols = !names && n > 1 ? columnCodes(lines, n) : null;
  const title = cleanTitle(doc.title, v.hersteller ?? '');
  v.modell = names?.[c] ?? cols?.[c] ?? (modelCode(lines) || (title ? title + (sel && classes.length > 1 ? ` ${fmt(sel.kw)}` : '') : fileName.replace(/\.pdf$/i, '')));
  st.modell = 'chk';

  return { values: v, state: st, classes: classes.length > 1 ? classes.map(x => `${fmt(x.kw)} kW`) : [], classLabel: 'Gerät (Leistung)', col };
}

// ---------- Optimierer ----------

export interface OptimizerFields { hersteller: string; modell: string; pmax: string; umax: string; imp: string; isc: string }

export function parseOptimizer(all: string[], fileName: string, _cls = -1): Parsed<OptimizerFields> & { col: number } {
  const doc = splitDoc(all);
  const lines = doc.lines;
  const text = lines.join('\n');
  const v: Partial<Record<keyof OptimizerFields, string>> = {};
  const st: Partial<Record<keyof OptimizerFields, FieldState>> = {};
  const first = (re: RegExp, lo: number, hi: number, notRe?: RegExp) => {
    const h = findAll(lines, re, (r, l) => (!notRe || !notRe.test(l)) && numbers(r).some(x => x >= lo && x <= hi))[0];
    return h ? numbers(h.rest).find(x => x >= lo && x <= hi) : undefined;
  };
  const set = (k: keyof OptimizerFields, x: number | undefined) => { v[k] = fmt(x); st[k] = x === undefined ? 'no' : 'ok'; };
  set('pmax', first(/(Max(?:imum|\.)?\s*(?:output |input |rated |module )?power|Max(?:imale|\.)?\s*(?:Eingangs|Modul)?leistung|P\s?max|Nennleistung)/i, 100, 2000));
  set('umax', first(/(Max(?:imum|\.)?\s*input voltage|Max(?:imale|\.)?\s*Eingangsspannung|Input voltage range|Eingangsspannungsbereich)/i, 20, 200, /system/i));
  // Imp/Isc: „15 A/20 A“ oder getrennte Zeilen
  const both = findAll(lines, /(I\s?MP\s*\/\s*I\s?SC|Imp\s*\/\s*Isc)/i, r => numbers(r).length >= 2)[0];
  if (both) { const nn = numbers(both.rest).filter(x => x >= 3 && x <= 40); set('imp', nn[0]); set('isc', nn[1]); }
  else {
    set('imp', first(/(Max(?:imum|\.)?\s*(?:input |cont\.?\s*|continuous )?current|Max(?:imaler|\.)?\s*Eingangsstrom|I\s?mp\b)/i, 3, 40, /short|kurzschluss|output|ausgang|fuse/i));
    set('isc', first(/(Short[- ]circuit current|Kurzschlussstrom|I\s?sc\b)/i, 3, 40));
  }
  v.hersteller = maker(text); st.hersteller = v.hersteller ? 'ok' : 'no';
  const code = modelCode(lines);
  v.modell = (cleanTitle(doc.title, v.hersteller ?? '') || code || fileName.replace(/\.pdf$/i, '')) + (v.pmax && !/\d{3}\s*W/.test(doc.title) ? ` ${v.pmax} W` : '');
  st.modell = 'chk';
  return { values: v, state: st, classes: [], classLabel: '', col: 0 };
}
