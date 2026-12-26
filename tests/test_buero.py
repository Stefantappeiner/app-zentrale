#!/usr/bin/env python3
"""Automatische Tests für HTT Büro. Aufruf:  python3 tests/test_buero.py [--schnell] [modul …]
Ohne Angabe laufen alle Module. Der Windows-Teil wird durch tauri_stub.js ersetzt, echte Daten werden nie berührt."""
import asyncio, base64, functools, http.server, json, os, re, shutil, sys, threading, time
import xml.etree.ElementTree as ET
from playwright.async_api import async_playwright

W = os.path.abspath(os.path.join(os.path.dirname(__file__), '..')); SRC = os.path.join(W, 'src')
K = 'C:\\Users\\Test\\Documents\\HTT-Daten'
MODULE = {'angebote': 'projekte', 'dico-manager': 'dico', 'hydraulikschema': 'hs', 'stromlaufplan': 'slp', 'badplaner': 'bp', 'elektroplan': 'ep', 'pos': 'pos', 'jahresbilanz': 'jb'}
WAHL = [a for a in sys.argv[1:] if a in MODULE] or list(MODULE)
ERG = []
def R(name, ok, info=''):
    ERG.append(bool(ok)); print(('  OK      ' if ok else '  FEHLER  ') + name + (f' – {info}' if info and not ok else ''), flush=True)
def lies(p): return open(os.path.join(W, p), encoding='utf-8').read()

def aufbau():
    print('Aufbau')
    v = json.loads(lies('src-tauri/tauri.conf.json'))['version']
    andere = [json.loads(lies('package.json'))['version'], re.search(r'^version = "([^"]+)"', lies('src-tauri/Cargo.toml'), re.M).group(1)]
    R('Versionsnummer überall gleich', all(x == v for x in andere), f'{v} / {andere}')
    for m in MODULE:
        s = lies(f'src/module/{m}/index.html'); erstes = re.search(r'<script[^>]*>', s)
        R(f'{m}: Brücke _shim.js steht als erstes Skript', erstes and '_shim.js' in erstes.group(0))
        fehlt = [x for x in re.findall(r'<script[^>]+src="([^":]+)"', s) if not os.path.exists(os.path.join(SRC, 'module', m, x))]
        R(f'{m}: alle Dateien vorhanden', not fehlt, fehlt)
    R('DiCo zeichnet mit dem aktuellen Stromlaufplan', lies('src/module/dico-manager/slp.html') == lies('src/module/stromlaufplan/index.html').replace('<script src="../_shim.js"></script>\n', '', 1))
    bek = set(re.findall(r'(?:modul::)?(\w+)', re.search(r'generate_handler!\[(.*?)\]', lies('src-tauri/src/lib.rs'), re.S).group(1))) - {'modul'}
    stub = set(re.findall(r'\b(\w+): (?:a|\(\)) =>', lies('tests/tauri_stub.js')))
    a = lies('src/module/angebote/index.html'); teil = re.search(r'const RAW_ITEMS=\[.*?\n\];', a, re.S).group(0) + re.search(r'const DEF_LOHN=.*?\n\];', a, re.S).group(0)
    R('Keine eigenen Preise im öffentlichen Code', not re.search(r'(,|satz:)(?!0\b)\d+(\.\d+)?[\]}],?\n', teil) and "aufschlag:0," in a)
    zahl = lambda v: tuple(int(x) for x in v.split('.'))
    for d, n, mind in [(d, n, m) for d, _, F in os.walk(SRC) for n in F for m in ([(4, 2, 67)] if re.match(r'pdf\.min\.m?js$', n) else [(0, 20, 2)] if n == 'xlsx.full.min.js' else [])]:
        q = open(os.path.join(d, n), encoding='utf-8').read(); v = re.search(r'\.version="(0\.\d+\.\d+)"', q) if n[0] == 'x' else re.search(r'"([345]\.\d+\.\d+)"[^"]{0,40}"[0-9a-f]{7,10}"', q) or re.search(r'pdfjsVersion\s*=\s*([\d.]+)', q)
        R(f'{os.path.relpath(os.path.join(d, n), SRC)}: Version ohne bekannte Lücke', v and zahl(v.group(1)) >= mind, v and v.group(1))
    R('Test-Nachbildung kennt alle Windows-Befehle', bek <= stub, bek - stub)

