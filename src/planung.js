'use strict';
/* ================= Planung: Übersicht | Tag | Woche | Monat | Aufgaben (Seite „Heute“) =================
   Daten: HTT-Daten\planung.json {termine:[], aufgaben:[]}
   Projekte und Wartungen kommen aus _heute\angebote.json → plan (schreibt das Angebots-Modul), ersatzweise aus projekte.json.
   Termin:  {id, art:'projekt'|'wartung'|'frei', root, pnr, wid, kundeId, titel, kunde, ort, von, bis, sa, wann:'g'|'v'|'n'|'u', zeit, zeitBis, wer:[], fremd, notiz}
   Aufgabe: {id, text, gruppe:'bau'|'weg'|'bes', root, pnr, titel, kunde, wer, datum, notiz, erledigt} */
let planSeg = 'u', planTag = '', planWer = '', planAlle = false;
let PL = {da: false, err: '', termine: [], aufgaben: [], pruef: [], vorlagen: null};
const PL_SEG = [['u', 'Übersicht'], ['t', 'Tag'], ['w', 'Woche'], ['m', 'Monat'], ['a', 'Aufgaben']];
const PL_WANN = {g: 'ganztags', v: 'vormittags', n: 'nachmittags'};
const PL_GRP = [['bau', '🏗', 'Auf der Baustelle'], ['weg', '🚐', 'Unterwegs & Besorgungen'], ['bes', '📐', 'Besichtigen & ausmessen']];
const PL_FARBEN = ['#2563eb', '#059669', '#d97706', '#db2777', '#0891b2', '#ca8a04', '#4f46e5', '#65a30d'];
const PL_MON = ['Jänner', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const PL_WT = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

// ---------- Datum (immer als JJJJ-MM-TT, gerechnet am Mittag – sicher bei Zeitumstellung)
const plD = iso => new Date(iso + 'T12:00:00');
const plIso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const plPlus = (iso, n) => { const d = plD(iso); d.setDate(d.getDate() + n); return plIso(d); };
const plWt = iso => plD(iso).getDay();
const plMo = iso => plPlus(iso, -((plWt(iso) + 6) % 7));
const plTM = iso => plD(iso).getDate() + '. ' + PL_MON[plD(iso).getMonth()];
const plKurz = iso => PL_WT[plWt(iso)].slice(0, 2) + ' ' + plTM(iso) + (iso.slice(0, 4) !== heuteISO().slice(0, 4) ? ' ' + iso.slice(0, 4) : '');
function plKW(iso) { const d = plD(plPlus(plMo(iso), 3)), j = plD(d.getFullYear() + '-01-04'); return 1 + Math.round((d - plD(plPlus(plMo(plIso(j)), 3))) / (7 * 864e5)); }
function plOstern(y) { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), t = (h + l - 7 * m + 114) % 31 + 1; return `${y}-${String(mo).padStart(2, '0')}-${String(t).padStart(2, '0')}`; }
const PL_FT = {};
function plFeiertag(iso) { // Italien + Pfingstmontag (Südtirol); 4. Oktober seit 2026 wieder Feiertag
  const y = +iso.slice(0, 4);
  if (!PL_FT[y]) { const o = plOstern(y); PL_FT[y] = {[y + '-01-01']: 'Neujahr', [y + '-01-06']: 'Heilige Drei Könige', [o]: 'Ostersonntag', [plPlus(o, 1)]: 'Ostermontag', [y + '-04-25']: 'Tag der Befreiung', [y + '-05-01']: 'Tag der Arbeit', [plPlus(o, 50)]: 'Pfingstmontag', [y + '-06-02']: 'Tag der Republik', [y + '-08-15']: 'Mariä Himmelfahrt', ...(y >= 2026 ? {[y + '-10-04']: 'Hl. Franz von Assisi'} : {}), [y + '-11-01']: 'Allerheiligen', [y + '-12-08']: 'Mariä Empfängnis', [y + '-12-25']: 'Weihnachten', [y + '-12-26']: 'Stephanstag'}; }
  return PL_FT[y][iso] || '';
}

// ---------- Laden und Speichern
let planReihe = Promise.resolve();   // Lesen und Schreiben laufen der Reihe nach
function planLaden() { return (planReihe = planReihe.then(planLesen)); }
async function planLesen() {
  try { const f = await readJ(kj(cfg.settings.kernPfad, 'planung.json')); PL = {da: true, err: '', termine: (f && f.termine) || [], aufgaben: (f && f.aufgaben) || [], pruef: (f && f.pruef) || [], vorlagen: (f && f.vorlagen) || null}; }
  catch (e) { PL = {...PL, da: true, err: 'planung.json ist nicht lesbar: ' + (e.message || e)}; }
}
// Änderungen laufen der Reihe nach; vor jedem Schreiben wird neu gelesen. Eine unlesbare Datei wird nie überschrieben.
function planAendern(fn) {
  const lauf = planReihe.then(() => kernSperre(async () => {
    await kSich('planung.json');
    const p = kj(cfg.settings.kernPfad, 'planung.json'), f = (await readJ(p)) || {app: 'htt-daten', v: 1, typ: 'planung', termine: [], aufgaben: []};
    f.termine = f.termine || []; f.aufgaben = f.aufgaben || []; f.pruef = f.pruef || [];
    fn(f); f.geaendert = nowI();
    await call('write_json_file', {path: p, data: JSON.stringify(f, null, 1)});
    PL = {da: true, err: '', termine: f.termine, aufgaben: f.aufgaben, pruef: f.pruef, vorlagen: f.vorlagen || null};
  }));
  planReihe = lauf.catch(() => {});
  return lauf.then(() => { planNeu(); return true; }, e => { toast('Nicht gespeichert: ' + (e.message || e), 'err'); planNeu(); return false; });
}
function planNeu() { if (tab === 'heute' && !aktivModul) renderHeute(); }

