'use strict';
/* ================= Prüflisten, Plan aufs Handy, Handys verwalten =================
   planung.json → pruef:   {id, name, art, root, pnr, wid, kundeId, titel, kunde, wer, datum, notiz, punkte:[{id,t,e,s:''|'ok'|'nok'|'na',w,n,z,fotos:[]}], fertig, geaendert}
                  vorlagen: [{id, name, punkte:['Text | Einheit', …]}] (fehlt → PF_STD)
   Fotos:    HTT-Daten\planung\fotos\<id>.jpg      Handys: HTT-Daten\handys.json {eintraege:[{id,name,person,angelegt,letzte,entfernt}]} */
const PF_STD = [
  {id: 'V1', name: 'Elektroprüfung', punkte: ['Sichtprüfung der Anlage', 'Schutzleiter und Potentialausgleich durchgängig | Ω', 'Isolationswiderstand | MΩ', 'FI-Schutzschalter: Auslösezeit | ms', 'FI-Schutzschalter: Prüftaste', 'Erdungswiderstand | Ω', 'Polarität und Drehfeld', 'Funktionsprüfung', 'Beschriftung Verteiler']},
  {id: 'V2', name: 'PV-Anlage', punkte: ['Modulbefestigung und Dachdurchführungen', 'Leitungsführung und Steckverbinder', 'Polarität der Strings', 'Leerlaufspannung je String | V', 'Kurzschlussstrom je String | A', 'Isolationswiderstand DC | MΩ', 'Erdung und Potentialausgleich', 'Überspannungsschutz', 'Wechselrichter in Betrieb', 'Beschriftung und Warnhinweise']},
  {id: 'V3', name: 'Druckprobe Sanitär', punkte: ['Leitungen gespült und entlüftet', 'Prüfmedium | Text', 'Prüfdruck Beginn | bar', 'Prüfdauer | min', 'Prüfdruck Ende | bar', 'Verbindungen dicht (Sichtkontrolle)']},
  {id: 'V4', name: 'Druckprobe Heizung', punkte: ['Anlage gespült und entlüftet', 'Prüfmedium | Text', 'Prüfdruck Beginn | bar', 'Prüfdauer | min', 'Prüfdruck Ende | bar', 'Verbindungen dicht (Sichtkontrolle)', 'Vordruck Ausdehnungsgefäß | bar', 'Sicherheitsventil geprüft']},
  {id: 'V5', name: 'Dichtheit Gas', punkte: ['Leitungsverlauf und Befestigung', 'Absperrhahn zugänglich', 'Prüfmedium | Text', 'Prüfdruck Beginn | mbar', 'Prüfdauer | min', 'Prüfdruck Ende | mbar', 'Verbindungen dicht', 'Belüftung Aufstellraum', 'Abgasführung', 'Offene Enden verschlossen']},
  {id: 'V6', name: 'Wartung Heizung', punkte: ['Sichtkontrolle auf Undichtheiten', 'Anlagendruck | bar', 'Filter und Schmutzfänger gereinigt', 'Vordruck Ausdehnungsgefäß | bar', 'Sicherheitsventil geprüft', 'Regelung und Fühler geprüft', 'Probelauf']},
  {id: 'V7', name: 'Übergabe an den Kunden', punkte: ['Anlage vorgeführt und erklärt', 'Bedienungsanleitungen übergeben', 'Unterlagen übergeben', 'Hinweis auf Wartung gegeben', 'Baustelle gereinigt', 'Offene Punkte besprochen']}];
const pfVorl = () => PL.vorlagen || PF_STD;
const pfPunkt = (z, id) => { const [t, e] = String(z).split('|').map(x => x.trim()); return {id, t, e: e || '', s: '', w: '', n: '', fotos: []}; };
const pfZahl = p => ({n: p.punkte.filter(x => x.s).length, von: p.punkte.length, nok: p.punkte.filter(x => x.s === 'nok').length});
const pfFertig = p => p.punkte.length > 0 && p.punkte.every(x => x.s);
const pfWo = p => { const x = plAkt(p); return [x.art === 'wartung' ? '🔧 ' + x.titel : [x.pnr, x.titel].filter(Boolean).join(' '), x.kunde].filter(Boolean).join(' · '); };
function pfZeile(p, {ort = true} = {}) {
  const z = pfZahl(p), h = heuteISO(), f = pfFertig(p), per = p.wer ? (planPersonen([{wer: [p.wer]}]).find(x => x.id === p.wer) || {}).name : '';
  const d = [ort ? esc(pfWo(p)) : '', f ? 'fertig' : `${z.n} von ${z.von} erledigt`, z.nok ? `<span class="ue">${z.nok} nicht in Ordnung</span>` : '', p.datum && !f ? (p.datum < h ? `<span class="ue">überfällig seit ${esc(plKurz(p.datum))}</span>` : esc(plKurz(p.datum))) : '', esc(per)].filter(Boolean).join(' · ');
  return `<div class="pla"><span class="pfi">☑</span><div class="g" data-pl="pf:${esc(p.id)}"><b>${esc(p.name)}</b><div class="muted">${d}</div><div class="pfb"><i style="width:${z.von ? Math.round(z.n / z.von * 100) : 0}%"></i></div></div><button data-pl="pf:${esc(p.id)}">Öffnen</button></div>`;
}
function pfAm(iso) { const h = heuteISO(); return PL.pruef.filter(p => p.datum === iso || (iso === h && p.datum && p.datum < iso && !pfFertig(p))); }