async def seite(b, url, dateien=None):
    c = await b.new_context(viewport={'width': 1440, 'height': 900})
    d = {p.lower(): {'p': p, 'd': t} for p, t in (dateien or {}).items()}
    await c.route(lambda u: not u.startswith('http://127.0.0.1') and u.startswith('http'), lambda r: r.abort())   # nichts ins Internet
    await c.add_init_script(f'window.__VERSION__="0.0.0";window.__START_DATEIEN__={json.dumps(d)}'); await c.add_init_script(path=os.path.join(W, 'tests', 'tauri_stub.js'))
    g = await c.new_page(); g.fehler = []; g.on('pageerror', lambda e: g.fehler.append(str(e)[:200])); await g.goto(url)
    return g
async def warte(g, js, ms=9000):
    try: await g.wait_for_function(js, timeout=ms); return True
    except Exception: return False
GRUND = {K + '\\firma.json': '{}'}

async def module(b, U):
    print('Alle Seiten öffnen')
    g = await seite(b, U, GRUND); R('Start mit „Heute“ ohne Fehler', await warte(g, "tab==='heute'&&heute.loaded") and not g.fehler, g.fehler)
    for m in WAHL:
        g.fehler.clear(); await g.evaluate(f"seiteKlick('{MODULE[m]}')")
        ok = await warte(g, f"aktivModul==='{m}'&&IFR['{m}'].contentDocument.readyState==='complete'&&IFR['{m}'].contentDocument.body.innerText.length>80")
        await g.wait_for_timeout(400); R(f'{m} öffnet ohne Fehler', ok and not g.fehler, g.fehler)
    for t in ('werkzeuge', 'einst', 'heute'):
        g.fehler.clear(); await g.evaluate(f"seiteKlick('{t}')"); await g.wait_for_timeout(200); R(f'Seite „{t}“ ohne Fehler', not g.fehler, g.fehler)
    u = await g.evaluate('__UNBEKANNT__'); R('Keine unbekannten Windows-Befehle', not u, u)
    await g.context.close()

