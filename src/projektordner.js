// ------------------------------------------------------------------ Projektordner: <Hauptordner>\<Kunde>\<Projektnummer Titel>\Angebot | Planung | Fotos | Material | Dokumente
// Hauptordner: Einstellungen → Sicherung & Daten, sonst „HTT Projekte“ auf dem Desktop. Welcher Ordner zu welchem Projekt gehört, steht in HTT-Daten\projektordner.json;
// verschiebt oder benennt jemand einen Ordner von Hand um, wird er über die Projektnummer am Anfang des Namens wiedergefunden.
const PO_ART = ['Angebot', 'Planung', 'Fotos', 'Material', 'Dokumente'];
const PO = {map: null, kern: '', basis: '', kette: Promise.resolve(), info: null, t: null};
const poName = (s, n = 60) => String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, n).replace(/[. ]+$/, '');
const poSoll = i => poName(i.k || 'Ohne Kunde') + '\\' + poName([i.p, poName(i.t, 50)].filter(Boolean).join(' '), 80);
const poReihe = f => { const p = PO.kette.then(f); PO.kette = p.catch(() => {}); return p; };   // nie zwei Ordner gleichzeitig anlegen
async function poLaden() {
  const pf = cfg.settings.kernPfad; if (DEMO || !pf) return false;
  PO.basis = cfg.settings.projBasis || kj(await T.path.desktopDir(), 'HTT Projekte');
  if (PO.kern !== pf) { let m = null; try { m = await readJ(kj(pf, 'projektordner.json')); } catch {} PO.map = (m && m.o) || {}; PO.kern = pf; }
  return true;
}
const poMerken = () => call('write_json_file', {path: kj(PO.kern, 'projektordner.json'), data: JSON.stringify({app: 'htt-daten', v: 1, o: PO.map}, null, 1)});
async function poInfos() { const [p, k] = await Promise.all(['projekte.json', 'kunden.json'].map(n => readJ(kj(PO.kern, n)).catch(() => null))), K = {}; ((k && k.eintraege) || []).forEach(x => K[x.id] = x.name);
  return ((p && p.eintraege) || []).filter(x => !x.geloescht && x.id).map(x => ({p: x.id, k: K[x.kunde] || x.kundeName || '', t: x.titel || ''})); }
// Ordner über die Projektnummer suchen (nach Umbenennen von Hand)
async function poSuchen(p) { const g = new RegExp('^' + p.replace(/[^\w-]/g, '') + '( |$)', 'i'); if (!await call('path_exists', {path: PO.basis})) return '';
  for (const k of await call('list_subdirs', {dir: PO.basis})) for (const d of await call('list_subdirs', {dir: kj(PO.basis, k)}).catch(() => [])) if (g.test(d)) return k + '\\' + d; return ''; }
async function poOrdner(p, info) {
  let m = PO.map[p]; if (m && await call('path_exists', {path: kj(PO.basis, m.d)})) return m;
  const da = await poSuchen(p), i = info || (await poInfos()).find(x => x.p === p) || {p, k: '', t: ''}; i.p = p;
  if (!da && !i.k && !info) return null;   // unbekanntes Projekt: kein Ordner „Ohne Kunde“ auf Verdacht
  m = PO.map[p] = {...(m || {}), d: da || poSoll(i), k: i.k, t: i.t}; for (const a of PO_ART) await call('make_dir', {path: kj(PO.basis, m.d, a)});
  await poMerken(); return m;
}
// Ordner eines Projekts (mit art: der Unterordner); leer, wenn es keinen gibt
async function projDir(p, art, info) { if (!p) return ''; return poReihe(async () => { if (!await poLaden()) return ''; const m = await poOrdner(String(p), info); if (!m) return ''; const d = art ? kj(PO.basis, m.d, art) : kj(PO.basis, m.d); if (art) await call('make_dir', {path: d}); return d; }); }
// Gemerkter Verweis „@P24-0010\Dokumente\x.pdf“ → wirklicher Pfad
const projAuf = f => { const m = /^@([^\\]+)\\?(.*)$/.exec(f || ''); return m && PO.map && PO.map[m[1]] ? kj(PO.basis, PO.map[m[1]].d, m[2]) : ''; };
const poDateiArt = n => /\.(jpe?g|png|heic|webp)$/i.test(n) ? 'Fotos' : /^(stromlaufplan|elektroplan|badplan|dachplan|hydraul)|\.(slp|hydraulik|dxf|qet)$/i.test(n) ? 'Planung' : /material/i.test(n) ? 'Material' : /^(dico|pos[_ ]|projekt-mappe)|konform|regie/i.test(n) ? 'Dokumente' : 'Angebot';
// Dateien aus dem früheren Ordner HTT-Daten\Projekte\<Nummer> einmal herüberkopieren; der alte Ordner bleibt liegen
async function poAlt(m, p) { const alt = kj(PO.kern, 'Projekte', p); if (m.alt) return; if (await call('path_exists', {path: alt})) for (const n of await call('list_dir', {dir: alt})) { if (/\.tmp$/i.test(n)) continue; const z = kj(PO.basis, m.d, poDateiArt(n), n); if (!await call('path_exists', {path: z})) await call('copy_file', {from: kj(alt, n), to: z}); } m.alt = 1; }
// Kunde oder Titel geändert → Ordner mit umbenennen und gemerkte Pfade der Pläne nachziehen (nur beim Start, solange kein Plan offen ist)
async function poUmbenennen(m, i) { const neu = poSoll(i), von = kj(PO.basis, m.d), nach = kj(PO.basis, neu); if (m.d !== neu) {
    if (poSoll({p: i.p, k: m.k, t: m.t}) !== m.d) { m.k = i.k; m.t = i.t; return; }   // von Hand benannt: so lassen
    if (m.d.toLowerCase() !== neu.toLowerCase() && await call('path_exists', {path: nach})) return;
    await call('make_dir', {path: nach.replace(/\\[^\\]*$/, '')}); await T.fs.rename(von, nach); m.d = neu;
    const tausch = o => { let n = 0; const g = x => { for (const k in x) { const v = x[k]; if (typeof v === 'string' && v.toLowerCase().startsWith(von.toLowerCase() + '\\')) { x[k] = nach + v.slice(von.length); n++; } else if (v && typeof v === 'object') g(v); } }; g(o); return n; };
    for (const f of ['stromlaufplan\\plaene.json', 'hydraulikschema\\plaene.json', 'projekte.json']) { const o = await readJ(kj(PO.kern, f)).catch(() => null); if (o && tausch(o)) await call('write_json_file', {path: kj(PO.kern, f), data: JSON.stringify(o, null, 1)}); }
    for (const k of ['slp-path', 'hydraulikschema-autosave']) try { const v = localStorage.getItem(k); if (!v) continue; if (k === 'slp-path') { const o = {v}; if (tausch(o)) localStorage.setItem(k, o.v); } else { const o = JSON.parse(v); if (tausch(o)) localStorage.setItem(k, JSON.stringify(o)); } } catch {}
    try { const kd = von.replace(/\\[^\\]*$/, ''); if (!(await call('list_dir', {dir: kd})).length && !(await call('list_subdirs', {dir: kd})).length) await T.fs.remove(kd); } catch {}   // leerer Kundenordner; ist noch etwas drin, bleibt er
  } m.k = i.k; m.t = i.t; }
