/* Gemeinsame Druckvorschau für alle Module: zeigt das fertige PDF Seite für Seite, danach speichern oder drucken.
   HTT_VORSCHAU({bytes, titel, dateien: [Namen weiterer Dateien], ziel: 'Hinweis'}) → 'speichern' | 'drucken' | null (abgebrochen)
   Gezeigt wird genau die Datei, die gespeichert wird. Aus/Ein: Einstellungen → Programm (localStorage „buero-vorschau“). */
window.HTT_VORSCHAU = (function () {
  var basis = document.currentScript.src.replace(/[^/]*$/, ''), lib = null;
  function pdfjs() { return lib || (lib = import(basis + 'elektroplan/vendor/pdf.min.mjs').then(function (m) { m.GlobalWorkerOptions.workerSrc = basis + 'elektroplan/vendor/pdf.worker.min.mjs'; return m; })); }
  var CSS = '.hv{position:fixed;inset:0;z-index:9000;background:#eef1f6;display:flex;flex-direction:column;font:14px Inter,"Segoe UI",sans-serif;color:#1d2939}.hv *{box-sizing:border-box}' +
    '.hv-k{display:flex;align-items:center;gap:8px;padding:10px 16px;background:#fff;border-bottom:1px solid #e4e7ec}.hv-k b{font-size:16px;font-weight:600}.hv-k .n{color:#667085;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}.hv-k .sp{flex:1}' +
    '.hv button{font:inherit;height:36px;padding:0 13px;border:1px solid #d0d5dd;border-radius:8px;background:#fff;color:inherit;cursor:pointer;white-space:nowrap}.hv button:hover{background:#f5f7fa}.hv button.p{background:#2563eb;border-color:#2563eb;color:#fff}.hv button.p:hover{background:#1d4ed8}.hv button:disabled{opacity:.5}.hv .z{min-width:52px;text-align:center;color:#667085}' +
    '.hv-m{flex:1;display:flex;min-height:0}.hv-l{width:148px;overflow:auto;padding:12px;background:#f8f9fb;border-right:1px solid #e4e7ec;flex:none}.hv-l div{margin-bottom:12px;text-align:center;font-size:12px;color:#667085;cursor:pointer}.hv-l canvas{display:block;margin:0 auto 4px;max-width:100%;border:1px solid #d0d5dd;background:#fff}.hv-l .on canvas{outline:3px solid #2563eb;outline-offset:1px}' +
    '.hv-s{flex:1;overflow:auto;padding:20px;text-align:center}.hv-s canvas{display:block;margin:0 auto 20px;background:#fff;box-shadow:0 1px 6px rgba(16,24,40,.18)}.hv-f{padding:8px 16px;background:#fff;border-top:1px solid #e4e7ec;color:#667085;font-size:13px}';
  function el(t, k, x) { var e = document.createElement(t); if (k) e.className = k; if (x != null) e.textContent = x; return e; }

  function zeigen(o) {
    return new Promise(function (fertig) {
      var st = el('style'); st.textContent = CSS; document.head.append(st);
      var box = el('div', 'hv'), kopf = el('div', 'hv-k'), mitte = el('div', 'hv-m'), links = el('div', 'hv-l'), blatt = el('div', 'hv-s'), fuss = el('div', 'hv-f');
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Druckvorschau');
      var knopf = function (t, f, k, titel) { var b = el('button', k, t); b.type = 'button'; b.onclick = f; if (titel) { b.title = titel; b.setAttribute('aria-label', titel); } return b; };
      var zahl = el('span', 'z'), zoom = 0, pdf = null, seiten = [], lauf = 0, vorher = document.activeElement;
      var ende = function (r) { removeEventListener('keydown', taste, true); removeEventListener('resize', neu); lauf++; box.remove(); st.remove(); if (pdf) pdf.destroy(); if (vorher && vorher.focus) vorher.focus(); fertig(r); };
      var taste = function (e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ende(null); } else if (e.ctrlKey && (e.key === '+' || e.key === '-')) { e.preventDefault(); stufe(e.key === '+' ? 1.25 : .8); } };
      var stufe = function (f) { zoom = Math.min(4, Math.max(.2, (zoom || passt()) * f)); malen(); };
      var passt = function () { var v = seiten[0].getViewport({scale: 96 / 72}); return Math.min((blatt.clientWidth - 56) / v.width, (blatt.clientHeight - 44) / v.height, 1.6); };
      var t = 0, neu = function () { clearTimeout(t); t = setTimeout(function () { if (!zoom) malen(); }, 150); };
      var druck = knopf('🖨 Drucken', async function () { druck.disabled = true; try { await drucken(seiten); } finally { druck.disabled = false; } });
      var ok = knopf(o.knopf || 'Speichern', function () { ende('speichern'); }, 'p');
      druck.disabled = ok.disabled = true;
      kopf.append(el('b', '', 'Druckvorschau'), el('span', 'n', o.titel || ''), el('span', 'sp'), knopf('−', function () { stufe(.8); }, '', 'Kleiner'), zahl, knopf('+', function () { stufe(1.25); }, '', 'Größer'), knopf('Ganze Seite', function () { zoom = 0; malen(); }), druck, knopf('Abbrechen', function () { ende(null); }), ok);
      mitte.append(links, blatt); box.append(kopf, mitte, fuss); document.body.append(box); addEventListener('keydown', taste, true); addEventListener('resize', neu); fuss.textContent = 'Vorschau wird erstellt …';

      async function bild(s, breite) { var v = s.getViewport({scale: 1}), k = breite / v.width, c = el('canvas'), vp, d = Math.min(2, devicePixelRatio || 1); while (v.width * k * d * v.height * k * d > 30e6) d *= .8; vp = s.getViewport({scale: k * d}); c.width = Math.round(vp.width); c.height = Math.round(vp.height); c.style.width = Math.round(v.width * k) + 'px'; await s.render({canvasContext: c.getContext('2d'), viewport: vp}).promise; return c; }
      async function malen() {
        var ich = ++lauf, z = zoom || passt(), oben = blatt.scrollHeight ? blatt.scrollTop / blatt.scrollHeight : 0; zahl.textContent = Math.round(z * 100) + ' %';
        for (var i = 0; i < seiten.length; i++) { var c = await bild(seiten[i], seiten[i].getViewport({scale: 96 / 72}).width * z); if (ich !== lauf) return; var alt = blatt.children[i]; if (alt) alt.replaceWith(c); else blatt.append(c); }
        blatt.scrollTop = oben * blatt.scrollHeight;
      }
      blatt.onscroll = function () { var m = blatt.scrollTop + blatt.clientHeight / 2, n = 0; [].forEach.call(blatt.children, function (c, i) { if (c.offsetTop - blatt.offsetTop <= m) n = i; }); [].forEach.call(links.children, function (d, i) { d.className = i === n ? 'on' : ''; }); };
      (async function () {
        var daten = new Uint8Array(await o.bytes); if (!box.isConnected) return; var m = await pdfjs(); pdf = await m.getDocument({data: daten}).promise;
        for (var i = 1; i <= pdf.numPages; i++) seiten.push(await pdf.getPage(i));
        if (seiten.length < 2) links.style.display = 'none';
        await malen(); druck.disabled = ok.disabled = false; ok.focus();
        var mm = function (s) { var v = s.getViewport({scale: 25.4 / 72}), a = Math.round(Math.min(v.width, v.height)), F = {210: 'A4', 297: 'A3', 420: 'A2', 594: 'A1', 841: 'A0'}; return (F[a] || Math.round(v.width) + ' × ' + Math.round(v.height) + ' mm') + (F[a] ? v.width > v.height ? ' quer' : ' hoch' : ''); };
        var fm = seiten.map(mm).filter(function (x, i, a) { return a.indexOf(x) === i; });
        fuss.textContent = [seiten.length + (seiten.length === 1 ? ' Seite' : ' Seiten'), fm.join(', '), (o.dateien || []).length ? 'dazu ' + o.dateien.join(', ') : '', o.ziel || ''].filter(Boolean).join('  ·  ');
        if (seiten.length > 1) for (let i = 0; i < seiten.length; i++) { var d = el('div', i ? '' : 'on'); d.append(await bild(seiten[i], 112), i + 1 + ''); d.onclick = function () { blatt.scrollTo({top: blatt.children[i].offsetTop - blatt.offsetTop - 12, behavior: 'smooth'}); }; links.append(d); }
      })().catch(function (e) { if (!box.isConnected) return; ok.disabled = false; fuss.style.color = '#b42318'; fuss.textContent = 'Vorschau nicht möglich: ' + (e && e.message || e); });
    });
  }
  /* Drucken über Windows: jede Seite als Bild in ihrer echten Größe */
  async function drucken(seiten) {
    var f = el('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;left:-9999px'; document.body.append(f);
    var css = '*{margin:0}img{display:block;width:100%}', h = '';
    for (var i = 0; i < seiten.length; i++) { var v = seiten[i].getViewport({scale: 25.4 / 72}), c = el('canvas'), k = Math.min(200 / 72, 6500 / Math.max(seiten[i].getViewport({scale: 1}).width, seiten[i].getViewport({scale: 1}).height)), vp = seiten[i].getViewport({scale: k}); c.width = Math.round(vp.width); c.height = Math.round(vp.height); await seiten[i].render({canvasContext: c.getContext('2d'), viewport: vp, intent: 'print'}).promise;
      css += '@page s' + i + '{size:' + v.width.toFixed(1) + 'mm ' + v.height.toFixed(1) + 'mm;margin:0}.s' + i + '{page:s' + i + ';break-after:page;height:' + (v.height - .3).toFixed(1) + 'mm;overflow:hidden}'; h += '<div class="s' + i + '"><img src="' + c.toDataURL('image/png') + '"></div>'; }
    f.contentDocument.write('<!doctype html><style>' + css + '</style>' + h); f.contentDocument.close();
    await Promise.all([].map.call(f.contentDocument.images, function (b) { return b.decode().catch(function () {}); }));
    f.contentWindow.focus(); f.contentWindow.print(); setTimeout(function () { f.remove(); }, 60000);
  }
  /* PDF erstellen und speichern, davor die Vorschau zeigen. Ersetzt inv('save_pdf', …): liefert true (gespeichert) oder false (abgebrochen).
     o = {path, breite, hoehe, html (dann save_pdf_html), ziel, vor: async pfad => … (z. B. Beilagen anhängen)} */
  window.HTT_PDF = async function (o) {
    var T = window.__TAURI__, inv = T.core.invoke, befehl = o.html ? 'save_pdf_html' : 'save_pdf';
    var machen = async function (p) { var a = {path: p, breite: o.breite, hoehe: o.hoehe}; if (o.html) a.html = o.html; await inv(befehl, a); if (o.vor) await o.vor(p); };
    if (!zeigen.an()) { await machen(o.path); return true; }
    var tmp = (await inv('mappe_tmpdir')) + '\\vorschau-' + Date.now().toString(36) + '.pdf', fehl = null;
    var bytes = (async function () { try { await machen(tmp); } catch (e) { fehl = e; throw e; } var b = atob(await inv('read_b64', {path: tmp})), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; })();
    try {
      if (await zeigen({bytes: bytes, titel: o.path.split(/[\\/]/).pop(), ziel: o.ziel}) !== 'speichern') return false;
      if (fehl) throw fehl;
      await inv('copy_file', {from: tmp, to: o.path}); return true;
    } finally { bytes.catch(function () {}).then(function () { return T.fs && T.fs.remove(tmp); }).catch(function () {}); }
  };
  zeigen.an = function () { try { return localStorage.getItem('buero-vorschau') !== '0'; } catch (e) { return true; } };
  return zeigen;
})();