async def angebote(b, U):
    print('Angebote & Rechnungen')
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('projekte')")
    f = next(x for x in g.frames if '/angebote/' in x.url)
    t = await f.evaluate("""()=>{const p=(menge,ep,x)=>Object.assign({kind:'f',menge,ep},x);const T=(pos,x)=>{const t=totals(Object.assign({pos,iva:22,rabatt:0},x));return [t.netto,t.rab,t.basis,t.iva,t.brutto]};return {
      einfach:T([p(3,19.99),p(1,100)]), saetze:T([p(1,100),p(1,200,{iva:10})]), rabatt:T([p(2,50,{sk:10})],{rabatt:5}), option:T([p(1,100),p(1,999,{opt:true})]), rc:T([p(1,500)],{iva:'RC'}) }}""")
    soll = {'einfach': [159.97, 0, 159.97, 35.19, 195.16], 'saetze': [300, 0, 300, 42, 342], 'rabatt': [90, 4.5, 85.5, 18.81, 104.31], 'option': [100, 0, 100, 22, 122], 'rc': [500, 0, 500, 0, 500]}
    for k, n in {'einfach': 'Summe mit 22 % MwSt', 'saetze': 'Zwei MwSt-Sätze', 'rabatt': 'Zeilen- und Gesamtrabatt', 'option': 'Optionale Position zählt nicht', 'rc': 'Reverse Charge ohne MwSt'}.items(): R(n, t[k] == soll[k], f'{t[k]} statt {soll[k]}')
    # Datenkern verbinden, Beispieldaten anlegen, speichern, neu starten
    R('Datenkern-Vorschau erscheint', await warte(g, "/Datenkern verbinden/.test(IFR.angebote.contentDocument.body.innerText)")); await f.get_by_role('button', name='Verbinden').first.click(); await g.wait_for_timeout(800)
    n = await f.evaluate("()=>{S.items.forEach(i=>i.ek=12.5);S.lohn.forEach(l=>l.satz=40);demoDaten();save();return [S.docs.length,S.kunden.length]}"); await g.wait_for_timeout(1200)
    R('Belege und Kunden angelegt', n[0] > 0, n)
    x = await f.evaluate("""async()=>{const D=S.docs.filter(d=>d.typ==='RE');const E=[];Object.assign(S.settings,{piva:'01234567890',cf:'01234567890'});for(const d of D){try{await xmlExport(d.id)}catch(e){E.push(d.nr+': '+e)}await new Promise(r=>setTimeout(r,150));closeModal()}return {n:D.length,E,T:Object.fromEntries(D.map(d=>[d.nr,totals(d).brutto]))}}""")
    xml = await g.evaluate("Object.values(__DATEIEN__).filter(x=>/\\.xml$/i.test(x.p)).map(x=>x.d)"); xml = list(dict.fromkeys(xml))   # Ablage und Desktop: gleiche Datei nur einmal
    gut = 0; schlecht = []
    for s in xml:
        try:
            r = ET.fromstring(s.encode()); nr = r.findtext('.//DatiGeneraliDocumento/Numero'); br = float(r.findtext('.//ImportoTotaleDocumento'))
            su = sum(float(q.findtext('ImponibileImporto')) + float(q.findtext('Imposta')) for q in r.iter('DatiRiepilogo')); gut += 1
            if abs(br - su) > .02: schlecht.append(f'{nr}: {br} ≠ {su:.2f}')
        except Exception as e: schlecht.append(str(e))
    R(f'SDI-Dateien ({len(xml)} von {x["n"]} Rechnungen) gültig, Summen stimmen', len(xml) == x['n'] and not schlecht and not x['E'], [schlecht, x['E']])
    await g.wait_for_timeout(800); soll = await f.evaluate("[S.docs.length,S.kunden.length]"); await g.reload(); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('kunden')")
    f = next(x for x in g.frames if '/angebote/' in x.url); ist = await f.evaluate("[S.docs.length,S.kunden.length]"); R('Nach Neustart ist alles noch da', ist == soll, f'{ist} statt {soll}')
    R('Keine Fehler im Ablauf', not g.fehler, g.fehler); await g.context.close()

async def schutz(b, U):
    print('Schutz vor Datenverlust')
    for m, rel in {'pos': 'pos\\pos.json', 'elektroplan': 'elektroplan\\plaene.json', 'badplaner': 'badplaner\\plaene.json'}.items():
        if m not in WAHL: continue
        p = K + '\\' + rel; g = await seite(b, U, {**GRUND, p: '{"liste":[{"kaputt'}); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate(f"seiteKlick('{MODULE[m]}')")
        R(f'{m}: Hinweis bei beschädigter Datei', await warte(g, f"!!IFR['{m}'].contentDocument.getElementById('httSchutz')")); await g.wait_for_timeout(1500)
        R(f'{m}: beschädigte Datei wird nicht überschrieben', await g.evaluate("p=>__DATEIEN__[p.toLowerCase()].d", p) == '{"liste":[{"kaputt'); R(f'{m}: dabei kein Programmfehler', not g.fehler, g.fehler); await g.context.close()

