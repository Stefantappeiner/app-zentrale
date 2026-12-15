/* HTT Büro – Brücke für eingebaute Module.
   Läuft als erstes Skript im Modul. Gibt dem Modul den Zugriff des Rahmens (Dateien, Dialoge, Befehle)
   und passt drei Dinge an: kein eigenes Update, kein Umbenennen des Fensters, PDF über ein Hilfsfenster. */
(function () {
  var P; try { P = window.parent; if (P === window || !P.__TAURI__) return; } catch (e) { return; }
  var T = P.__TAURI__;
  window.HTT_BUERO = P.HTT_BUERO || {};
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
  var invoke = function (c, a, o) {
    if (c === 'save_pdf') return T.core.invoke('save_pdf_html', { html: druckHtml(), path: (a || {}).path });
    return T.core.invoke(c, a, o);
  };
  var fenster = function () {
    var w = T.window.getCurrentWindow();
    return new Proxy(w, { get: function (t, k) { if (k === 'setTitle') return function () { return Promise.resolve(); }; var v = t[k]; return typeof v === 'function' ? v.bind(t) : v; } });
  };
  window.__TAURI__ = Object.assign({}, T, {
    core: Object.assign({}, T.core, { invoke: invoke }),
    updater: { check: function () { return Promise.resolve(null); } },
    process: Object.assign({}, T.process, { relaunch: function () { return Promise.resolve(); } }),
    window: Object.assign({}, T.window, { getCurrentWindow: fenster })
  });
})();
