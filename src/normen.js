/* Normen: Beschreibung aller Normen je Gewerk (Seite „Normen“ in der Seitenleiste, über „Anleitung“).
   Die Texte kommen aus normen.json auf GitHub (Feld „info“). Der monatliche Normen-Check hält sie aktuell.
   Ohne Internet gilt die zuletzt geladene Liste; beim ersten Start die mitgelieferte Kopie normen.json. */
const NRM_URL = 'https://raw.githubusercontent.com/Stefantappeiner/app-zentrale/main/normen.json';
const NRM_GW = {a: ['⚡', 'Elektro und PV'], b: ['📡', 'Elektronik und TV'], c: ['🔥', 'Heizung und Klima'], d: ['🚿', 'Sanitär'], e: ['🔵', 'Gas'], f: ['🛗', 'Aufzüge'], g: ['🧯', 'Brandschutz']};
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
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px"><span class="nrm-b${x.art === 'zusatz' ? ' z' : ''}">${x.art === 'zusatz' ? 'Zusatznorm – bei Bedarf auswählen' : 'Standardnorm – steht in jeder Erklärung des Gewerks'}</span>${x.ausgabe ? `<span class="nrm-b a">${esc(x.ausgabe)}</span>` : ''}</div>
    <div class="nrm-t">${esc(x.d)}</div>
    ${x.punkte?.length ? `<h3 class="nrm-h">Was die Norm regelt</h3><ul class="nrm-t nrm-l">${x.punkte.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
    ${x.beispiel ? `<h3 class="nrm-h">Beispiel aus der Praxis</h3><div class="nrm-bsp">${esc(x.beispiel)}</div>` : ''}
    ${x.wann ? `<div class="anl-h tipp"><b>Wann angeben:</b> ${esc(x.wann)}</div>` : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:18px"><button class="primary" data-nrmdico="1">DiCo öffnen</button></div>`;
}
async function renderNormen() {
  const s = $('#tab-normen'); s.innerHTML = `<div class="seitenkopf"><h1>Normen</h1><span class="muted">Was die Normen in der DiCo bedeuten</span></div><div class="karte" style="padding:16px">Normenliste wird geladen …</div>`;
  await nrmLaden();
  s.innerHTML = `<div class="seitenkopf"><h1>Normen</h1><span class="muted">Was die Normen in der DiCo bedeuten${nrmListe.stand ? ' · Stand der Liste ' + new Date(nrmListe.stand).toLocaleDateString('de-DE') : ''}</span></div>
    <div class="anl"><div class="karte" style="padding:8px"><input id="nrmQ" type="search" placeholder="Suchen, z. B. Blitzschutz" aria-label="Normen durchsuchen" value="${esc(nrmQ)}">
    <div class="seg nrm-seg"><button data-nrmgw="" class="${nrmGw ? '' : 'on'}">Alle</button>${Object.keys(NRM_GW).map(g => `<button data-nrmgw="${g}" class="${nrmGw === g ? 'on' : ''}" title="${esc(NRM_GW[g][1])}">${g}</button>`).join('')}</div>
    <div id="nrmL"></div></div><div class="karte" id="nrmR"></div></div>`;
  $('#nrmQ').oninput = e => { nrmQ = e.target.value; nrmListeZeichnen(); }; nrmListeZeichnen();
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-nrm]'); if (t) { nrmWahl = t.dataset.nrm; nrmListeZeichnen(); window.scrollTo(0, 0); return; }
  const g = e.target.closest('[data-nrmgw]'); if (g) { nrmGw = g.dataset.nrmgw; renderNormen(); return; }
  if (e.target.closest('[data-nrmdico]')) seiteKlick('dico');
});
