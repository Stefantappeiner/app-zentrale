// Nachbildung des Windows-Teils (window.__TAURI__) für die Tests im Browser: Dateien liegen im Speicher, Befehle wie in src-tauri/src.
// Läuft nur im obersten Fenster – die Module bekommen den Zugriff wie in echt über _shim.js.
(function () {
  if (window !== window.top) return;
  const W = window, KEY = '__test_dateien__';
  const D = JSON.parse(sessionStorage.getItem(KEY) || 'null') || W.__START_DATEIEN__ || {};   // Pfad (klein) → {p, d}
  const LOG = W.__LOG__ = [], UNBEKANNT = W.__UNBEKANNT__ = [];
  const n = p => String(p).replace(/\//g, '\\').replace(/\\+$/, ''), k = p => n(p).toLowerCase();
  const merke = () => sessionStorage.setItem(KEY, JSON.stringify(D));
  const schreibe = (p, d) => { D[k(p)] = {p: n(p), d}; LOG.push('schreiben ' + n(p)); merke(); };
  const lies = p => { const x = D[k(p)]; if (!x) throw 'Datei nicht gefunden: ' + p; return x.d; };
  const da = p => k(p) in D || Object.keys(D).some(x => x.startsWith(k(p) + '\\'));
  const weg = p => { Object.keys(D).forEach(x => { if (x === k(p) || x.startsWith(k(p) + '\\')) delete D[x]; }); merke(); };
  const kinder = p => { const v = k(p) + '\\', m = new Map(); Object.entries(D).forEach(([x, o]) => { if (!x.startsWith(v)) return; const r = o.p.slice(v.length).split('\\'); if (r[0] !== '.ordner') m.set(r[0], r.length > 1); }); return [...m].map(([name, dir]) => ({name, isDirectory: dir, isFile: !dir})); };
  const verschiebe = (a, b) => { if (!(k(a) in D)) { const v = k(a) + '\\'; if (!da(a)) throw 'nicht gefunden: ' + a; Object.entries(D).forEach(([x, o]) => { if (x.startsWith(v)) { delete D[x]; schreibe(n(b) + '\\' + o.p.slice(v.length), o.d); } }); return; } schreibe(b, lies(a)); delete D[k(a)]; merke(); };
  // Ordner gibt es hier nur, wenn etwas drin liegt – Projektordner sollen auch leer zu sehen sein
  const ordnerAn = p => { if (/\\HTT Projekte(\\|$)/i.test(n(p)) && !da(p)) { D[k(p) + '\\.ordner'] = {p: n(p) + '\\.ordner', d: ''}; merke(); } return null; };
  const PDF1 = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\ntrailer<</Root 1 0 R/Size 4>>\n%%EOF';
  const C = {
    load_config: () => da('C:\\Konfig\\apps.json') ? lies('C:\\Konfig\\apps.json') : null, save_config: a => schreibe('C:\\Konfig\\apps.json', a.data),
    write_json_file: a => { JSON.parse(a.data); schreibe(a.path, a.data); }, read_json_file: a => lies(a.path), write_text: a => schreibe(a.path, a.data), read_text: a => lies(a.path),
    write_b64: a => schreibe(a.path, a.data), read_b64: a => { const d = lies(a.path); return /^%PDF/.test(d) ? btoa(d) : d; }, write_lock: a => schreibe(a.path, a.data), read_lock: a => lies(a.path), remove_lock: a => weg(a.path),
    path_exists: a => da(a.path), list_dir: a => kinder(a.dir).filter(x => x.isFile).map(x => x.name), list_subdirs: a => kinder(a.dir).filter(x => x.isDirectory).map(x => x.name),
    make_dir: a => ordnerAn(a.path), move_file: a => verschiebe(a.from, a.toDir + '\\' + n(a.from).split('\\').pop()), copy_file: a => schreibe(a.to, lies(a.from)),
    copy_dir: a => { let z = 0; if (a.ganz) weg(a.to); const v = k(a.from) + '\\'; Object.entries(D).forEach(([x, o]) => { if (x.startsWith(v) && !(a.ohne || []).some(s => x.slice(v.length).startsWith(s.toLowerCase()))) { schreibe(a.to + '\\' + o.p.slice(v.length), o.d); z++; } }); return z; },
    spiegeln: a => { const v = k(a.from) + '\\'; Object.entries(D).forEach(([x, o]) => { if (x.startsWith(v)) schreibe(a.to + '\\' + o.p.slice(v.length), o.d); }); return []; },
    sicherung_pruefen: a => { const v = k(a.original) + '\\', F = []; Object.entries(D).forEach(([x, o]) => { if (!x.startsWith(v) || (a.ohne || []).some(s => x.slice(v.length).split('\\')[0] === s.toLowerCase())) return; const r = o.p.slice(v.length), s = D[k(a.sicherung + '\\' + r)]; if (!s) F.push(r + '|fehlt'); else if (a.art === 'inhalt' && s.d !== o.d || a.art === 'groesse' && s.d.length !== o.d.length) F.push(r + '|stimmt nicht mit dem Original überein'); });
      if (a.art === 'da') { const w = k(a.sicherung) + '\\'; Object.entries(D).forEach(([x, o]) => { if (x.startsWith(w) && x.endsWith('.json')) try { JSON.parse(o.d); } catch { F.push(o.p.slice(w.length) + '|ist nicht lesbar'); } }); } return F; },
    remove_backup: a => weg(a.path), remove_sicherung_dir: a => weg(a.path), self_exe: () => 'C:\\HTT\\htt-buero.exe', desktop_verknuepfung: () => 'ok', mappe_tmpdir: () => 'C:\\Temp\\htt-mappe',
    save_pdf: a => schreibe(a.path, PDF1), save_pdf_html: a => schreibe(a.path, PDF1), pdf_zusammenfuegen: a => { schreibe(a.ziel, '%PDF'); return 1; },
    open_path: a => { LOG.push('öffnen ' + a.path); }, launch_path: () => null, open_url: () => null, reveal_path: () => null, ocr_image: () => ''
  };
  const spaeter = f => new Promise((r, x) => setTimeout(() => { try { r(f()); } catch (e) { x(e); } }, 1));
  const invoke = (c, a) => C[c] ? spaeter(() => C[c](a || {})) : (UNBEKANNT.push(c), Promise.reject('Befehl fehlt: ' + c));
  const ok = v => Promise.resolve(v), ordner = x => () => ok('C:\\Users\\Test' + x);
  W.__DATEIEN__ = D;
  W.__TAURI__ = {
    core: {invoke}, app: {getVersion: () => ok(W.__VERSION__ || '0.0.0')}, process: {relaunch: () => ok()}, updater: {check: () => ok(null)},
    path: {desktopDir: ordner('\\Desktop'), documentDir: ordner('\\Documents'), homeDir: ordner(''), dataDir: ordner('\\AppData\\Roaming'), appDataDir: ordner('\\AppData\\Roaming\\htt'), join: (...p) => ok(p.join('\\'))},
    fs: {BaseDirectory: {}, writeTextFile: (p, d) => spaeter(() => schreibe(p, d)), readTextFile: p => spaeter(() => lies(p)), writeFile: (p, d) => spaeter(() => schreibe(p, '[binär ' + d.length + ']')), readFile: p => spaeter(() => new TextEncoder().encode(lies(p))),
      exists: p => ok(da(p)), mkdir: p => ok(ordnerAn(p)), readDir: p => spaeter(() => kinder(p)), remove: p => spaeter(() => weg(p)), rename: (a, b) => spaeter(() => verschiebe(a, b)), copyFile: (a, b) => spaeter(() => schreibe(b, lies(a)))},
    dialog: {save: o => { LOG.push('speichern-unter ' + ((o && o.defaultPath) || '')); return ok((o && o.defaultPath) || null); }, open: () => ok(W.__ÖFFNEN__ || null), message: () => ok(), ask: () => ok(true), confirm: () => ok(true)},
    window: {getCurrentWindow: () => ({setTitle: () => ok(), onCloseRequested: f => { W.__ZU__ = f; return ok(() => {}); }, destroy: () => { LOG.push('fenster zu'); return ok(); }, close: () => ok(), setFocus: () => ok(), listen: () => ok(() => {})})}
  };
  // wie in echt: Tauri legt die Plugins mit defineProperty an, sie sind nicht aufzählbar (Object.assign kopiert sie nicht)
  W.__TAURI__.http = {fetch: () => Promise.reject(new Error('Test ohne Internet'))};
  for (const p of ['fs', 'dialog', 'http', 'process', 'updater']) Object.defineProperty(W.__TAURI__, p, {value: W.__TAURI__[p], enumerable: false, writable: false, configurable: false});
})();