async def dateien(b, U):
    print('PDF und Excel lesen')
    c = await b.new_context(); s = await c.new_page()
    await s.set_content('<h3>Lieferschein LS-4711</h3><p>Kabel FG16OR16 3G2,5 &nbsp; 100 m &nbsp; 1.234,50</p>'); pdf = base64.b64encode(await s.pdf()).decode()
    await s.set_content('<table style="width:100%;font:12px Arial"><tr><th>Datum</th><th>Beschreibung</th><th>Betrag</th></tr><tr><td>02.03.2026</td><td>Huber Anna RE-2026-001</td><td>1.220,00</td></tr></table>'); konto = base64.b64encode(await s.pdf()).decode()
    await s.add_script_tag(path=os.path.join(SRC, 'module', 'jahresbilanz', 'vendor', 'xlsx.full.min.js'))
    excel = await s.evaluate("()=>{const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([['Datum','Beschreibung','Betrag'],['02.03.2026','Huber Anna RE-2026-001',1220]]),'K');return [...new Uint8Array(XLSX.write(w,{type:'array',bookType:'xlsx'}))]}"); await c.close()
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); BUF = "const buf=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer;"
    if 'angebote' in WAHL:
        await g.evaluate("seiteKlick('projekte')"); f = next(x for x in g.frames if '/angebote/' in x.url)
        t = await f.evaluate("async p=>{" + BUF + "return await pdfText(buf(p))}", pdf); R('Angebote: PDF-Beleg wird gelesen', 'LS-4711' in t and '1.234,50' in t, t)
        t = await f.evaluate("async()=>{const X=await libLoad('xlsx.full.min.js','XLSX'),w=X.utils.book_new();X.utils.book_append_sheet(w,X.utils.aoa_to_sheet([['Artikel','EK'],['Dose',0.65],['Kabel',1234.5]]),'P');return await xlsxRows(X.write(w,{type:'array',bookType:'xlsx'}))}")
        R('Angebote: Excel-Preisliste wird gelesen', json.dumps(t).find('1234.5') > 0 and 'Dose' in json.dumps(t), t)
    if 'jahresbilanz' in WAHL:
        await g.evaluate("seiteKlick('jb')"); await warte(g, "IFR['jahresbilanz'].contentDocument.readyState==='complete'"); f = next(x for x in g.frames if '/jahresbilanz/' in x.url)
        js = "()=>document.querySelector('#bPrev').innerText+[...document.querySelectorAll('#bPrev input')].map(x=>x.value).join('|')"
        for art, name, daten in (('PDF-Kontoauszug', 'auszug.pdf', base64.b64decode(konto)), ('Excel-Kontoauszug', 'auszug.xlsx', bytes(excel))):
            await f.set_input_files('#bFile', {'name': name, 'mimeType': 'application/octet-stream', 'buffer': daten}); t = ''
            for _ in range(40):
                t = await f.evaluate(js)
                if name in t and 'Huber' in t: break
                await g.wait_for_timeout(150)
            R(f'Jahresbilanz: {art} wird gelesen', name in t and 'Huber' in t and '1.220,00' in t, t[:300])
    R('Dabei kein Programmfehler', not g.fehler, g.fehler); await g.context.close()

async def handy(b, U):
    print('Handy-Seite')
    c = await b.new_context(viewport={'width': 390, 'height': 844}); g = await c.new_page(); F = []; g.on('pageerror', lambda e: F.append(str(e)[:200]))
    await g.goto(U + 'module/angebote/index.html#handy'); await g.wait_for_timeout(600); t = await g.inner_text('body'); R('Handy-Seite öffnet ohne Fehler', 'Stunden' in t and not F, F); await c.close()

async def main():
    t0 = time.time(); aufbau()
    class H(http.server.SimpleHTTPRequestHandler):
        def log_message(s, *a): pass
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=SRC)); threading.Thread(target=srv.serve_forever, daemon=True).start(); U = f'http://127.0.0.1:{srv.server_port}/'
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=shutil.which('google-chrome') or None)
        await module(b, U)
        if 'angebote' in WAHL: await angebote(b, U); await handy(b, U)
        if {'angebote', 'jahresbilanz'} & set(WAHL): await dateien(b, U)
        await schutz(b, U); await b.close()
    f = ERG.count(False); print(f'\n{len(ERG)} Prüfungen, {f} Fehler, {time.time() - t0:.0f} s'); sys.exit(1 if f else 0)
asyncio.run(main())
