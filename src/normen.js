/* Normen: Beschreibung aller Normen je Gewerk (Seite „Normen“ in der Seitenleiste, über „Anleitung“).
   Die Texte kommen aus normen.json auf GitHub (Feld „info“). Der monatliche Normen-Check hält sie aktuell.
   Ohne Internet gilt die zuletzt geladene Liste; beim ersten Start die mitgelieferte Kopie normen.json. */
const NRM_URL = 'https://raw.githubusercontent.com/Stefantappeiner/app-zentrale/main/normen.json';
const NRM_GW = {a: ['⚡', 'Elektro und PV'], b: ['📡', 'Elektronik und TV'], c: ['🔥', 'Heizung und Klima'], d: ['🚿', 'Sanitär'], e: ['🔵', 'Gas'], f: ['🛗', 'Aufzüge'], g: ['🧯', 'Brandschutz']};
const NRM_TXT_URL = NRM_URL.replace('normen.json', 'normen-texte.json');
let nrmTexte = null, nrmLesen = false;
let nrmListe = null, nrmWahl = null, nrmQ = '', nrmGw = '';
const nrmNorm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss');
async function nrmLaden() {
  if (nrmListe) return nrmListe;
  for (const q of [NRM_URL + '?t=' + Date.now(), 'normen.json']) {
    try { const r = await fetch(q, {cache: 'no-store'}); if (r.ok) { const j = await r.json(); if (j && j.info) { try { localStorage.setItem('htt-normen', JSON.stringify(j)); } catch {} return nrmListe = j; } } } catch {}
    try { const a = JSON.parse(localStorage.getItem('htt-normen') || 'null'); if (a && a.info) return nrmListe = a; } catch {}
  }
  return nrmListe = {stand: '', info: {}};
}
// Ausführliche Texte (normen-texte.json): gleiche Reihenfolge wie bei der Liste – GitHub, zuletzt geladen, mitgeliefert
async function nrmTexteLaden() {
  if (nrmTexte) return nrmTexte;
  for (const q of [NRM_TXT_URL + '?t=' + Date.now(), 'normen-texte.json']) {
    try { const r = await fetch(q, {cache: 'no-store'}); if (r.ok) { const j = await r.json(); if (j && j.texte) { try { localStorage.setItem('htt-normen-texte', JSON.stringify(j)); } catch {} return nrmTexte = j.texte; } } } catch {}
    try { const a = JSON.parse(localStorage.getItem('htt-normen-texte') || 'null'); if (a && a.texte) return nrmTexte = a.texte; } catch {}
  }
  return nrmTexte = {};
}
const nrmTab = t => `<div class="nrm-tabw"><table class="nrm-tab"><thead><tr>${t.k.map(x => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${t.z.map(z => `<tr>${z.map(x => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
function nrmLeseseite() {
  const x = nrmListe.info[nrmWahl], t = nrmTexte[nrmWahl], s = $('#tab-normen');
  const li = (a, tag = 'ul') => `<${tag} class="nrm-l">${a.map(p => `<li>${esc(p)}</li>`).join('')}</${tag}>`;
  const teile = [...t.kap.map(k => [k.t, (k.p || []).map(p => `<p>${esc(p)}</p>`).join('') + (k.l ? li(k.l) : '') + (k.tab ? nrmTab(k.tab) : '') + (k.n ? `<p class="nrm-n">${esc(k.n)}</p>` : '')]),
    ['Beispiele aus der Praxis', t.bsp.map((b, i) => `<div class="nrm-bsp nrm-fall"><b>Beispiel ${i + 1}: ${esc(b.t)}</b><p>${esc(b.lage)}</p>${li(b.s, 'ol')}<p><b>Ergebnis:</b> ${esc(b.erg)}</p></div>`).join('')],
    ['Häufige Fehler', li(t.fehler)], ['Kontrolle vor der Übergabe', li(t.check)]];
  s.innerHTML = `<div class="nrm-lk"><button data-nrmzurueck="1">← Zurück zur Übersicht</button></div>
    <div class="nrm-lese"><div class="karte nrm-inh" role="navigation" aria-label="Inhalt"><b>Inhalt</b>${teile.map((k, i) => `<button data-nrmkap="${i}">${esc(k[0])}</button>`).join('')}</div>
    <article class="karte nrm-art"><div class="muted">${NRM_GW[x.gw][0]} ${x.gw}) ${esc(NRM_GW[x.gw][1])}</div><h1>${esc(nrmWahl)}</h1><p class="nrm-u">${esc(x.titel)}</p>${x.ausgabe ? `<span class="nrm-b a">${esc(x.ausgabe)}</span>` : ''}
    ${teile.map((k, i) => `<section id="nrmK${i}"><h2>${esc(k[0])}</h2>${k[1]}</section>`).join('')}
    <p class="nrm-n">Eigene Zusammenfassung mit gerechneten Beispielen. Verbindlich ist der Originaltext der Norm (CEI bzw. UNI).</p></article></div>`;
  window.scrollTo(0, 0); $('main').scrollTo(0, 0);
}
const nrmEintraege = () => Object.entries(nrmListe.info).map(([id, x]) => ({id, ...x}));
const nrmTreffer = () => { const w = nrmNorm(nrmQ).split(/\s+/).filter(Boolean);
  return nrmEintraege().filter(x => (!nrmGw || x.gw === nrmGw) && w.every(y => nrmNorm([x.id, x.titel, x.d, x.wann, x.ausgabe].join(' ')).includes(y))); };
function nrmListeZeichnen() {
  const L = nrmTreffer(); if (L.length && !L.some(x => x.id === nrmWahl)) nrmWahl = L[0].id;
  const gruppen = Object.keys(NRM_GW).map(g => [g, L.filter(x => x.gw === g)]).filter(([, v]) => v.length);
  $('#nrmL').innerHTML = gruppen.map(([g, v]) => `<div class="nrm-g">${NRM_GW[g][0]} ${g}) ${esc(NRM_GW[g][1])}</div>` + v.map(x =>
    `<button class="anl-t${x.id === nrmWahl ? ' on' : ''}" data-nrm="${esc(x.id)}"><span></span><span><b>${esc(x.id)}</b>${x.art === 'zusatz' ? ' <span class="nrm-z">Zusatz</span>' : ''}<span class="muted">${esc(x.titel)}</span></span></button>`).join('')).join('')
    || '<div class="muted" style="padding:10px">Nichts gefunden. Versuch ein anderes Wort.</div>';
  const x = L.find(y => y.id === nrmWahl), e = $('#nrmR'); if (!x) { e.innerHTML = '<p class="muted" style="margin:0">Keine Norm passt zu dieser Suche.</p>'; return; }
  e.innerHTML = `<div class="muted" style="margin-bottom:4px">${NRM_GW[x.gw][0]} ${x.gw}) ${esc(NRM_GW[x.gw][1])}</div><h2>${esc(x.id)}</h2>
    <p style="margin:0 0 14px;font-size:15px">${esc(x.titel)}</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px"><span class="nrm-b${x.art === 'zusatz' ? ' z' : ''}">${x.art === 'zusatz' ? 'Zusatznorm – bei Bedarf angeben' : 'Standardnorm – steht in jeder Erklärung des Gewerks'}</span>${x.ausgabe ? `<span class="nrm-b a">${esc(x.ausgabe)}</span>` : ''}</div>
    ${nrmTexte[x.id] ? '<div style="margin-bottom:16px"><button class="primary" data-nrmlesen="1">📖 Ausführlich lesen</button></div>' : ''}
    <div class="nrm-t">${esc(x.d)}</div>
    ${x.punkte?.length ? `<h3 class="nrm-h">Was die Norm regelt</h3><ul class="nrm-t nrm-l">${x.punkte.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
    ${x.beispiel ? `<h3 class="nrm-h">Beispiel aus der Praxis</h3><div class="nrm-bsp">${esc(x.beispiel)}</div>` : ''}
    ${x.wann ? `<div class="anl-h tipp"><b>Wann angeben:</b> ${esc(x.wann)}</div>` : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:18px"><button data-nrmdico="1">DiCo öffnen</button></div>`;
}
async function renderNormen() {
  const s = $('#tab-normen'); if (nrmLesen && nrmTexte && nrmTexte[nrmWahl]) return nrmLeseseite(); s.innerHTML = `<div class="seitenkopf"><h1>Normen</h1><span class="muted">Was die Normen in der DiCo bedeuten</span></div><div class="karte" style="padding:16px">Normenliste wird geladen …</div>`;
  await Promise.all([nrmLaden(), nrmTexteLaden()]);
  s.innerHTML = `<div class="seitenkopf"><h1>Normen</h1><span class="muted">Was die Normen in der DiCo bedeuten${nrmListe.stand ? ' · Stand der Liste ' + new Date(nrmListe.stand).toLocaleDateString('de-DE') : ''}</span></div>
    <div class="anl"><div class="karte" style="padding:8px"><input id="nrmQ" type="search" placeholder="Suchen, z. B. Blitzschutz" aria-label="Normen durchsuchen" value="${esc(nrmQ)}">
    <div class="seg nrm-seg"><button data-nrmgw="" class="${nrmGw ? '' : 'on'}">Alle</button>${Object.keys(NRM_GW).map(g => `<button data-nrmgw="${g}" class="${nrmGw === g ? 'on' : ''}" title="${esc(NRM_GW[g][1])}">${g}</button>`).join('')}</div>
    <div id="nrmL"></div></div><div class="karte" id="nrmR"></div></div>`;
  $('#nrmQ').oninput = e => { nrmQ = e.target.value; nrmListeZeichnen(); }; nrmListeZeichnen();
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-nrm]'); if (t) { nrmWahl = t.dataset.nrm; nrmListeZeichnen(); window.scrollTo(0, 0); return; }
  const g = e.target.closest('[data-nrmgw]'); if (g) { nrmGw = g.dataset.nrmgw; renderNormen(); return; }
  if (e.target.closest('[data-nrmlesen]')) { nrmLesen = true; nrmLeseseite(); return; }
  if (e.target.closest('[data-nrmzurueck]')) { nrmLesen = false; renderNormen(); return; }
  const k = e.target.closest('[data-nrmkap]'); if (k) { $('#nrmK' + k.dataset.nrmkap).scrollIntoView({behavior: 'smooth', block: 'start'}); return; }
  if (e.target.closest('[data-nrmdico]')) seiteKlick('dico');
});