// ---------- Quellen
function planProjekte() {
  const d = heute.plan; if (d && d.projekte) return d.projekte;
  return (stamm.projekte || []).map(p => ({root: '', pnr: p.id, titel: p.titel || '', kunde: p.kundeName || '', ort: p.baustelle || '', laeuft: false, ist: 0, soll: 0}));
}
const planWart = () => (heute.plan && heute.plan.wart) || [];
const plGleich = (a, b) => !!((a.root && a.root === b.root) || (a.pnr && a.pnr === b.pnr));
function plAkt(t) { // aktuelle Angaben aus Projekt/Wartung, sonst der gespeicherte Stand
  const q = t.art === 'wartung' ? planWart().find(w => w.id === t.wid) : (t.root || t.pnr) ? planProjekte().find(p => plGleich(p, t)) : null;
  return q ? {...t, pnr: q.pnr || t.pnr || '', titel: q.titel || t.titel, kunde: q.kunde, ort: q.ort} : t;
}
function plFarbe(t) { if (t.art === 'wartung') return '#7c3aed'; if (t.art !== 'projekt') return '#64748b'; let h = 0; for (const c of String(t.root || t.pnr)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PL_FARBEN[h % PL_FARBEN.length]; }
const plWann = t => t.wann === 'u' ? (t.zeit || '') + (t.zeitBis ? '–' + t.zeitBis : '') : PL_WANN[t.wann] || 'ganztags';
const plTitel = t => (t.art === 'wartung' ? '🔧 ' : t.pnr ? t.pnr + ' ' : '') + (t.titel || '(ohne Titel)');
function planPersonen(T = []) {
  const L = stamm.personen.filter(p => !p.geloescht && p.aktiv !== false).map(p => ({id: p.id, name: p.name || p.id}));
  if (!L.length) L.push({id: 'ich', name: 'Ich'});
  [...new Set(T.flatMap(t => t.wer || []))].forEach(id => { if (!L.some(p => p.id === id)) { const p = stamm.personen.find(x => x.id === id); L.push({id, name: p ? p.name : id === 'ich' ? 'Ich' : 'Unbekannt', alt: true}); } });
  return L;
}
const plNamen = t => [...(t.wer || []).map(id => (planPersonen([t]).find(p => p.id === id) || {}).name), t.fremd].filter(Boolean).join(', ');
// Mehrtägige Termine lassen Sonn- und Feiertage aus, Samstage nur mit Häkchen; ein Termin an einem einzigen Tag gilt immer
function plAm(t, iso) { if (iso < t.von || iso > (t.bis || t.von)) return false; if (t.von === (t.bis || t.von)) return true; const w = plWt(iso); return w !== 0 && !(w === 6 && !t.sa) && !plFeiertag(iso); }
const PL_ORD = {g: '00:00', v: '08:00', n: '13:00'};
const plSort = (a, b) => (a.wann === 'u' ? a.zeit || '' : PL_ORD[a.wann] || '').localeCompare(b.wann === 'u' ? b.zeit || '' : PL_ORD[b.wann] || '');
const planAm = iso => PL.termine.filter(t => plAm(t, iso)).map(plAkt).sort(plSort);
function planOffen() { // laufende Projekte ohne kommenden Termin, Wartungen der nächsten 30 Tage
  const h = heuteISO(), g = plPlus(h, 30), K = PL.termine.filter(t => (t.bis || t.von) >= h);
  const n = v => (+v || 0).toLocaleString('de-DE', {maximumFractionDigits: 1});
  return [...planProjekte().filter(p => p.laeuft && !K.some(t => t.art === 'projekt' && plGleich(t, p))).map(p => ({was: 'p:' + (p.root || p.pnr), farbe: plFarbe({art: 'projekt', ...p}), t: [p.pnr, p.titel].filter(Boolean).join(' '), d: [p.kunde, p.soll ? `${n(p.ist)} von ${n(p.soll)} Stunden gemacht` : p.ist ? `${n(p.ist)} Stunden gemacht` : '', 'kein Termin'].filter(Boolean).join(' · ')})),
    ...planWart().filter(w => w.next <= g && !K.some(t => t.wid === w.id)).sort((a, b) => a.next.localeCompare(b.next)).map(w => ({was: 'w:' + w.id, farbe: '#7c3aed', t: '🔧 ' + w.titel, d: [w.kunde, (w.next < h ? 'überfällig seit ' : 'fällig bis ') + sDat(w.next)].filter(Boolean).join(' · ')}))];
}

// ---------- Bausteine
const plSegHtml = () => `<div class="seg">${PL_SEG.map(([k, l]) => `<button data-pl="seg:${k}" class="${planSeg === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
const plKopf = (h, s, nav) => `<div class="plk"><h1>${esc(h)}</h1>${s ? `<span class="muted">${esc(s)}</span>` : ''}${nav ? `<button data-pl="nav:-1" title="Zurück">‹</button><button data-pl="nav:0">${nav}</button><button data-pl="nav:1" title="Weiter">›</button>` : ''}<span class="sp"></span>${plSegHtml()}<button data-pl="menu" data-act="menu" title="Mehr">⋯</button></div>`;
const plKarte = (t, mitWann = true) => `<button class="plt" style="--c:${plFarbe(t)}" data-pl="t:${esc(t.id)}" title="${esc([plWann(t), plTitel(t), t.kunde, t.ort, plNamen(t), t.notiz].filter(Boolean).join('\n'))}">${mitWann ? `<i>${esc(plWann(t))}</i>` : ''}<b>${esc(plTitel(t))}</b>${t.kunde || t.ort ? `<i>${esc([t.kunde, t.ort].filter(Boolean).join(' · '))}</i>` : ''}${t.notiz ? `<i>✎ ${esc(t.notiz)}</i>` : ''}</button>`;
function plAufg(a0, {ort = true, tag = true} = {}) {
  const a = plAkt(a0), h = heuteISO(), ue = !a.erledigt && a.datum && a.datum < h, per = a.wer ? (planPersonen([{wer: [a.wer]}]).find(p => p.id === a.wer) || {}).name : '';
  const d = [a.erledigt ? 'erledigt am ' + plTM(plIso(new Date(a.erledigt))) : tag ? (a.datum ? (ue ? `<span class="ue">überfällig seit ${esc(plKurz(a.datum))}</span>` : esc(plKurz(a.datum))) : 'ohne Termin') : ue ? `<span class="ue">überfällig seit ${esc(plKurz(a.datum))}</span>` : '', ort ? esc([a.pnr, a.titel].filter(Boolean).join(' ')) : '', esc(per), esc(a.notiz), (a.fotos || []).length ? '📷 ' + a.fotos.length : ''].filter(Boolean).join(' · ');
  return `<div class="pla${a.erledigt ? ' er' : ''}"><button class="q" data-pl="ok:${esc(a.id)}" title="${a.erledigt ? 'Wieder öffnen' : 'Erledigt'}">${a.erledigt ? '✓' : ''}</button><div class="g" data-pl="a:${esc(a.id)}"><span class="tx">${esc(a.text)}</span>${d ? `<div class="muted">${d}</div>` : ''}</div></div>`;
}
const plOffenKarte = () => { const O = planOffen(); return `<div class="karte"><h3>Noch einzuplanen${O.length ? ` (${O.length})` : ''}</h3>${O.length ? O.map(o => `<div class="hz" style="cursor:default"><span class="hdot" style="background:${o.farbe}"></span><div class="hzt"><b>${esc(o.t)}</b><div class="muted">${esc(o.d)}</div></div><button data-pl="neu:${esc(o.was)}">Einplanen</button></div>`).join('') : `<div class="muted">${heute.plan ? '✓ Alle laufenden Projekte und fälligen Wartungen haben einen Termin.' : 'Laufende Projekte und Wartungen erscheinen hier, sobald „Projekte“ einmal geöffnet war.'}</div>`}</div>`; };
// Aufgaben eines Tages: an diesem Tag fällig; heute zusätzlich die überfälligen
function plAufgAm(iso) { const h = heuteISO(); return PL.aufgaben.filter(a => a.datum === iso || (iso === h && !a.erledigt && a.datum && a.datum < iso)).sort((a, b) => !!a.erledigt - !!b.erledigt || a.datum.localeCompare(b.datum)); }

// ---------- Ansichten
function planBereich() { const d = planTag;
  if (planSeg === 't') return [d]; if (planSeg === 'w') { const m = plMo(d); return [0, 1, 2, 3, 4, 5, 6].map(i => plPlus(m, i)); }
  if (planSeg === 'm') { const e = d.slice(0, 8) + '01', R = []; for (let x = e; x.slice(0, 7) === e.slice(0, 7); x = plPlus(x, 1)) R.push(x); return R; } return []; }
function planTagHtml() {
  const d = planTag, T = planAm(d), F = plFeiertag(d), P = planPersonen(T), A = plAufgAm(d), fr = T.filter(t => t.fremd);
  const box = (name, L, wer) => `<div class="karte"><h3>${esc(name)}</h3>${L.map(t => `<div class="pltz"><span>${esc(plWann(t))}</span>${plKarte(t, false)}</div>`).join('')}<button class="plus" data-pl="cell:${d}:${esc(wer)}">＋ Einplanen</button></div>`;
  return plKopf(PL_WT[plWt(d)], plTM(d) + ' ' + d.slice(0, 4) + (F ? ' · ' + F : ''), 'Heute') +
    `<div class="pl2">${P.map(p => box(p.name, T.filter(t => (t.wer || []).includes(p.id)), p.id)).join('')}${fr.length ? box('Fremdfirmen', fr.map(t => ({...t, notiz: [t.fremd, t.notiz].filter(Boolean).join(' · ')})), '*') : ''}</div>
    <div class="pl2" style="margin-top:14px">${PL_GRP.map(([k, ic, n]) => [k, ic, n, A.filter(a => (a.gruppe || 'bau') === k)]).filter(x => x[3].length || x[0] === 'bau').map(([k, ic, n, L]) => `<div class="karte"><h3>${ic} ${esc(n)}</h3>${L.map(a => plAufg(a, {tag: false})).join('')}<button class="plus" style="margin-top:6px" data-pl="aneu:${k}:${d}">＋ Aufgabe</button></div>`).join('')}<div class="karte"><h3>☑ Prüflisten</h3>${pfAm(d).map(p => pfZeile(p)).join('')}<button class="plus" style="margin-top:6px" data-pl="pfneu:${d}">＋ Prüfliste</button></div></div>`;
}
function planWocheHtml() {
  const R = planBereich(), h = heuteISO(), D = R.filter((d, i) => i < 6 || PL.termine.some(t => plAm(t, d))), je = Object.fromEntries(D.map(d => [d, planAm(d)])), P = planPersonen(D.flatMap(d => je[d]));
  const Z = [...P.map(p => [p.id, p.name, t => (t.wer || []).includes(p.id)]), ['*', 'Fremdfirmen', t => !!t.fremd]], l = D.length - 1;
  const html = `<div class="pw" style="grid-template-columns:104px repeat(5,minmax(0,1fr)) repeat(${D.length - 5},minmax(0,.7fr))"><div class="k" style="cursor:default"></div>${D.map((d, i) => `<div class="k${d === h ? ' hy' : ''}${i === l ? ' pl-re' : ''}" data-pl="tag:${d}" title="Tag öffnen">${PL_WT[plWt(d)]}<b>${plTM(d)}</b>${plFeiertag(d) ? `<span class="ft">${esc(plFeiertag(d))}</span>` : ''}</div>`).join('')}
   ${Z.map(([id, n, fn], zi) => `<div class="p${zi === Z.length - 1 ? ' pl-un' : ''}">${esc(n)}</div>${D.map((d, i) => `<div class="z${plFeiertag(d) ? ' ft' : ''}${i === l ? ' pl-re' : ''}${zi === Z.length - 1 ? ' pl-un' : ''}">${je[d].filter(fn).map(t => plKarte(id === '*' ? {...t, titel: t.fremd, pnr: '', art: t.art === 'wartung' ? 'frei' : t.art, kunde: plTitel(t)} : t)).join('')}<button class="plus" data-pl="cell:${d}:${esc(id)}" title="Einplanen">＋</button></div>`).join('')}`).join('')}</div>`;
  const A = PL.aufgaben.filter(a => !a.erledigt && a.datum && a.datum <= R[6] && (a.datum >= R[0] || (R[0] <= h && h <= R[6]))).sort((a, b) => a.datum.localeCompare(b.datum));
  return plKopf('Woche ' + plKW(planTag), plTM(R[0]) + ' – ' + plTM(R[5]) + ' ' + R[5].slice(0, 4), 'Diese Woche') + html + `<div class="pl2" style="margin-top:14px">${plOffenKarte()}<div class="karte"><h3>Aufgaben diese Woche${A.length ? ` (${A.length})` : ''}</h3>${A.slice(0, 8).map(a => plAufg(a)).join('') || '<div class="muted">Keine Aufgaben mit Datum in dieser Woche.</div>'}${A.length > 8 ? `<button class="link" data-pl="seg:a">+ ${A.length - 8} weitere</button>` : ''}</div></div>`;
}
function planMonatHtml() {
  const e = planTag.slice(0, 8) + '01', mon = e.slice(0, 7), h = heuteISO(), B = planBereich(), ende = plPlus(plMo(B[B.length - 1]), 6); let m = '<div class="h">KW</div>' + ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(x => `<div class="h">${x}</div>`).join('');
  for (let d = plMo(e); d <= ende; d = plPlus(d, 1)) { const w = plWt(d), F = plFeiertag(d), T = planAm(d), n = PL.aufgaben.filter(a => a.datum === d && !a.erledigt).length;
    if (w === 1) m += `<div class="kw" data-pl="wo:${d}" title="Woche öffnen">${plKW(d)}</div>`;
    m += `<div class="d${d.slice(0, 7) !== mon ? ' aus' : ''}${F ? ' ft' : ''}${w === 0 || w === 6 ? ' we' : ''}${d === h ? ' hy' : ''}" data-pl="tag:${d}"><b>${plD(d).getDate()}</b>${F ? `<span class="fn" title="${esc(F)}">${esc(F)}</span>` : ''}${T.slice(0, 4).map(t => `<button class="pmb" style="--c:${plFarbe(t)}" data-pl="t:${esc(t.id)}" title="${esc([plWann(t), plTitel(t), t.kunde, plNamen(t)].filter(Boolean).join('\n'))}">${t.wann === 'u' ? esc(t.zeit) + ' ' : ''}${esc((t.art === 'wartung' ? '🔧 ' : '') + (t.titel || '')) + ((t.wer || []).length > 1 ? ' · ' + t.wer.length + ' Pers.' : '')}</button>`).join('')}${T.length > 4 ? `<span class="muted">+ ${T.length - 4} weitere</span> ` : ''}${n ? `<span class="muted" title="Aufgaben">☑ ${n}</span>` : ''}</div>`; }
  return plKopf(PL_MON[+mon.slice(5) - 1] + ' ' + mon.slice(0, 4), '', 'Dieser Monat') + `<div class="pm">${m}</div><div style="margin-top:14px">${plOffenKarte()}</div>`;
}
function planAufgabenHtml() {
  const g7 = Date.now() - 7 * 864e5, alle = PL.aufgaben.filter(a => !planWer || a.wer === planWer), L = alle.filter(a => !a.erledigt || planAlle || +new Date(a.erledigt) > g7).sort((a, b) => !!a.erledigt - !!b.erledigt || (a.datum || '9').localeCompare(b.datum || '9')), P = planPersonen(PL.aufgaben.filter(a => a.wer).map(a => ({wer: [a.wer]})));
  const by = new Map(); L.filter(a => (a.gruppe || 'bau') === 'bau').forEach(a => { const x = plAkt(a), k = a.root || a.pnr || ''; if (!by.has(k)) by.set(k, {t: [x.pnr, x.titel].filter(Boolean).join(' ') || 'Ohne Projekt', k: x.kunde, L: []}); by.get(k).L.push(a); });
  const PF = PL.pruef.filter(p => (!planWer || p.wer === planWer) && (!pfFertig(p) || planAlle || +new Date(p.geaendert) > g7)), nPF = PF.filter(p => !pfFertig(p)).length;
  PF.forEach(p => { const x = plAkt(p), k = p.wid ? 'w:' + p.wid : p.root || p.pnr || ''; if (!by.has(k)) by.set(k, {t: p.wid ? '🔧 ' + (x.titel || 'Wartung') : [x.pnr, x.titel].filter(Boolean).join(' ') || 'Ohne Projekt', k: x.kunde, L: []}); (by.get(k).P = by.get(k).P || []).push(p); });
  const bau = [...by.values()].map(b => `<div class="karte"><h3>🏗 ${esc(b.t)}${b.k ? ` <span class="muted" style="font-weight:400">· ${esc(b.k)}</span>` : ''}</h3>${b.L.map(a => plAufg(a, {ort: false})).join('')}${(b.P || []).map(p => pfZeile(p, {ort: false})).join('')}</div>`).join('');
  const rest = PL_GRP.slice(1).map(([k, ic, n]) => { const X = L.filter(a => a.gruppe === k); return X.length ? `<div class="karte"><h3>${ic} ${esc(n)}</h3>${X.map(a => plAufg(a)).join('')}</div>` : ''; }).join('');
  return plKopf('Aufgaben', '· ' + alle.filter(a => !a.erledigt).length + ' offen' + (nPF ? ` · ${nPF} Prüfliste${nPF > 1 ? 'n' : ''}` : '')) + `<div class="toolbar"><button class="chip${planWer ? '' : ' on'}" data-pl="wer:">Alle</button>${P.map(p => `<button class="chip${planWer === p.id ? ' on' : ''}" data-pl="wer:${esc(p.id)}">${esc(p.name)}</button>`).join('')}<span style="flex:1"></span><button data-pl="pfneu:">＋ Prüfliste</button><button class="primary" data-pl="aneu:bau:">＋ Aufgabe</button></div>` +
    (L.length || PF.length ? `<div class="pl2">${bau ? `<div class="plsp">${bau}</div>` : ''}${rest ? `<div class="plsp">${rest}</div>` : ''}</div>` : '<div class="empty"><b>Keine offenen Aufgaben</b>Hier sammelst du, was auf der Baustelle, unterwegs oder bei Besichtigungen zu tun ist.</div>');
}
// Karte „Heute geplant“ auf der Übersicht
function planHeuteKarte() {
  const h = heuteISO(), T = planAm(h), A = plAufgAm(h).filter(a => !a.erledigt); const PF = pfAm(h).filter(p => !pfFertig(p)); if (!T.length && !A.length && !PF.length) return '';
  return `<div class="karte"><h3>Heute geplant</h3>${T.map(t => `<div class="hz" data-pl="t:${esc(t.id)}"><span class="hdot" style="background:${plFarbe(t)}"></span><div class="hzt"><b>${esc(plWann(t) + ' · ' + plTitel(t))}</b><div class="muted">${esc([t.kunde, t.ort, plNamen(t), t.notiz].filter(Boolean).join(' · '))}</div></div>${t.art === 'frei' ? '' : `<button data-pl="auf:${esc(t.id)}">Öffnen</button>`}</div>`).join('')}${A.map(a => plAufg(a, {tag: false})).join('')}${PF.map(p => pfZeile(p)).join('')}</div>`;
}
async function planRender(el) {
  if (!planTag) planTag = heuteISO();
  if (!PL.da) await planLaden(); if (!stamm.loaded) await loadStamm();
  if (tab !== 'heute' || planSeg === 'u') return;
  el.innerHTML = (PL.err ? `<div class="karte" style="border-color:var(--bad)">⚠ ${esc(PL.err)}<div class="muted">Es wird nichts überschrieben. Eine Sicherung kannst du unter Einstellungen → Sicherung zurückholen.</div></div>` : '') + ({t: planTagHtml, w: planWocheHtml, m: planMonatHtml, a: planAufgabenHtml})[planSeg]();
}

// ---------- Dialoge
function planProjOpt(sel, zus) {
  const L = planProjekte(), o = p => { const v = 'p:' + (p.root || p.pnr); return `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc([p.pnr, p.titel].filter(Boolean).join(' ') + (p.kunde ? ' · ' + p.kunde : ''))}</option>`; };
  const lf = L.filter(p => p.laeuft), an = L.filter(p => !p.laeuft);
  return (zus || '') + (lf.length ? `<optgroup label="Laufende Projekte">${lf.map(o).join('')}</optgroup>` : '') + (an.length ? `<optgroup label="${lf.length ? 'Offene Angebote' : 'Projekte'}">${an.map(o).join('')}</optgroup>` : '');
}
const planProjZu = v => planProjekte().find(p => 'p:' + (p.root || p.pnr) === v);
const plFeld = (bg, k) => bg.querySelector(`[data-k="${k}"]`);
function plSegWahl(bg) { bg.addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (!b) return; b.parentElement.querySelectorAll('[data-w]').forEach(x => x.classList.toggle('on', x === b)); b.parentElement.dispatchEvent(new Event('change')); }); }
function plDialog(html) {
  const bg = modal(html); bg.classList.add('pld'); plSegWahl(bg);
  const zu = () => { bg.remove(); document.removeEventListener('keydown', key); }, key = e => { if (e.key === 'Escape') zu(); };
  document.addEventListener('keydown', key); return {bg, zu};
}
function terminDialog(vor) {
  const neu = !vor.id, t = {art: 'projekt', wann: 'g', wer: [], von: heuteISO(), ...vor}; t.bis = t.bis || t.von;
  let was = t.was || (t.art === 'wartung' ? 'w:' + t.wid : t.art === 'frei' ? 'frei' : t.root || t.pnr ? 'p:' + (t.root || t.pnr) : '');
  if (!neu && t.art === 'projekt') { const p = planProjekte().find(x => plGleich(x, t)); if (p) was = 'p:' + (p.root || p.pnr); }
  const W = planWart().slice().sort((a, b) => a.next.localeCompare(b.next)), kennt = was === 'frei' || !!planProjZu(was) || W.some(w => 'w:' + w.id === was);
  const alt = !neu && !kennt ? `<option value="alt" selected>${esc(plTitel(t) + (t.kunde ? ' · ' + t.kunde : ''))}</option>` : '', P = planPersonen([t]);
  if (neu && !was) was = planProjekte().some(p => p.laeuft) ? 'p:' + (x => x.root || x.pnr)(planProjekte().find(p => p.laeuft)) : planProjekte().length ? '' : 'frei';
  const fremde = [...new Set(PL.termine.map(x => x.fremd).filter(Boolean))];
  const {bg, zu} = plDialog(`<div class="hd">${neu ? 'Einplanen' : 'Termin bearbeiten'}</div><div class="bd"><label>Was</label><select data-k="was">${alt}${planProjOpt(was)}${W.length ? `<optgroup label="Wartungen">${W.map(w => `<option value="w:${esc(w.id)}" ${was === 'w:' + w.id ? 'selected' : ''}>🔧 ${esc(w.titel + (w.kunde ? ' · ' + w.kunde : '') + ' · fällig ' + sDat(w.next))}</option>`).join('')}</optgroup>` : ''}<option value="frei" ${was === 'frei' ? 'selected' : ''}>Freier Text …</option></select>
   <div data-k="freiBox"><div class="row"><div><label>Bezeichnung</label><input data-k="titel" value="${esc(t.art === 'frei' ? t.titel || '' : '')}" placeholder="z. B. Besichtigung, Urlaub"></div><div><label>Ort</label><input data-k="ort" value="${esc(t.art === 'frei' ? t.ort || '' : '')}"></div></div></div>
   <div class="row"><div><label>Von</label><input type="date" data-k="von" value="${esc(t.von)}"></div><div><label>Bis</label><input type="date" data-k="bis" value="${esc(t.bis)}"></div></div>
   <label class="check" data-k="saBox"><input type="checkbox" data-k="sa" ${t.sa ? 'checked' : ''}> auch samstags</label><div class="hint" data-k="saInfo">Sonn- und Feiertage werden ausgelassen.</div>
   <label>Wann</label><div class="seg" data-k="wann">${[['g', 'Ganztags'], ['v', 'Vormittags'], ['n', 'Nachmittags'], ['u', 'Uhrzeit']].map(([k, l]) => `<button type="button" data-w="${k}" class="${t.wann === k ? 'on' : ''}">${l}</button>`).join('')}</div>
   <div class="row" data-k="zeitBox"><div><label>Uhrzeit</label><input type="time" data-k="zeit" value="${esc(t.zeit || '08:00')}"></div><div><label>bis (freiwillig)</label><input type="time" data-k="zeitBis" value="${esc(t.zeitBis || '')}"></div></div>
   <label>Wer</label><div class="chips">${P.map(p => `<button type="button" class="chip${t.wer.includes(p.id) ? ' on' : ''}" data-p="${esc(p.id)}">${esc(p.name)}</button>`).join('')}<button type="button" class="chip${t.fremd || t.mitFremd ? ' on' : ''}" data-p="*">Fremdfirma …</button></div>
   <div data-k="fremdBox"><label>Fremdfirma</label><input data-k="fremd" list="plFremd" value="${esc(t.fremd || '')}" placeholder="z. B. Fliesenleger"><datalist id="plFremd">${fremde.map(f => `<option value="${esc(f)}">`).join('')}</datalist></div>
   <label>Notiz</label><input data-k="notiz" value="${esc(t.notiz || '')}" placeholder="z. B. Schlüssel beim Nachbarn"></div>
   <div class="ft">${neu ? '' : '<button class="danger weg" data-k="weg">Löschen</button>'}${neu || t.art === 'frei' ? '' : '<button data-k="auf">Öffnen</button>'}<button data-k="ab">Abbrechen</button><button class="primary" data-k="ok">Speichern</button></div>`);
  const f = k => plFeld(bg, k), chip = id => bg.querySelector(`[data-p="${CSS.escape(id)}"]`).classList.contains('on'), wann = () => f('wann').querySelector('.on').dataset.w;
  const zeig = () => { const von = f('von').value, bis = f('bis').value, mehr = bis > von; let sa = false; if (mehr) for (let d = von, i = 0; d <= bis && i < 7; d = plPlus(d, 1), i++) if (plWt(d) === 6) sa = true;
    f('freiBox').classList.toggle('hidden', f('was').value !== 'frei'); f('zeitBox').classList.toggle('hidden', wann() !== 'u'); f('fremdBox').classList.toggle('hidden', !chip('*')); f('saBox').classList.toggle('hidden', !sa); f('saInfo').classList.toggle('hidden', !mehr); };
  f('von').addEventListener('change', () => { if (f('von').value && f('bis').value < f('von').value) f('bis').value = f('von').value; });
  bg.addEventListener('change', zeig); f('wann').addEventListener('change', zeig); zeig();
  bg.addEventListener('click', async e => {
    const c = e.target.closest('[data-p]'); if (c) { c.classList.toggle('on'); zeig(); if (c.dataset.p === '*' && chip('*')) f('fremd').focus(); return; }
    const k = (e.target.closest('.ft [data-k]') || {dataset: {}}).dataset.k; if (!k) return;
    if (k === 'ab') return zu(); if (k === 'auf') { zu(); return planOeffnen(t); }
    if (k === 'weg') { if (!(await confirmBox('Termin löschen', `„${esc(plTitel(plAkt(t)))}“ aus dem Plan löschen?${t.bis > t.von ? ' Das gilt für alle Tage dieses Termins.' : ''}`, 'Löschen', true))) return; zu(); if (await planAendern(d => { d.termine = d.termine.filter(x => x.id !== t.id); })) toast('Termin gelöscht', 'ok'); return; }
    const w = f('was').value, n = {id: t.id || 'T' + uid(), von: f('von').value, bis: f('bis').value, wann: wann(), wer: [...bg.querySelectorAll('.chip.on[data-p]')].map(x => x.dataset.p).filter(x => x !== '*'), fremd: chip('*') ? f('fremd').value.trim() : '', notiz: f('notiz').value.trim(), geaendert: nowI()};
    if (w === 'alt') Object.assign(n, {art: t.art, root: t.root, pnr: t.pnr, wid: t.wid, kundeId: t.kundeId, titel: t.titel, kunde: t.kunde, ort: t.ort});
    else if (w === 'frei') Object.assign(n, {art: 'frei', titel: f('titel').value.trim(), ort: f('ort').value.trim()});
    else if (w.startsWith('w:')) { const x = W.find(y => 'w:' + y.id === w); Object.assign(n, {art: 'wartung', wid: x.id, kundeId: x.kundeId, titel: x.titel, kunde: x.kunde, ort: x.ort}); }
    else { const x = planProjZu(w); if (!x) return toast('Bitte auswählen, was geplant wird', 'err'); Object.assign(n, {art: 'projekt', root: x.root, pnr: x.pnr, titel: x.titel, kunde: x.kunde, ort: x.ort}); }
    if (n.art === 'frei' && !n.titel) { toast('Bezeichnung fehlt', 'err'); return f('titel').focus(); }
    if (!n.von || !n.bis) return toast('Datum fehlt', 'err'); if (n.bis < n.von) return toast('„Bis“ liegt vor „Von“', 'err');
    if (n.wann === 'u') { n.zeit = f('zeit').value; n.zeitBis = f('zeitBis').value; if (!n.zeit) return toast('Uhrzeit fehlt', 'err'); if (n.zeitBis && n.zeitBis <= n.zeit) return toast('Die Endzeit liegt vor dem Beginn', 'err'); }
    if (chip('*') && !n.fremd) { toast('Name der Fremdfirma fehlt', 'err'); return f('fremd').focus(); }
    if (!n.wer.length && !n.fremd) return toast('Bitte auswählen, wer hingeht', 'err');
    if (f('sa').checked && !f('saBox').classList.contains('hidden')) n.sa = true;
    let da = false; for (let d = n.von; d <= n.bis; d = plPlus(d, 1)) if (plAm(n, d)) { da = true; break; } if (!da) return toast('In diesem Zeitraum liegt kein Arbeitstag', 'err');
    zu(); if (await planAendern(d => { const i = d.termine.findIndex(x => x.id === n.id); if (i < 0) d.termine.push(n); else d.termine[i] = n; })) toast('Termin gespeichert', 'ok');
  });
}
// ---------- Vorschlag aus den Angebotsstunden: je Abschnitt Dauer und erste freie Tage
const evTag = d => { const w = plWt(d); return w !== 0 && w !== 6 && !plFeiertag(d); };
const evDauer = (h, n, std) => Math.max(.5, Math.ceil(h / (n * std) * 2 - 1e-9) / 2);
const evAb = d => { while (!evTag(d)) d = plPlus(d, 1); return d; };
function evEnde(von, tage) { let d = evAb(von), n = Math.ceil(tage); while (--n > 0) d = evAb(plPlus(d, 1)); return d; }
const evBelegt = (von, bis, wer) => { for (let d = von; d <= bis; d = plPlus(d, 1)) if (evTag(d)) { const t = planAm(d).find(t => (t.wer || []).some(w => wer.includes(w))); if (t) return {d, t}; } return null; };
function evFrei(ab, tage, wer) { let d = evAb(ab); for (let i = 0; i < 120; i++) { const b = evBelegt(d, evEnde(d, tage), wer); if (!b) return d; d = evAb(plPlus(b.d, 1)); } return evAb(ab); }
function planVorschlag(p) {
  const std = p.std || 8, P = planPersonen(), z = v => (+v || 0).toLocaleString('de-DE', {maximumFractionDigits: 1}), R = p.ab.map(a => ({an: true, n: a.n, h: a.h, wer: [P[0].id], von: '', fix: false}));
  const {bg, zu} = plDialog(`<div class="hd">Einplanen: ${esc([p.pnr, p.titel].filter(Boolean).join(' '))}</div><div class="bd"><div class="hint" style="margin:6px 0 10px">Laut Angebot sind noch <b>${z(p.ab.reduce((a, x) => a + x.h, 0))} Stunden</b> offen. Vorschlag bei ${z(std)} Stunden am Tag. Wochenenden, Feiertage und belegte Tage sind ausgelassen. Datum, Stunden und Personen kannst du ändern.</div><div data-k="zeilen"></div><button data-k="neu" style="margin-top:10px">＋ Abschnitt</button></div><div class="ft"><button class="weg" data-k="einzel">Einzelner Termin …</button><button data-k="ab">Später</button><button class="primary" data-k="ok">In den Wochenplan</button></div>`);
  bg.querySelector('.modal').style.maxWidth = '820px';
  const rechne = () => { let ab = plPlus(heuteISO(), 1); R.forEach(r => { r.t = r.wer.length && r.h > 0 ? evDauer(r.h, r.wer.length, std) : 0; if (!r.t || !r.an) return; if (!r.fix) r.von = evFrei(ab, r.t, r.wer); r.von = evAb(r.von); r.bis = evEnde(r.von, r.t); r.bel = evBelegt(r.von, r.bis, r.wer); if (plPlus(r.bis, 1) > ab) ab = plPlus(r.bis, 1); }); };
  const zeig = () => { rechne(); plFeld(bg, 'zeilen').innerHTML = R.map((r, i) => `<div class="evz${r.an ? '' : ' aus'}" data-i="${i}"><input type="checkbox" data-e="an" aria-label="${esc(r.n || 'Abschnitt')} einplanen" ${r.an ? 'checked' : ''}><input data-e="n" value="${esc(r.n)}" placeholder="Abschnitt" aria-label="Abschnitt"><span class="evh"><input data-e="h" value="${z(r.h)}" aria-label="Stunden"> h</span><div class="chips">${P.map(x => `<button type="button" class="chip${r.wer.includes(x.id) ? ' on' : ''}" data-w="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div><div class="evd"><input type="date" data-e="von" value="${esc(r.von)}" aria-label="Beginn"><span>${!r.wer.length ? 'Person wählen' : r.t && r.an ? `${z(r.t)} ${r.t === 1 ? 'Tag' : 'Tage'}, bis ${esc(plKurz(r.bis))}${r.bel ? `<br><span class="ue">⚠ ${esc(plKurz(r.bel.d))} schon belegt: ${esc(plTitel(r.bel.t))}</span>` : ''}` : ''}</span></div></div>`).join(''); };
  zeig();
  bg.addEventListener('change', e => { const k = e.target.dataset.e, r = k && R[+e.target.closest('.evz').dataset.i]; if (!r) return; if (k === 'an') r.an = e.target.checked; else if (k === 'n') r.n = e.target.value.trim(); else if (k === 'h') r.h = Math.max(0, parseFloat(e.target.value.replace(/\.(?=\d{3}\b)/g, '').replace(',', '.')) || 0); else if (e.target.value) { r.von = e.target.value; r.fix = true; } else r.fix = false; zeig(); });
  bg.addEventListener('click', async e => {
    const w = e.target.closest('[data-w]'); if (w) { const r = R[+w.closest('.evz').dataset.i], id = w.dataset.w; r.wer = r.wer.includes(id) ? r.wer.filter(x => x !== id) : [...r.wer, id]; return zeig(); }
    const k = (e.target.closest('[data-k]') || {dataset: {}}).dataset.k;
    if (k === 'neu') { R.push({an: true, n: '', h: std, wer: [P[0].id], von: '', fix: false}); return zeig(); }
    if (k === 'ab') return zu(); if (k === 'einzel') { zu(); return planNeuerTermin(planVorTag(), '', 'p:' + (p.root || p.pnr)); }
    if (k !== 'ok') return; const L = R.filter(r => r.an && r.h > 0); if (!L.length) return toast('Bitte mindestens einen Abschnitt ankreuzen', 'err'); if (L.some(r => !r.wer.length)) return toast('Bitte auswählen, wer hingeht', 'err');
    zu(); const T = L.map(r => ({id: 'T' + uid(), art: 'projekt', root: p.root, pnr: p.pnr, titel: p.titel, kunde: p.kunde, ort: p.ort, von: r.von, bis: r.bis, wann: r.t === .5 ? 'v' : 'g', wer: r.wer, fremd: '', notiz: r.n, geaendert: nowI()}));
    if (await planAendern(d => { d.termine.push(...T); })) toast(T.length === 1 ? 'Termin gespeichert' : T.length + ' Termine gespeichert', 'ok');
  });
}
// nach der Zusage aus dem Angebots-Modul; nichts fragen, wenn schon etwas geplant ist
async function planEinplanen(p) { await planLaden(); const h = heuteISO(); if (PL.err || !p.ab || !p.ab.length || document.querySelector('.modal-bg') || PL.termine.some(t => t.art === 'projekt' && plGleich(t, p) && (t.bis || t.von) >= h)) return false; planVorschlag(p); return true; }
function aufgabeDialog(vor) {
  const neu = !vor.id, a = {gruppe: 'bau', ...vor}, p0 = (a.root || a.pnr) && planProjekte().find(p => plGleich(p, a)), sel = p0 ? 'p:' + (p0.root || p0.pnr) : '', alt = !p0 && (a.root || a.pnr) ? `<option value="alt" selected>${esc([a.pnr, a.titel].filter(Boolean).join(' '))}</option>` : '';
  const {bg, zu} = plDialog(`<div class="hd">${neu ? 'Neue Aufgabe' : 'Aufgabe bearbeiten'}</div><div class="bd"><label>Was ist zu tun?</label><input data-k="text" value="${esc(a.text || '')}" placeholder="z. B. Material abholen, Leitungsweg fotografieren">
   <label>Wo</label><div class="seg" data-k="gruppe">${PL_GRP.map(([k, ic, l]) => `<button type="button" data-w="${k}" class="${a.gruppe === k ? 'on' : ''}">${ic} ${esc({bau: 'Baustelle', weg: 'Unterwegs', bes: 'Besichtigen'}[k])}</button>`).join('')}</div>
   <label>Projekt (freiwillig)</label><select data-k="proj">${planProjOpt(sel, '<option value="">– ohne Projekt –</option>' + alt)}</select>
   <div class="row"><div><label>Wer (freiwillig)</label><select data-k="wer"><option value="">– offen –</option>${planPersonen(a.wer ? [{wer: [a.wer]}] : []).map(p => `<option value="${esc(p.id)}" ${a.wer === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div><div><label>Datum (freiwillig)</label><input type="date" data-k="datum" value="${esc(a.datum || '')}"></div></div>
   <label>Notiz</label><textarea data-k="notiz" rows="2">${esc(a.notiz || '')}</textarea>${pfBilder(a.fotos)}</div><div class="ft">${neu ? '' : '<button class="danger weg" data-k="weg">Löschen</button>'}<button data-k="ab">Abbrechen</button><button class="primary" data-k="ok">Speichern</button></div>`);
  const f = k => plFeld(bg, k); f('text').focus(); pfBilderLaden(bg);
  const ok = async () => { const text = f('text').value.trim(); if (!text) { toast('Bitte die Aufgabe eintragen', 'err'); return f('text').focus(); }
    const v = f('proj').value, x = planProjZu(v), n = {...(v === 'alt' ? {root: a.root, pnr: a.pnr, titel: a.titel, kunde: a.kunde} : x ? {root: x.root, pnr: x.pnr, titel: x.titel, kunde: x.kunde} : {}), id: a.id || 'A' + uid(), text, gruppe: f('gruppe').querySelector('.on').dataset.w, wer: f('wer').value, datum: f('datum').value, notiz: f('notiz').value.trim(), erledigt: a.erledigt || '', geaendert: nowI()};
    zu(); if (await planAendern(d => { const i = d.aufgaben.findIndex(y => y.id === n.id); if (i < 0) d.aufgaben.push(n); else d.aufgaben[i] = {...n, erledigt: d.aufgaben[i].erledigt || '', ...(d.aufgaben[i].fotos ? {fotos: d.aufgaben[i].fotos} : {}), ...(d.aufgaben[i].stZeit ? {stZeit: d.aufgaben[i].stZeit} : {})}; })) toast('Aufgabe gespeichert', 'ok'); };
  f('text').addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
  bg.addEventListener('click', async e => { const k = (e.target.closest('.ft [data-k]') || {dataset: {}}).dataset.k; if (k === 'ab') zu(); else if (k === 'ok') ok();
    else if (k === 'weg' && await confirmBox('Aufgabe löschen', `„${esc(a.text)}“ löschen?`, 'Löschen', true)) { zu(); if (await planAendern(d => { d.aufgaben = d.aufgaben.filter(x => x.id !== a.id); })) toast('Aufgabe gelöscht', 'ok'); } });
}
function planOeffnen(t0) { const t = plAkt(t0);
  if (t.art === 'wartung') { seiteWahl = 'kunden'; return modulZeigen('angebote', t.kundeId ? {ziel: 'kunde', id: t.kundeId, tab: 'wart'} : {ziel: 'wartungen'}); }
  seiteWahl = 'projekte'; return modulZeigen('angebote', {ziel: 'projekt', projekt: t.pnr, root: t.root}); }

// ---------- PDF und Kalenderdatei (Desktop)
const plDatei = () => planSeg === 'a' ? 'Aufgaben ' + heuteISO() : planSeg === 't' ? 'Plan ' + planTag : planSeg === 'w' ? `Plan Woche ${plKW(planTag)} ${plPlus(plMo(planTag), 3).slice(0, 4)}` : 'Plan ' + planTag.slice(0, 7);
function planDruckHtml() {
  const quer = planSeg === 'w' || planSeg === 'm', d = document.createElement('div'); d.innerHTML = ({t: planTagHtml, w: planWocheHtml, m: planMonatHtml, a: planAufgabenHtml})[planSeg]();
  d.querySelectorAll('.plus,.toolbar,.plk .seg,.plk button,.link,.pla>button:not(.q)').forEach(x => x.remove()); if (quer) d.querySelectorAll('.karte').forEach(x => { if (/^Noch einzuplanen/.test(x.textContent)) x.remove(); });
  // leere Kästen und Zeilen ohne Eintrag nicht drucken
  if (planSeg === 't') d.querySelectorAll('.karte').forEach(x => { if (!x.querySelector('.plt,.pla')) x.remove(); });
  if (planSeg === 'w') { const g = d.querySelector('.pw'), K = [...g.children], n = K.findIndex(x => x.classList.contains('p')), Z = []; for (let i = n; i < K.length; i += n) Z.push(K.slice(i, i + n)); if (g.querySelector('.plt')) { const L = Z.filter(z => z.some(x => x.querySelector('.plt')) || (z.forEach(x => x.remove()), false)); L[L.length - 1].forEach(x => x.classList.add('pl-un')); } }
  const css = [...document.styleSheets].map(b => { try { return [...b.cssRules].map(r => r.cssText).join('\n'); } catch { return ''; } }).join('\n'), basis = new URL('.', location.href).href, st = stamm.firma || {};
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><base href="${esc(basis)}"><style>${css}</style><style>:root{color-scheme:light;--bg:#fff;--panel:#fff;--panel2:#f8fafc;--line:#cbd5e1;--text:#16202c;--muted:#526071;--accent2:#2563eb;--ok:#059669;--bad:#dc2626;--shadow:none}@page{size:A4 ${quer ? 'landscape' : 'portrait'};margin:0}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}html,body{height:auto;background:#fff}body{display:block;padding:10mm;font-size:12px}.pw .z{min-height:70px}.pm .d{min-height:26mm}.karte,.plt,.pla,.pm>div{break-inside:avoid}.pl2{grid-template-columns:1fr 1fr}.fus{margin-top:6mm;color:#526071;font-size:10px}</style></head><body>${d.innerHTML}<div class="fus">${esc([st.marke || st.firma, 'Stand ' + new Date().toLocaleDateString('de-DE')].filter(Boolean).join(' · '))}</div></body></html>`;
}
async function planPdf() {
  if (DEMO) return toast('Nur in der Windows-App'); const quer = planSeg === 'w' || planSeg === 'm', n = plDatei() + '.pdf';
  toast('PDF wird erstellt …'); try { const p = await desk(n); if (!await HTT_PDF({html: planDruckHtml(), path: p, breite: quer ? 11.69 : 8.27, hoehe: quer ? 8.27 : 11.69})) return; toast('Auf dem Desktop gespeichert: ' + n, 'ok'); if (!HTT_VORSCHAU.an()) call('open_path', {path: p}).catch(() => {}); } catch (e) { toast(String(e), 'err'); }
}
function planIcs() { // ein Eintrag je zusammenhängendem Block; gleiche UID → erneutes Einlesen aktualisiert statt verdoppelt
  const x = t => String(t || '').replace(/\\/g, '\\\\').replace(/[,;]/g, m => '\\' + m).replace(/\r?\n/g, '\\n'), dd = s => s.replace(/-/g, ''), st = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z', E = [];
  const fold = l => { const o = []; let r = '', n = 0; for (const c of l) { const b = new TextEncoder().encode(c).length; if (n + b > 73) { o.push(r); r = ' '; n = 1; } r += c; n += b; } o.push(r); return o.join('\r\n'); };
  const B = planBereich(), T = PL.termine.filter(t => B.some(d => plAm(t, d)));
  T.map(plAkt).forEach(t => { const V = []; for (let d = t.von; d <= t.bis; d = plPlus(d, 1)) if (plAm(t, d)) { const l = V[V.length - 1]; if (l && t.wann !== 'u' && plPlus(l[1], 1) === d) l[1] = d; else V.push([d, d]); }
    V.forEach(([a, b]) => E.push(['BEGIN:VEVENT', `UID:htt-plan-${t.id}-${dd(a)}@htt-buero`, 'DTSTAMP:' + st, ...(t.wann === 'u' ? ['DTSTART:' + dd(a) + 'T' + t.zeit.replace(':', '') + '00', ...(t.zeitBis ? ['DTEND:' + dd(a) + 'T' + t.zeitBis.replace(':', '') + '00'] : ['DURATION:PT1H'])] : ['DTSTART;VALUE=DATE:' + dd(a), 'DTEND;VALUE=DATE:' + dd(plPlus(b, 1))]),
      'SUMMARY:' + x(plTitel(t) + (t.kunde ? ' – ' + t.kunde : '') + (t.wann === 'v' || t.wann === 'n' ? ` (${PL_WANN[t.wann]})` : '')), t.ort ? 'LOCATION:' + x(t.ort) : '', 'DESCRIPTION:' + x([plNamen(t), t.notiz].filter(Boolean).join('\n')), 'END:VEVENT'].filter(Boolean).map(fold).join('\r\n'))); });
  return {n: E.length, txt: ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HTT Buero//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', ...E, 'END:VCALENDAR'].join('\r\n') + '\r\n'};
}
async function planKalender() { const k = planIcs(); if (!k.n) return toast('In diesem Zeitraum ist nichts geplant'); if (DEMO) return toast('Nur in der Windows-App');
  const n = plDatei() + '.ics'; try { await call('write_text', {path: await desk(n), data: k.txt}); toast('Auf dem Desktop gespeichert: ' + n, 'ok'); } catch (e) { toast(String(e), 'err'); } }
function planMenue(anker) {
  closeMenu(); const m = document.createElement('div'); m.className = 'popmenu'; m.id = 'popmenu';
  m.innerHTML = (planSeg === 'a' ? `<button data-m="alle">${planAlle ? 'Alte erledigte ausblenden' : 'Alle erledigten anzeigen'}</button>` : '<button data-m="termin">＋ Einplanen</button><button data-m="aufg">＋ Aufgabe</button><hr>') + (planSeg === 'a' ? '<button data-m="vorl">Vorlagen für Prüflisten …</button><hr>' : '') + '<button data-m="handy">📱 Plan aufs Handy …</button>' + '<button data-m="pdf">Als PDF auf den Desktop</button>' + (planSeg === 'a' ? '' : '<button data-m="ics">Kalenderdatei auf den Desktop</button>');
  document.body.appendChild(m); const r = anker.getBoundingClientRect(); m.style.top = r.bottom + 4 + 'px'; m.style.left = Math.max(8, r.right - m.offsetWidth) + 'px';
  m.onclick = e => { const k = e.target.dataset.m; if (!k) return; closeMenu(); if (k === 'pdf') planPdf(); else if (k === 'ics') planKalender(); else if (k === 'handy') planAufsHandy(); else if (k === 'vorl') pfVorlagen(); else if (k === 'alle') { planAlle = !planAlle; planNeu(); } else if (k === 'termin') planNeuerTermin(planVorTag()); else aufgabeDialog({datum: planVorTag()}); };
}
// Vorschlag für neue Einträge: heute, wenn sichtbar, sonst der erste Tag des Zeitraums
function planVorTag() { const B = planBereich(), h = heuteISO(); return !B.length || B.includes(h) ? h : B[0]; }
function planNeuerTermin(von, wer, was) { const P = planPersonen(); terminDialog({von, bis: von, wer: wer === '*' ? [] : [wer || P[0].id], mitFremd: wer === '*', ...(was ? {was} : {})}); }

document.addEventListener('click', e => {
  const b = e.target.closest('[data-pl]'); if (!b || !b.closest('#tab-heute')) return;
  const [k, ...r] = b.dataset.pl.split(':'), v = r.join(':');
  if (k === 'seg') { if (planSeg !== v && planSeg === 'u') planTag = heuteISO(); planSeg = v; $('main').scrollTop = 0; return renderHeute(); }
  if (k === 'nav') { const n = +v; if (!n) planTag = heuteISO(); else if (planSeg === 't') planTag = plPlus(planTag, n); else if (planSeg === 'w') planTag = plPlus(planTag, 7 * n); else { const d = plD(planTag.slice(0, 8) + '01'); d.setMonth(d.getMonth() + n); planTag = plIso(d); } return renderHeute(); }
  if (k === 'tag') { planTag = v; planSeg = 't'; return renderHeute(); }
  if (k === 'wo') { planTag = v; planSeg = 'w'; return renderHeute(); }
  if (k === 'menu') return planMenue(b);
  if (k === 'wer') { planWer = v; return renderHeute(); }
  if (k === 't') { const t = PL.termine.find(x => x.id === v); if (t) terminDialog(t); return; }
  if (k === 'auf') { const t = PL.termine.find(x => x.id === v); if (t) planOeffnen(t); return; }
  if (k === 'a') { const a = PL.aufgaben.find(x => x.id === v); if (a) aufgabeDialog(a); return; }
  if (k === 'ok') { planAendern(d => { const a = d.aufgaben.find(x => x.id === v); if (a) { a.stZeit = nowI(); a.erledigt = a.erledigt ? '' : a.stZeit; } }); return; }
  if (k === 'pf') return pfOeffnen(v);
  if (k === 'pfneu') return pfNeu({datum: v, wer: planWer});
  if (k === 'cell') return planNeuerTermin(r[0], r.slice(1).join(':'));
  if (k === 'neu') { const p = planProjZu(v); if (p && p.laeuft && p.ab && p.ab.length) return planVorschlag(p); } if (k === 'neu') return planNeuerTermin(planVorTag(), '', v);
  if (k === 'aneu') return aufgabeDialog({gruppe: r[0], datum: r[1] || '', wer: planWer});
});