// Für alle Projekte aus HTT Büro: fehlende Ordner anlegen, beim Start auch umbenennen
async function poAbgleich(start) { return poReihe(async () => { if (!await poLaden()) return; const vor = JSON.stringify(PO.map);
  for (const i of await poInfos()) { try { const w = PO.map[i.p]; if (w && !await call('path_exists', {path: kj(PO.basis, w.d)})) { const d = await poSuchen(i.p); if (!d) continue; w.d = d; }   // von Hand gelöscht: erst beim nächsten Speichern wieder anlegen
    const m = await poOrdner(i.p, i); await poAlt(m, i.p); if (start && (m.k !== i.k || m.t !== i.t)) await poUmbenennen(m, i); } catch (e) { PO.fehler = String(e && e.message || e); } }
  if (JSON.stringify(PO.map) !== vor) await poMerken(); }).catch(e => { PO.fehler = String(e && e.message || e); }); }
const poBald = () => { clearTimeout(PO.t); PO.t = setTimeout(() => poAbgleich(false), 2500); };
// Spiegel am zweiten Sicherungsort: neue und geänderte Dateien, gelöscht wird dort nichts
async function poSichern(ort) { if (!await poLaden() || !await call('path_exists', {path: PO.basis})) return ''; if (kj(ort, '').toLowerCase().startsWith(kj(PO.basis, '').toLowerCase())) return ''; const F = await call('spiegeln', {from: PO.basis, to: kj(ort, 'HTT-Projekte')}); return F.length ? 'Projektordner: ' + F.slice(0, 2).join(', ') + (F.length > 2 ? ` und ${F.length - 2} weitere` : '') : ''; }
// Einstellungen
const poBox = () => `<div class="box" data-sec="sicherung"><h3>📂 Projektordner</h3>
      <p class="muted" style="margin:0 0 10px">Alle Dateien zu einem Projekt liegen hier, geordnet nach <b>Kunde → Projekt → Angebot, Planung, Fotos, Material, Dokumente</b>. HTT Büro legt die Ordner selbst an.</p>
      <div style="display:flex;gap:8px;align-items:center"><input id="sProj" style="flex:1" value="${esc(cfg.settings.projBasis || '')}" placeholder="Desktop\\HTT Projekte" readonly><button id="sProjPick">Ordner wählen …</button><button id="sProjAuf">Öffnen</button></div>
      <div class="hint" style="margin-top:8px">${cfg.settings.sichZweit ? 'Neue und geänderte Dateien kommen mit der täglichen Datensicherung an den zweiten Ort, in den Ordner <b>HTT-Projekte</b>.' : '<b style="color:#b42318">Diese Dateien werden noch nicht gesichert.</b> Wähle oben bei „Datensicherung“ einen zweiten Ort.'}</div></div>`;
function poBoxAn() {
  $('#sProjPick').onclick = async () => { if (DEMO) return toast('Nur in der Windows-App'); try { const p = await T.dialog.open({directory: true, multiple: false, defaultPath: await desk()}); if (!p) return; if (cfg.settings.kernPfad && (String(p) + '\\').toLowerCase().startsWith(cfg.settings.kernPfad.toLowerCase() + '\\')) return toast('Bitte einen eigenen Ordner wählen, nicht den Datenkern', 'err');
    cfg.settings.projBasis = String(p); save(); render(); poAbgleich(false); toast('Hauptordner gespeichert. Vorhandene Ordner bitte selbst dorthin verschieben.', 'ok'); } catch (e) { toast('Ordner wählen nicht möglich: ' + e, 'err'); } };
  $('#sProjAuf').onclick = async () => { if (!await poLaden()) return toast('Nur in der Windows-App'); await call('make_dir', {path: PO.basis}); call('open_path', {path: PO.basis}).catch(e => toast(String(e), 'err')); };
}