// ---------- Fotos
const pfFotoPfad = n => kj(cfg.settings.kernPfad, 'planung', 'fotos', n);
const FOTO_C = {};
async function pfFoto(n) { if (!FOTO_C[n]) FOTO_C[n] = 'data:image/jpeg;base64,' + await call('read_b64', {path: pfFotoPfad(n)}); return FOTO_C[n]; }
const pfBilder = L => (L || []).length ? `<div class="pff">${L.map(n => `<img data-foto="${esc(n)}" alt="Foto" title="Foto öffnen">`).join('')}</div>` : '';
function pfBilderLaden(el) { el.querySelectorAll('img[data-foto]:not([src])').forEach(async i => { try { i.src = await pfFoto(i.dataset.foto); } catch { i.replaceWith(Object.assign(document.createElement('span'), {className: 'muted', textContent: 'Foto fehlt'})); } }); }
document.addEventListener('click', e => { const i = e.target.closest('.pld img[data-foto]'); if (i) call('open_path', {path: pfFotoPfad(i.dataset.foto)}).catch(x => toast(String(x), 'err')); });

// ---------- Neue Prüfliste
function pfZielOpt(sel) { const W = planWart(); return planProjOpt(sel, '<option value="">– ohne Projekt –</option>') + (W.length ? `<optgroup label="Wartungen">${W.map(w => `<option value="w:${esc(w.id)}" ${sel === 'w:' + w.id ? 'selected' : ''}>🔧 ${esc(w.titel + (w.kunde ? ' · ' + w.kunde : ''))}</option>`).join('')}</optgroup>` : ''); }
function pfNeu({sel = '', datum = '', wer = '', fertig, projekt} = {}) {
  const fremd = projekt && !planProjZu(sel);   // Projekt aus der Projektseite, das nicht (mehr) in der Planungsliste steht
  const {bg, zu} = plDialog(`<div class="hd">Neue Prüfliste</div><div class="bd"><label>Vorlage</label><select data-k="v">${pfVorl().map(v => `<option value="${esc(v.id)}">${esc(v.name)} (${v.punkte.length} Punkte)</option>`).join('')}</select>
   <label>Projekt oder Wartung</label>${fremd ? `<input value="${esc([projekt.pnr, projekt.titel].filter(Boolean).join(' '))}" readonly>` : `<select data-k="z">${pfZielOpt(sel)}</select>`}
   <div class="row"><div><label>Wer (freiwillig)</label><select data-k="wer"><option value="">– offen –</option>${planPersonen().map(p => `<option value="${esc(p.id)}" ${wer === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div><div><label>Datum (freiwillig)</label><input type="date" data-k="datum" value="${esc(datum)}"></div></div>
   <div class="hint" style="margin-top:10px">Die Vorlagen sind eine Arbeitshilfe und ersetzen keine vorgeschriebenen Protokolle.</div></div><div class="ft"><button class="weg" data-k="vorl">Vorlagen bearbeiten …</button><button data-k="ab">Abbrechen</button><button class="primary" data-k="ok">Anlegen</button></div>`);
  bg.addEventListener('click', async e => { const k = (e.target.closest('.ft [data-k]') || {dataset: {}}).dataset.k; if (!k) return; if (k === 'ab') return zu(); if (k === 'vorl') { zu(); return pfVorlagen(() => pfNeu({sel, datum, wer, fertig, projekt})); }
    const v = pfVorl().find(x => x.id === plFeld(bg, 'v').value); if (!v) return toast('Bitte eine Vorlage wählen', 'err'); const z = fremd ? '' : plFeld(bg, 'z').value, x = planProjZu(z), w = planWart().find(y => 'w:' + y.id === z);
    const p = {id: 'P' + uid(), name: v.name, art: w ? 'wartung' : 'projekt', ...(fremd ? projekt : w ? {wid: w.id, kundeId: w.kundeId, titel: w.titel, kunde: w.kunde} : x ? {root: x.root, pnr: x.pnr, titel: x.titel, kunde: x.kunde} : {}), wer: plFeld(bg, 'wer').value, datum: plFeld(bg, 'datum').value, notiz: '', punkte: v.punkte.map((t, i) => pfPunkt(t, 'p' + (i + 1))), geaendert: nowI()};
    zu(); if (await planAendern(d => { d.pruef.push(p); })) { if (fertig) fertig(); pfOeffnen(p.id, fertig); } });
}

// ---------- Prüfliste ausfüllen
const PF_ST = [['ok', '✓', 'in Ordnung'], ['nok', '✗', 'nicht in Ordnung'], ['na', '–', 'entfällt']];
function pfOeffnen(id, fertig) {
  const o = PL.pruef.find(x => x.id === id); if (!o) return toast('Prüfliste nicht gefunden', 'err');
  const p = JSON.parse(JSON.stringify(o)), dirty = new Set(), neu = [];
  const pkt = x => `<div class="pfp" data-pid="${esc(x.id)}"><div class="pft">${esc(x.t)}${pfBilder(x.fotos)}</div><div class="pfw">${x.e ? `<input data-f="w" value="${esc(x.w)}" placeholder="${x.e === 'Text' ? 'Angabe' : 'Messwert'}">${x.e === 'Text' ? '' : `<span class="muted">${esc(x.e)}</span>`}` : ''}</div><div class="pfs">${PF_ST.map(([k, l, t]) => `<button type="button" data-s="${k}" class="${x.s === k ? 'on-' + k : ''}" title="${t}">${l}</button>`).join('')}</div><input class="pfn" data-f="n" value="${esc(x.n)}" placeholder="Bemerkung"></div>`;
  const {bg, zu} = plDialog(`<div class="hd">☑ ${esc(p.name)}<div class="muted" style="font-size:13px;font-weight:400">${esc(pfWo(p) || 'ohne Projekt')}</div></div><div class="bd"><div class="row"><div><label>Wer</label><select data-k="wer"><option value="">– offen –</option>${planPersonen(p.wer ? [{wer: [p.wer]}] : []).map(x => `<option value="${esc(x.id)}" ${p.wer === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div><div><label>Datum</label><input type="date" data-k="datum" value="${esc(p.datum || '')}"></div></div>
   <div data-k="liste" style="margin-top:12px">${p.punkte.map(pkt).join('')}</div><div class="row" style="margin-top:8px"><div><input data-k="neu" placeholder="eigener Punkt, z. B. Isolationswiderstand | MΩ"></div><button type="button" data-k="plus" style="flex:none">+ Punkt</button></div>
   <label>Notiz</label><textarea data-k="notiz" rows="2">${esc(p.notiz || '')}</textarea></div><div class="ft"><button class="danger weg" data-k="weg">Löschen</button><button data-k="pdf">Speichern und PDF</button><button data-k="ab">Abbrechen</button><button class="primary" data-k="ok">Speichern</button></div>`);
  bg.querySelector('.modal').style.maxWidth = '820px'; pfBilderLaden(bg);
  const von = el => p.punkte.find(x => x.id === el.closest('.pfp').dataset.pid);
  bg.addEventListener('input', e => { const f = e.target.dataset.f; if (!f) return; const x = von(e.target); x[f] = e.target.value.trim(); dirty.add(x.id); });
  const plus = () => { const v = plFeld(bg, 'neu').value.trim(); if (!v) return; const x = pfPunkt(v, 'x' + uid()); if (!x.t) return; p.punkte.push(x); neu.push(x.id); plFeld(bg, 'liste').insertAdjacentHTML('beforeend', pkt(x)); plFeld(bg, 'neu').value = ''; };
  plFeld(bg, 'neu').addEventListener('keydown', e => { if (e.key === 'Enter') plus(); });
  const speichern = () => planAendern(d => { const z = d.pruef.find(x => x.id === id); if (!z) throw new Error('Die Prüfliste gibt es nicht mehr'); const jetzt = nowI();
    p.punkte.forEach(x => { if (neu.includes(x.id)) z.punkte.push({...x, z: jetzt}); else if (dirty.has(x.id)) { const y = z.punkte.find(q => q.id === x.id); if (y) Object.assign(y, {s: x.s, w: x.w, n: x.n, z: jetzt}); } });
    z.wer = plFeld(bg, 'wer').value; z.datum = plFeld(bg, 'datum').value; z.notiz = plFeld(bg, 'notiz').value.trim(); z.geaendert = jetzt; z.fertig = pfFertig(z) ? z.fertig || jetzt : ''; });
  bg.addEventListener('click', async e => {
    const s = e.target.closest('[data-s]'); if (s) { const x = von(s); x.s = x.s === s.dataset.s ? '' : s.dataset.s; dirty.add(x.id); s.parentElement.querySelectorAll('[data-s]').forEach(b => { b.className = x.s === b.dataset.s ? 'on-' + x.s : ''; }); return; }
    const k = (e.target.closest('button[data-k]') || {dataset: {}}).dataset.k; if (!k) return; if (k === 'plus') return plus(); if (k === 'ab') return zu();
    if (k === 'weg') { if (!(await confirmBox('Prüfliste löschen', `„${esc(p.name)}“ mit allen Eintragungen löschen?`, 'Löschen', true))) return; zu(); if (await planAendern(d => { d.pruef = d.pruef.filter(x => x.id !== id); })) { toast('Prüfliste gelöscht', 'ok'); if (fertig) fertig(); } return; }
    if (await speichern()) { zu(); toast('Prüfliste gespeichert', 'ok'); if (fertig) fertig(); if (k === 'pdf') pfPdf(id); }
  });
}
// Liste aller Prüflisten eines Projekts (von der Projektseite aus)
function pfProjekt(root, pnr, fertig) {
  const L = PL.pruef.filter(p => plGleich(p, {root, pnr})), pr = planProjekte().find(p => plGleich(p, {root, pnr})), st = (stamm.projekte || []).find(p => p.id === pnr) || {}, projekt = pr ? {root, pnr, titel: pr.titel, kunde: pr.kunde} : {root, pnr, titel: st.titel || '', kunde: st.kundeName || ''}, neu = () => pfNeu({sel: pr ? 'p:' + (pr.root || pr.pnr) : '', fertig, projekt});
  if (!L.length) return neu();
  const {bg, zu} = plDialog(`<div class="hd">☑ Prüflisten<div class="muted" style="font-size:13px;font-weight:400">${esc([pnr, projekt.titel].filter(Boolean).join(' '))}</div></div><div class="bd">${L.map(p => pfZeile(p, {ort: false})).join('')}</div><div class="ft"><button class="weg" data-k="neu">＋ Prüfliste</button><button data-k="ab">Schließen</button></div>`);
  bg.addEventListener('click', e => { const b = e.target.closest('[data-pl]'); if (b) { zu(); return pfOeffnen(b.dataset.pl.slice(3), fertig); } const k = (e.target.closest('.ft [data-k]') || {dataset: {}}).dataset.k; if (k) zu(); if (k === 'neu') neu(); });
}
async function pfPdf(id) {
  const p = PL.pruef.find(x => x.id === id); if (!p) return; if (DEMO) return toast('Nur in der Windows-App'); toast('PDF wird erstellt …');
  if (!stamm.loaded) await loadStamm(); const F = [], f = stamm.firma || {}, per = p.wer ? (planPersonen([{wer: [p.wer]}]).find(x => x.id === p.wer) || {}).name : '', x = plAkt(p);
  for (const q of p.punkte) for (const n of q.fotos || []) { try { F.push([q.t, await pfFoto(n)]); } catch {} }
  const de = Object.fromEntries(PF_ST.map(([k, , t]) => [k, t])), logo = /^data:image\//.test(f.logo || '') ? `<img src="${esc(f.logo)}" style="max-height:16mm;max-width:60mm">` : `<b>${esc(f.marke || f.firma || '')}</b>`;
  const html = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><style>@page{size:A4;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font:11pt/1.4 "Segoe UI",Arial,sans-serif;color:#16202c;margin:0;padding:14mm}.k{display:flex;justify-content:space-between;align-items:flex-start;gap:10mm;border-bottom:1px solid #94a3b8;padding-bottom:4mm}.k div{text-align:right;font-size:9pt;color:#475569}h1{font-size:17pt;margin:7mm 0 2mm}table{width:100%;border-collapse:collapse;margin-top:5mm}th,td{text-align:left;padding:2mm;border-bottom:1px solid #cbd5e1;vertical-align:top}th{font-size:9pt;color:#475569}tr{break-inside:avoid}.nok{color:#b42318;font-weight:700}.fo{display:grid;grid-template-columns:1fr 1fr;gap:5mm;margin-top:4mm}.fo figure{margin:0;break-inside:avoid}.fo img{width:100%;max-height:80mm;object-fit:contain}.fo figcaption{font-size:9pt;color:#475569}.un{display:flex;gap:10mm;margin-top:16mm;break-inside:avoid}.un div{flex:1;border-top:1px solid #16202c;padding-top:1mm;font-size:9pt}</style></head><body><div class="k">${logo}<div>${esc([f.firma, f.strasse, [f.plz, f.ort].filter(Boolean).join(' ')].filter(Boolean).join(' · '))}</div></div>
   <h1>${esc(p.name)}</h1><div>${[x.art === 'wartung' ? 'Wartung: ' + x.titel : x.titel ? 'Projekt: ' + [x.pnr, x.titel].filter(Boolean).join(' ') : '', x.kunde ? 'Kunde: ' + x.kunde : '', x.ort ? 'Ort: ' + x.ort : '', p.datum ? 'Datum: ' + datumDE(p.datum) : '', per ? 'Ausgeführt von: ' + per : ''].filter(Boolean).map(esc).join('<br>')}</div>
   <table><tr><th>Punkt</th><th style="width:30mm">Ergebnis</th><th style="width:28mm">Messwert</th><th style="width:45mm">Bemerkung</th></tr>${p.punkte.map(q => `<tr><td>${esc(q.t)}</td><td class="${q.s === 'nok' ? 'nok' : ''}">${esc(de[q.s] || 'offen')}</td><td>${q.w ? esc(q.w + (q.e && q.e !== 'Text' ? ' ' + q.e : '')) : ''}</td><td>${esc(q.n)}</td></tr>`).join('')}</table>
   ${p.notiz ? `<p><b>Notiz:</b> ${esc(p.notiz)}</p>` : ''}${F.length ? `<h2 style="font-size:13pt;margin:8mm 0 0">Fotos</h2><div class="fo">${F.map(([t, s]) => `<figure><img src="${esc(s)}"><figcaption>${esc(t)}</figcaption></figure>`).join('')}</div>` : ''}<div class="un"><div>Datum</div><div>Unterschrift</div></div></body></html>`;
  const n = ['Prüfliste', p.name, x.pnr || x.kunde || '', p.datum || heuteISO()].filter(Boolean).join(' ').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 110) + '.pdf';
  try { const z = await desk(n); if (!await HTT_PDF({html, path: z, breite: 8.27, hoehe: 11.69})) return; toast('Auf dem Desktop gespeichert: ' + n, 'ok'); if (!HTT_VORSCHAU.an()) call('open_path', {path: z}).catch(() => {}); } catch (e) { toast(String(e), 'err'); }
}
// ---------- Vorlagen
function pfVorlagen(danach) {
  let V = JSON.parse(JSON.stringify(pfVorl())), i = 0;
  const {bg, zu} = plDialog(`<div class="hd">Vorlagen für Prüflisten</div><div class="bd"><div data-k="box"></div></div><div class="ft"><button class="weg" data-k="std">Mitgelieferte wiederherstellen</button><button data-k="ab">Abbrechen</button><button class="primary" data-k="ok">Speichern</button></div>`);
  const box = plFeld(bg, 'box'), merk = () => { if (V[i] && plFeld(bg, 'name')) { V[i].name = plFeld(bg, 'name').value.trim(); V[i].punkte = plFeld(bg, 'pt').value.split('\n').map(x => x.trim()).filter(Boolean); } };
  const zeig = () => { box.innerHTML = `<label>Vorlage</label><div style="display:flex;gap:8px"><select data-k="wahl" style="flex:1">${V.map((v, k) => `<option value="${k}" ${k === i ? 'selected' : ''}>${esc(v.name || '(ohne Namen)')}</option>`).join('')}</select><button type="button" data-k="neu">＋ Neue</button>${V.length ? '<button type="button" class="danger" data-k="del">Entfernen</button>' : ''}</div>${V[i] ? `<label>Name</label><input data-k="name" value="${esc(V[i].name)}"><label>Punkte – je Zeile einer, für einen Messwert mit Einheit: „Isolationswiderstand | MΩ“, für eine Angabe: „Prüfmedium | Text“</label><textarea data-k="pt" rows="12">${esc(V[i].punkte.join('\n'))}</textarea><div class="hint">Schon angelegte Prüflisten ändern sich nicht.</div>` : ''}`; plFeld(bg, 'wahl').onchange = e => { merk(); i = +e.target.value; zeig(); }; };
  zeig();
  bg.addEventListener('click', async e => { const k = (e.target.closest('button[data-k]') || {dataset: {}}).dataset.k; if (!k) return;
    if (k === 'ab') { zu(); if (danach) danach(); return; } merk();
    if (k === 'neu') { V.push({id: 'V' + uid(), name: 'Neue Vorlage', punkte: []}); i = V.length - 1; zeig(); plFeld(bg, 'name').select(); }
    else if (k === 'del') { V.splice(i, 1); i = Math.max(0, i - 1); zeig(); }
    else if (k === 'std') { PF_STD.forEach(s => { const j = V.findIndex(v => v.id === s.id), c = JSON.parse(JSON.stringify(s)); if (j < 0) V.push(c); else V[j] = c; }); i = 0; zeig(); toast('Mitgelieferte Vorlagen eingesetzt – mit „Speichern“ übernehmen'); }
    else if (k === 'ok') { const x = V.find(v => !v.name || !v.punkte.length); if (x) { i = V.indexOf(x); zeig(); return toast('Name oder Punkte fehlen', 'err'); } zu(); if (await planAendern(d => { d.vorlagen = V; })) toast('Vorlagen gespeichert', 'ok'); if (danach) danach(); } });
}

// ================= Plan und Einrichtung aufs Handy (QR-Code / Link; alles steht hinter dem #, geht also an keinen Server) =================
async function hyPacken(o) { const t = JSON.stringify(o), b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  if (!window.CompressionStream) return 'j' + b64(new TextEncoder().encode(t)); return 'z' + b64(new Uint8Array(await new Response(new Blob([t]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())); }
const hyUrl = () => (heute.plan && heute.plan.url) || 'https://stefantappeiner.github.io/app-zentrale/handy.html';
function planPaket(tage) {
  const h = heuteISO(), B = Array.from({length: tage}, (_, i) => plPlus(h, i)), e = B[B.length - 1], T = PL.termine.filter(t => B.some(d => plAm(t, d))), A = PL.aufgaben.filter(a => !a.erledigt && (!a.datum || a.datum <= e)), P = PL.pruef.filter(p => !pfFertig(p) && (!p.datum || p.datum <= e));
  const N = planPersonen([...T, ...A.filter(a => a.wer).map(a => ({wer: [a.wer]})), ...P.filter(p => p.wer).map(p => ({wer: [p.wer]}))]), ix = id => id ? N.findIndex(p => p.id === id) : -1;
  return {v: 1, t: nowI(), f: (stamm.firma || {}).marke || (stamm.firma || {}).firma || '', n: N.map(p => p.name),
    T: T.map(plAkt).sort(plSort).map(t => [B.filter(d => plAm(t, d)), plWann(t), plTitel(t), t.kunde || '', t.ort || '', t.fremd && !(t.wer || []).length ? [-1] : (t.wer || []).map(ix), [t.fremd, t.notiz].filter(Boolean).join(' · ')]),
    A: A.map(a => { const x = plAkt(a); return [a.id, a.text, a.gruppe || 'bau', a.root || '', [x.pnr, x.titel].filter(Boolean).join(' '), ix(a.wer), a.datum || '', a.notiz || '']; }),
    P: P.map(p => [p.id, p.name, p.root || '', pfWo(p), ix(p.wer), p.datum || '', p.punkte.map(y => { const r = [y.id, y.t, y.e, y.s, y.w, y.n]; while (r.length > 2 && !r[r.length - 1]) r.pop(); return r; })])};
}
let QR_L = null;
function qrLaden() { return QR_L || (QR_L = window.qrcode ? Promise.resolve() : new Promise((ok, f) => { const s = document.createElement('script'); s.src = 'module/angebote/qrcode.min.js'; s.onload = ok; s.onerror = () => { QR_L = null; f(new Error('QR-Code nicht verfügbar')); }; document.head.appendChild(s); })); }
async function qrBild(url) { await qrLaden(); const q = qrcode(0, 'L'); q.addData(url); q.make(); return q.createSvgTag({cellSize: 2, margin: 8, scalable: true}); }
const HY_QR = 1800;   // darüber wird der QR-Code für Handykameras zu fein
async function hyDialog(titel, bild, link, text, extra = '') {
  let svg = ''; if (bild) { try { svg = await qrBild(bild); } catch {} }
  const {bg, zu} = plDialog(`<div class="hd">${titel}</div><div class="bd"><div class="hyq"><div class="hyb">${svg || '<span class="muted">Zu viele Einträge für einen QR-Code – bitte den Link verwenden.</span>'}</div><div>${text}</div></div><label>Oder den Link aufs Handy schicken (z. B. WhatsApp an dich selbst). iPhone mit App am Startbildschirm: Link kopieren und dort einfügen.</label><div style="display:flex;gap:8px"><input readonly data-k="url" value="${esc(link)}" style="font-size:12px"><button data-k="kopie" style="flex:none">Kopieren</button></div></div><div class="ft">${extra}<button class="primary" data-k="ab">Fertig</button></div>`);
  bg.querySelector('.modal').style.maxWidth = '860px';
  bg.addEventListener('click', async e => { const k = (e.target.closest('[data-k]') || {dataset: {}}).dataset.k; if (k === 'url') plFeld(bg, 'url').select(); if (k === 'kopie') { try { await navigator.clipboard.writeText(link); toast('Link kopiert', 'ok'); } catch { plFeld(bg, 'url').select(); toast('Bitte mit Strg + C kopieren'); } } if (k === 'ab') zu(); if (k === 'plan') { zu(); planAufsHandy(); } if (k === 'handys') { zu(); seiteKlick('einst'); einGehe('handy'); } });
}
async function planAufsHandy() {
  try { await planLaden(); if (PL.err) return toast(PL.err, 'err'); if (!stamm.loaded) await loadStamm(); await handysLaden();
    let bild = '', tage = 14, link = ''; for (const t of [14, 7, 3, 1]) { const u = hyUrl() + '#p=' + await hyPacken(planPaket(t)); if (!link) link = u; if (u.length <= HY_QR) { bild = u; tage = t; break; } }
    const k = planPaket(14), hat = HY.eintraege.some(h => !h.entfernt);
    await hyDialog('📱 Plan aufs Handy', bild, link, `<ol><li>QR-Code mit der Handykamera scannen.</li><li>Am Handy öffnet sich der Reiter <b>Plan</b> – funktioniert danach auch ohne Internet.</li><li>Abhaken, messen, fotografieren und mit <b>📤 Senden</b> zurück ins Büro.</li></ol><p class="muted">Enthält ${k.T.length} Termin${k.T.length === 1 ? '' : 'e'}, ${k.A.length} offene Aufgabe${k.A.length === 1 ? '' : 'n'} und ${k.P.length} Prüfliste${k.P.length === 1 ? '' : 'n'} der nächsten 14 Tage.${bild && tage < 14 ? ` <b>Der QR-Code reicht wegen der Menge nur für ${tage === 1 ? 'heute' : tage + ' Tage'}, der Link für alle 14.</b>` : ''} Bei Änderungen am PC den Plan neu holen; was am Handy schon eingetragen ist, bleibt dort erhalten.</p>`, hat ? '' : '<button class="weg" data-k="handys">Handy einrichten …</button>');
  } catch (e) { toast('Plan konnte nicht erstellt werden: ' + (e.message || e), 'err'); }
}

// ---------- Rückweg: Teil „plan“ einer Handy-Datei übernehmen. Mehrfaches Einlesen schadet nicht (feste Kennungen, neuerer Eintrag gewinnt).
async function planVomHandy(j, von) {
  const J = {aufg: j.aufg || [], neu: j.neu || [], pruef: j.pruef || []}, sauber = i => String(i).replace(/[^\w-]/g, '').slice(0, 60), T = x => String(x == null ? '' : x).slice(0, 2000); let n = 0;
  const fotos = async L => { const R = []; for (const f of L || []) { const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(f.d || ''); if (!m || !sauber(f.i)) continue; const name = sauber(f.i) + '.jpg'; await call('write_b64', {path: pfFotoPfad(name), data: m[1]}); R.push(name); } return R; };
  const FA = {}, FP = {};
  try { for (const a of [...J.aufg, ...J.neu]) FA[a.id] = await fotos(a.f); for (const p of J.pruef) for (const y of p.L || []) FP[p.id + '|' + y.id] = await fotos(y.f); }
  catch (e) { toast('Fotos vom Handy nicht gespeichert: ' + (e.message || e), 'err'); return {ok: false, n: 0}; }
  if (!stamm.loaded) await loadStamm();
  const dazu = (o, L) => { if (L && L.length) o.fotos = [...new Set([...(o.fotos || []), ...L])]; }, wer = x => (stamm.personen.find(p => !p.geloescht && p.name === x) || {}).id || '', pr = r => { const p = r && planProjekte().find(x => x.root === r); return p ? {root: p.root, pnr: p.pnr, titel: p.titel, kunde: p.kunde} : r ? {root: T(r)} : {}; };
  const ok = await planAendern(d => { n = 0;
    J.aufg.forEach(a => { const x = d.aufgaben.find(y => y.id === a.id); if (!x) return; dazu(x, FA[a.id]); if (a.st && (!x.stZeit || a.z >= x.stZeit)) { x.erledigt = a.e ? a.z || nowI() : ''; x.stZeit = a.z; } n++; });
    J.neu.forEach(a => { let x = d.aufgaben.find(y => y.id === a.id); if (!x) { const q = pr(a.root); d.aufgaben.push(x = {...q, ...(a.pt && !q.titel ? {titel: T(a.pt)} : {}), id: sauber(a.id), text: T(a.text), gruppe: PL_GRP.some(g => g[0] === a.g) ? a.g : 'bau', wer: wer(a.wer), datum: /^\d{4}-\d\d-\d\d$/.test(a.d || '') ? a.d : '', notiz: von ? 'vom Handy (' + T(von) + ')' : 'vom Handy', erledigt: a.e ? a.z || nowI() : '', geaendert: nowI()}); } dazu(x, FA[a.id]); n++; });
    J.pruef.forEach(p => { let x = d.pruef.find(y => y.id === p.id);
      if (!x) d.pruef.push(x = {id: sauber(p.id), name: T(p.name), art: 'projekt', ...pr(p.root), ...(p.root ? {} : {titel: T(p.pt)}), wer: wer(p.wer), datum: /^\d{4}-\d\d-\d\d$/.test(p.d || '') ? p.d : '', notiz: '', punkte: (p.alle || []).map(y => ({id: sauber(y.id), t: T(y.t), e: T(y.e), s: T(y.s), w: T(y.w), n: T(y.n), fotos: []}))});   // am PC inzwischen gelöscht: Messwerte nicht verlieren
      (p.L || []).forEach(y => { const q = x.punkte.find(k => k.id === y.id); if (!q) return; dazu(q, FP[p.id + '|' + y.id]); if (!q.z || (y.z || '') >= q.z) Object.assign(q, {s: ['ok', 'nok', 'na'].includes(y.s) ? y.s : '', w: T(y.w), n: T(y.n), z: y.z || nowI()}); });
      x.fertig = pfFertig(x) ? x.fertig || nowI() : ''; x.geaendert = nowI(); n++; }); });
  return {ok, n: ok ? n : 0};
}

// ================= Handys verwalten (Einstellungen → Handys) =================
let HY = {da: false, err: '', eintraege: []};
async function handysLaden() { if (!cfg.settings.kernPfad) { HY = {da: true, err: '', eintraege: []}; return; } try { const f = await readJ(kj(cfg.settings.kernPfad, 'handys.json')); HY = {da: true, err: '', eintraege: (f && f.eintraege) || []}; } catch (e) { HY = {...HY, da: true, err: 'handys.json ist nicht lesbar: ' + (e.message || e)}; } }
function handysAendern(fn) {
  const lauf = planReihe.then(() => kernSperre(async () => { await kSich('handys.json'); const p = kj(cfg.settings.kernPfad, 'handys.json'), f = (await readJ(p)) || {app: 'htt-daten', v: 1, typ: 'handys', eintraege: []}; fn(f.eintraege); f.geaendert = nowI(); await call('write_json_file', {path: p, data: JSON.stringify(f, null, 1)}); HY = {da: true, err: '', eintraege: f.eintraege}; }));
  planReihe = lauf.catch(() => {}); return lauf.then(() => true, e => { toast('Nicht gespeichert: ' + (e.message || e), 'err'); return false; });
}
const hyWegName = id => { const h = HY.eintraege.find(x => x.id === id); return h && h.entfernt ? h.name : ''; };
function hyGesehen(id, t) { const h = HY.eintraege.find(x => x.id === id); if (h && (!h.letzte || t > h.letzte)) handysAendern(L => { const x = L.find(y => y.id === id); if (x && (!x.letzte || t > x.letzte)) x.letzte = t; }); }
async function handysZeigen() {
  const el = $('#hyListe'); if (!el) return; if (!HY.da) await handysLaden(); if (!stamm.loaded) await loadStamm(); if (!document.contains(el)) return;
  if (!cfg.settings.kernPfad) { el.innerHTML = '<div class="muted">Zuerst unter „Datensicherung“ den Datenkern-Ordner einstellen.</div>'; return; }
  const pn = id => (stamm.personen.find(p => p.id === id) || {}).name || '', da = HY.eintraege.filter(h => !h.entfernt), weg = HY.eintraege.filter(h => h.entfernt);
  el.innerHTML = (HY.err ? `<div style="color:var(--bad)">⚠ ${esc(HY.err)}</div>` : '') + (da.map(h => `<div class="pla"><span class="pfi">📱</span><div class="g" style="cursor:default"><b>${esc(h.name)}</b><div class="muted">${esc([pn(h.person), 'hinzugefügt ' + sDat(plIso(new Date(h.angelegt))), h.letzte ? 'zuletzt empfangen ' + new Date(h.letzte).toLocaleString('de-DE', {day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'}) : 'noch nichts empfangen'].filter(Boolean).join(' · '))}</div></div><button data-hy="qr:${esc(h.id)}">QR-Code</button><button class="danger" data-hy="weg:${esc(h.id)}">Entfernen</button></div>`).join('') || '<div class="muted">Noch kein Handy hinzugefügt.</div>') +
    `<div style="margin-top:12px"><button class="primary" data-hy="neu">＋ Handy hinzufügen</button></div>` + (weg.length ? `<div class="wzcap">Entfernt</div>${weg.map(h => `<div class="pla"><span class="pfi" style="opacity:.4">📱</span><div class="g muted" style="cursor:default">${esc(h.name)}<div>entfernt ${sDat(plIso(new Date(h.entfernt)))}</div></div><button data-hy="zu:${esc(h.id)}">Wieder zulassen</button></div>`).join('')}` : '');
}
async function hyEinrichten(id) {
  const h = HY.eintraege.find(x => x.id === id), s = heute.plan && heute.plan.setup; if (!h) return;
  if (!s) return toast('Bitte zuerst einmal „Projekte“ öffnen und kurz warten – dann stehen Mitarbeiter und Projekte bereit.', 'err');
  try { const name = (stamm.personen.find(p => p.id === h.person) || {}).name, p = (s.personen.find(x => x.n === name) || {}).id || '', u = hyUrl() + '#e=' + await hyPacken({s, g: {id: h.id, n: h.name}, p});
    await hyDialog('📱 ' + esc(h.name) + ' einrichten', u.length <= HY_QR ? u : '', u, `<ol><li>QR-Code mit der Handykamera scannen und die Seite öffnen.</li><li>Im Browser „Zum Startbildschirm hinzufügen“ – dann liegt sie wie eine App am Handy.</li><li>Danach den Plan aufs Handy holen.</li></ol><p class="muted">Enthält Mitarbeiter, Lohnarten, Lieferanten und ${s.proj.length} Projekt${s.proj.length === 1 ? '' : 'e'}. Bei neuen Projekten den QR-Code einfach neu scannen, Einträge am Handy bleiben erhalten.</p>`, '<button class="weg" data-k="plan">Weiter: Plan aufs Handy</button>');
  } catch (e) { toast(String(e.message || e), 'err'); }
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-hy]'); if (!b) return; const [k, id] = b.dataset.hy.split(':'), h = HY.eintraege.find(x => x.id === id);
  if (k === 'qr') return hyEinrichten(id);
  if (k === 'zu') { if (await handysAendern(L => { delete L.find(x => x.id === id).entfernt; })) toast(h.name + ' ist wieder zugelassen', 'ok'); return handysZeigen(); }
  if (k === 'weg') { if (!(await confirmBox('Handy entfernen', `„${esc(h.name)}“ entfernen?<div class="hint">Dateien von diesem Handy werden nicht mehr übernommen. Was schon übernommen ist, bleibt. Die Daten auf dem Handy selbst löschst du dort mit „📤 Senden → Handy zurücksetzen“.</div>`, 'Entfernen', true))) return; if (await handysAendern(L => { L.find(x => x.id === id).entfernt = nowI(); })) toast(h.name + ' entfernt', 'ok'); heute.loaded = false; return handysZeigen(); }
  if (k === 'neu') { const {bg, zu} = plDialog(`<div class="hd">Handy hinzufügen</div><div class="bd"><label>Name</label><input data-k="name" placeholder="z. B. Handy Stefan"><label>Wer benutzt es?</label><select data-k="person">${planPersonen().map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select><div class="hint" style="margin-top:10px">Ein schon benutztes Handy kannst du hier genauso hinzufügen, seine Einträge bleiben erhalten.</div></div><div class="ft"><button data-k="ab">Abbrechen</button><button class="primary" data-k="ok">Weiter</button></div>`);
    plFeld(bg, 'name').focus(); const ok = async () => { const name = plFeld(bg, 'name').value.trim(); if (!name) return toast('Name fehlt', 'err'); if (HY.eintraege.some(x => !x.entfernt && x.name.toLowerCase() === name.toLowerCase())) return toast('Diesen Namen gibt es schon', 'err'); const n = {id: 'H' + uid(), name, person: plFeld(bg, 'person').value, angelegt: nowI()}; zu(); if (await handysAendern(L => { L.push(n); })) { await handysZeigen(); hyEinrichten(n.id); } };
    plFeld(bg, 'name').addEventListener('keydown', x => { if (x.key === 'Enter') ok(); }); bg.addEventListener('click', x => { const q = (x.target.closest('.ft [data-k]') || {dataset: {}}).dataset.k; if (q === 'ab') zu(); if (q === 'ok') ok(); }); }
});
