/* HTT Büro – Brücke für eingebaute Module.
   Läuft als erstes Skript im Modul. Gibt dem Modul den Zugriff des Rahmens (Dateien, Dialoge, Befehle)
   und passt drei Dinge an: kein eigenes Update, kein Umbenennen des Fensters, PDF über ein Hilfsfenster. */
(function () {
  if (/[?&]embed\b/.test(location.search)) return;   // in DiCo eingebetteter Stromlaufplan: ohne eigenen Dateizugriff
  var P; try { P = window.parent; if (P === window || !P.__TAURI__) return; } catch (e) { return; }
  var T = P.__TAURI__;
  // Kennzeichen „läuft in HTT Büro“ + gemeinsamer HTT-Stil (nach den eigenen Stilen des Moduls, damit er gewinnt)
  document.documentElement.classList.add('in-buero');
  try { var M = (location.pathname.match(/module\/([^\/]+)\//) || [])[1]; if (M) document.documentElement.classList.add('m-' + M); } catch (e) {}
  var MOD = (location.pathname.match(/module\/([^\/]+)\//) || [])[1] || ''; if (MOD) document.documentElement.classList.add('mod-' + MOD);
  document.addEventListener('DOMContentLoaded', function () { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '../_htt.css'; document.head.appendChild(l); });
  window.HTT_BUERO = P.HTT_BUERO || {};
  // Debug-Modus: Fehler des Moduls an HTT Büro melden, Strg+Umschalt+D = Notiz mit Bildschirmfoto
  function dbgInfo(ev) { var msg = '', st = '';
    if (ev.type === 'unhandledrejection') { var r = ev.reason; msg = 'Unbehandelter Fehler (Promise): ' + (r && r.message ? r.message : String(r)); st = (r && r.stack) || ''; }
    else { msg = ev.message || (ev.error && ev.error.message) || 'Fehler'; st = (ev.error && ev.error.stack) || ''; }
    var fr = String(st).split('\n').map(function (s) { return s.trim(); }).filter(function (s) { return /^at /.test(s); })[0];
    var stelle = fr ? fr.replace(/^at /, '').replace(/(?:https?|file|tauri|asset):\/\/\S*\/([^\/\s)]+:\d+):\d+/, '$1') : (ev.filename ? String(ev.filename).split('/').pop() + ':' + ev.lineno : '');
    return {msg: msg, stelle: stelle}; }
  function dbgMelde(ev) { try { if (P.HTT_BUERO && P.HTT_BUERO.debugFehler && P.HTT_BUERO.debugAn && P.HTT_BUERO.debugAn()) P.HTT_BUERO.debugFehler(MOD, dbgInfo(ev), document); } catch (e) {} }
  window.addEventListener('error', function (e) { if (e.message || e.error) dbgMelde(e); });
  window.addEventListener('unhandledrejection', dbgMelde);
  document.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'D' || e.key === 'd') && P.HTT_BUERO && P.HTT_BUERO.debugNotiz) { e.preventDefault(); P.HTT_BUERO.debugNotiz(); } }, true);
  // Strg+K (Suche) auch aus dem Modul heraus
  document.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K') && P.sucheOeffnen) { e.preventDefault(); P.sucheOeffnen(); } }, true);
  // Schnell speichern (Strg+S) in jedem Modul: offenes Fenster mit „Speichern“ bestätigen, sonst sofort in die Datei schreiben.
  // Module stellen dafür window.HTT_SOFORT(art) bereit: 'taste' = Strg+S, 'auto' = Wert geändert, 'zu' = HTT Büro wird geschlossen
  function hinweis(t, rot) { var d = document.getElementById('httOk') || document.createElement('div'); d.id = 'httOk'; d.textContent = t; d.setAttribute('role', 'status');
    d.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:99998;padding:9px 16px;border-radius:9px;font:600 14px Inter,system-ui,sans-serif;color:#fff;background:' + (rot ? '#b42318' : '#15803d');
    document.body.appendChild(d); clearTimeout(hinweis.t); hinweis.t = setTimeout(function () { d.remove(); }, 1800); }
  var sichtbar = function (e) { return e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  window.HTT_FELD = async function () { var a = document.activeElement; if (!a || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return; a.blur(); await new Promise(function (r) { setTimeout(r, 40); }); if (a.isConnected && sichtbar(a)) try { a.focus({ preventScroll: true }); } catch (e) {} };   // Feld übernehmen, in dem gerade geschrieben wird
  window.HTT_SCHNELL = async function () {
    var F = [].slice.call(document.querySelectorAll('.modal-bg,.modal,#modal')).filter(sichtbar);
    for (var i = F.length - 1; i >= 0; i--) { var b = [].slice.call(F[i].querySelectorAll('button')).filter(function (x) { return !x.disabled && sichtbar(x) && /^[^A-Za-zÄÖÜäöü]*(Vorlage )?speichern$/i.test(x.textContent.trim()); })[0]; if (b) { b.focus(); b.click(); return; } }
    await window.HTT_FELD();
    if (typeof window.HTT_SOFORT !== 'function') return hinweis('✓ Wird automatisch gespeichert');
    var ok; try { ok = await window.HTT_SOFORT('taste'); } catch (e) { ok = false; }
    if (ok !== 'still') hinweis(ok === false ? 'Nicht gespeichert' : '✓ Gespeichert', ok === false);
  };
  document.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 's' || e.key === 'S')) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) window.HTT_SCHNELL(); } }, true);
  var autoT; document.addEventListener('change', function () { if (!window.HTT_AUTO) return; clearTimeout(autoT); autoT = setTimeout(function () { try { window.HTT_SOFORT('auto'); } catch (e) {} }, 900); });
  function druckHtml() {
    var orig = document.querySelectorAll('canvas'), d = document.documentElement.cloneNode(true), kopie = d.querySelectorAll('canvas');
    for (var i = 0; i < kopie.length && i < orig.length; i++) {
      try { var img = document.createElement('img'); img.src = orig[i].toDataURL('image/png'); img.style.cssText = orig[i].style.cssText; img.className = orig[i].className; img.width = orig[i].width; img.height = orig[i].height; kopie[i].replaceWith(img); } catch (e) {}
    }
    var ein = document.querySelectorAll('input,textarea,select'), ek = d.querySelectorAll('input,textarea,select');
    for (var j = 0; j < ek.length && j < ein.length; j++) {
      var o = ein[j], k = ek[j];
      if (o.tagName === 'TEXTAREA') k.textContent = o.value;
      else if (o.tagName === 'SELECT') { for (var m = 0; m < k.options.length; m++) { if (m === o.selectedIndex) k.options[m].setAttribute('selected', ''); else k.options[m].removeAttribute('selected'); } }
      else if (o.type === 'checkbox' || o.type === 'radio') { if (o.checked) k.setAttribute('checked', ''); else k.removeAttribute('checked'); }
      else k.setAttribute('value', o.value);
    }
    d.querySelectorAll('script').forEach(function (s) { s.remove(); });
    var base = document.createElement('base'); base.href = location.href; var h = d.querySelector('head'); if (h) h.insertBefore(base, h.firstChild);
    return '<!DOCTYPE html>' + d.outerHTML;
  }
  // Änderungen an gemeinsamen Daten (Kunden, Standorte, Projekte …) sofort an die anderen Module melden
  var APP = (location.pathname.match(/module\/([^\/]+)\//) || [])[1] || '';
  var KERN = /[\\\/](kunden|standorte|projekte|firma|artikel|lieferanten|personen)\.json$/i;
  function melde(p) { try { if (p && KERN.test(String(p)) && P.HTT_BUERO && P.HTT_BUERO.kernGeaendert) P.HTT_BUERO.kernGeaendert(APP, String(p)); } catch (e) {} }
  var invoke = function (c, a, o) {
    if (c === 'save_pdf') return T.core.invoke('save_pdf_html', { html: druckHtml(), path: (a || {}).path, breite: (a || {}).breite, hoehe: (a || {}).hoehe });
    var r = T.core.invoke(c, a, o);
    if (c === 'write_text' || c === 'write_json_file') r.then(function () { melde((a || {}).path); }, function () {});
    return r;
  };
  // Sicher speichern: erst in eine Zwischendatei, dann umbenennen – bei Absturz oder Stromausfall bleibt die alte Datei ganz
  var TMPN = 0, pause = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  async function sicher(p, d, o) {
    if (typeof p !== 'string' || (o && Object.keys(o).length) || /\.tmp$/i.test(p)) return T.fs.writeTextFile(p, d, o);
    var t = p + '.' + Date.now().toString(36) + (TMPN++) + '.tmp', f;
    try { await T.fs.writeTextFile(t, d); } catch (e) { try { await T.fs.remove(t); } catch (x) {} throw e; }
    for (var i = 0; i < 5; i++) { try { return await T.fs.rename(t, p); } catch (e) { f = e; await pause(120 * (i + 1)); } }   // Virenscanner/Cloud hält die Datei kurz fest
    try { await T.fs.remove(t); } catch (x) {}
    throw f;
  }
  // gleiche Datei nie zweimal gleichzeitig schreiben – die spätere Fassung gewinnt
  var REIHE = {};
  function schreibe(p, d, o) { var k = String(p).toLowerCase(), v = REIHE[k] || Promise.resolve(), n = v.then(function () { return sicher(p, d, o); });
    var ende = n.catch(function () {}); REIHE[k] = ende; ende.then(function () { if (REIHE[k] === ende) delete REIHE[k]; }); return n; }
  var fs = T.fs ? Object.assign({}, T.fs, {
    writeTextFile: function (p, d, o) { return schreibe(p, d, o).then(function (x) { melde(p); return x; }); },
    rename: function (a, b, o) { return T.fs.rename(a, b, o).then(function (x) { melde(b); return x; }); }
  }) : T.fs;
  var fenster = function () {
    var w = T.window.getCurrentWindow();
    return new Proxy(w, { get: function (t, k) { if (k === 'setTitle') return function () { return Promise.resolve(); };
      // Schließen regelt HTT Büro für alle Module gemeinsam (index.html, fensterZu): Modul meldet nur seine Rückfrage an und gibt frei
      if (k === 'onCloseRequested') return function (cb) { window.HTT_ZU = cb; return Promise.resolve(function () { window.HTT_ZU = null; }); };
      if (k === 'destroy' || k === 'close') return function () { window.HTT_ZU_OK = true; return Promise.resolve(); };
      var v = t[k]; return typeof v === 'function' ? v.bind(t) : v; } });
  };
  // Datei mit Schutz lesen (POS, Elektroplan, Badplaner): fehlt sie → null; ist sie da, aber nicht lesbar → Hinweis mit Sicherungen, und es wird ein Fehler geworfen (Modul speichert dann nicht)
  window.HTT_SCHUTZ = async function (o) {
    var inv = T.core.invoke, J = function () { return [].slice.call(arguments).join('\\'); }, pfad = J(o.kern, o.rel), f = '';
    var gut = function (t) { var x = JSON.parse(t); if (!x || typeof x !== 'object' || !(o.ok ? o.ok(x) : Array.isArray(x.liste))) throw new Error('Inhalt passt nicht'); return x; };
    var zahl = function (x) { if (o.n) return o.n(x); var n = x.liste.length; return n === 1 ? '1 Eintrag' : n + ' Einträge'; };
    var da = await inv('path_exists', { path: pfad }); if (!da && !o.ok) return null;
    for (var i = 0; da && i < 3; i++) { try { return gut(await inv('read_text', { path: pfad })); } catch (e) { f = String(e && e.message || e); await pause(300); } }
    var L = [], b = J(o.kern, 'sicherung', 'taeglich');
    try { var r = o.reserve && localStorage.getItem(o.reserve); if (r) L.push({ t: 'Letzter Stand im Programm · ' + zahl(gut(r)), d: r }); } catch (e) {}
    try { var S = (await inv('list_subdirs', { dir: b })).filter(function (x) { return /^\d{4}-\d{2}-\d{2}$/.test(x); }).sort().reverse();
      for (var k = 0; k < S.length; k++) { try { var s = await inv('read_text', { path: J(b, S[k], o.rel) }); L.push({ t: 'Sicherung ' + S[k].split('-').reverse().join('.') + ' · ' + zahl(gut(s)), d: s }); } catch (e) {} } } catch (e) {}
    if (!da) { if (!L.length) return null; f = 'Die Datei fehlt'; }   // erster Start: weder Datei noch Sicherung
    var w = document.createElement('div'); w.id = 'httSchutz'; w.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(17,24,39,.55);display:flex;align-items:center;justify-content:center;padding:20px;font:15px/1.5 Inter,system-ui,sans-serif';
    w.innerHTML = '<div style="background:#fff;color:#111827;border-radius:12px;padding:24px;max-width:500px;width:100%"><h2 style="margin:0 0 8px;font-size:20px"></h2><p style="margin:0 0 14px">Damit nichts überschrieben wird, ist das Speichern gesperrt. Deine Datei wurde nicht verändert.</p>' +
      (L.length ? '<label for="hsW">Stand zum Laden</label><select id="hsW" style="width:100%;margin:4px 0 8px;padding:8px;font:inherit"></select><p style="margin:0 0 14px;font-size:13px;color:#4b5563">Die beschädigte Datei wird vorher als Kopie aufgehoben.</p>' : '<p style="margin:0 0 14px"><b>Keine lesbare Sicherung gefunden.</b></p>') +
      '<p id="hsM" style="margin:0 0 14px;font-size:13px;color:#4b5563"></p><div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" id="hsN" style="padding:8px 14px;font:inherit;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#111827;cursor:pointer">Erneut versuchen</button>' + (L.length ? '<button type="button" id="hsZ" style="padding:8px 14px;font:inherit;border:0;border-radius:8px;background:#2563eb;color:#fff;cursor:pointer">Laden</button>' : '') + '</div></div>';
    w.querySelector('h2').textContent = 'Die Datei von ' + o.titel + ' ist nicht lesbar'; w.querySelector('#hsM').textContent = 'Meldung: ' + f;
    L.forEach(function (x, n) { var p = document.createElement('option'); p.value = n; p.textContent = x.t; w.querySelector('#hsW').appendChild(p); });
    document.body.appendChild(w); w.querySelector('#hsN').onclick = function () { location.reload(); };
    if (L.length) w.querySelector('#hsZ').onclick = async function () { this.disabled = true; try { if (da) await inv('copy_file', { from: pfad, to: pfad.replace(/[^\\\/]*$/, '') + 'defekt-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.json' }); await inv('write_text', { path: pfad, data: L[+w.querySelector('#hsW').value].d }); location.reload(); } catch (e) { this.disabled = false; w.querySelector('#hsM').textContent = 'Laden fehlgeschlagen: ' + (e && e.message || e); } };
    throw new Error('gesperrt');
  };
  // Tauri legt Dialog, Dateien, Internet … nicht aufzählbar an: Object.assign allein würde sie weglassen
  var alle = {}; Object.getOwnPropertyNames(T).forEach(function (k) { alle[k] = T[k]; });
  window.__TAURI__ = Object.assign(alle, {
    core: Object.assign({}, T.core, { invoke: invoke }),
    fs: fs,
    updater: { check: function () { return Promise.resolve(null); } },
    process: Object.assign({}, T.process, { relaunch: function () { return Promise.resolve(); } }),
    window: Object.assign({}, T.window, { getCurrentWindow: fenster })
  });
})();
