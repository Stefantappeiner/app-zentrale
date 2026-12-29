#!/usr/bin/env python3
"""Automatische Tests für HTT Büro. Aufruf:  python3 tests/test_buero.py [--schnell] [modul …]
Ohne Angabe laufen alle Module. Der Windows-Teil wird durch tauri_stub.js ersetzt, echte Daten werden nie berührt."""
import asyncio, base64, functools, http.server, json, os, re, shutil, subprocess, sys, threading, time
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
    doppelt = [m for m in MODULE if re.search(r"const HTT=\{|const NORM_REGELN=|updater\.check", lies(f'src/module/{m}/index.html'))]
    R('Gemeinsame Teile stehen nur einmal im Programm', not doppelt and 'const NORM_REGELN=' not in lies('src/index.html'), doppelt)
    R('Preislisten sind von den Sicherungen ausgenommen', lies('src/index.html').count("'sicherung', 'preislisten']") == 3)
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
    if 'stromlaufplan' in WAHL: R('Stromlaufplan: unberührter Beispielplan gilt nicht als geändert', not await next(x for x in g.frames if '/stromlaufplan/' in x.url).evaluate('isDirty()'))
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

async def ablauf(b, U):
    """Abläufe, die früher Fehler hatten (2.44): Gutschrift, Storno, Nummern, Regiestunden, Teilrechnung, Rückzahlung, Löschen, Kopie."""
    print('Zusammenhängende Abläufe')
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('projekte')"); f = next(x for x in g.frames if '/angebote/' in x.url)
    await warte(g, "/Datenkern verbinden/.test(IFR.angebote.contentDocument.body.innerText)"); await f.get_by_role('button', name='Verbinden').first.click(); await g.wait_for_timeout(900)
    await f.evaluate("""()=>{Object.assign(S.settings,{piva:'01234567890',cf:'01234567890',firma:'Test',strasse:'X 1',plz:'39012',ort:'Meran'});S.lohn.forEach(l=>l.satz=40);S.kunden.push({id:'k1',name:'Testkunde',strasse:'Weg 1',plz:'39012',ort:'Meran',prov:'BZ',land:'IT',cf:'RSSMRA80A01F205X',lang:'de'});
      window.mkT=(pos,x)=>{const d=Object.assign({id:uid(),typ:'AN',nr:nextNr('AN'),datum:today(),kundeId:'k1',lang:'de',status:'offen',iva:22,rabatt:0,betreff:'T',pos:pos.map(p=>Object.assign({id:uid(),kind:'f',e:'Stk',text:'Pos'},p)),textIds:[],log:[]},x);d.root=d.id;S.docs.push(d);return d};window.LD=()=>S.docs.at(-1);window.NR=()=>S.counters['RE'+today().slice(0,4)]}""")
    t = await f.evaluate("""async()=>{const a=mkT([{menge:1,ep:1000}]);convert(a.id,'AB');const ab=LD();convert(ab.id,'RE');const r=LD();closeModal();await xmlExport(r.id);await new Promise(x=>setTimeout(x,300));sdiSetzen(r.id,'hoch');r.mahn=[{s:1,d:today()}];
      const n=NR();gsModal(r.id);mkGS(r.id,'betrag');$('#gsB').value='99999';mkGS(r.id,'betrag');mkGS(r.id,'pos');const luecke=NR()-n;closeModal();gsModal(r.id);mkGS(r.id,'voll');const x=LD(),m=S.docs.length;closeModal();convert(ab.id,'RE');closeModal();const neu=LD();
      return [[x.sub,x.sdi,x.sdiXml,x.mahn,sdiStand(x)],luecke,x.nr,S.docs.length-m,neu.sub||'',totals(neu).brutto,finalOf(a.id).id===neu.id]}""")
    R('Gutschrift startet ohne SDI-Stand, XML und Mahnung der Rechnung', t[0] == ['GS', None, None, None, ''], t[0]); R('Abgewiesene Gutschrift verbraucht keine Nummer', t[1] == 0 and t[2].endswith('-002'), t[1:3]); R('Nach Storno ist eine neue Rechnung möglich', t[3:] == [1, '', 1220, True], t[3:])
    t = await f.evaluate("""()=>{const a=mkT([{menge:10,ep:100,sk:10}]);convert(a.id,'AB');const ab=LD();closeModal();teilModal(ab.id);document.querySelectorAll('.tq').forEach(x=>x.nextElementSibling.click());const s=pn($('#tqTot').textContent.replace(/[^0-9,.]/g,''));mkTeil(ab.id);return [s,LD().sub,totals(LD()).basis]}"""); R('Teilrechnung mit Zeilenrabatt', t == [900, 'TR', 900], t)
    t = await f.evaluate("""()=>{const a=mkT([{menge:1,ep:500}]);convert(a.id,'AB');const ab=LD();S.zeiten.push({id:'zt1',root:a.id,p:'p0',d:today(),h:3,l:'L1',t:'x'},{id:'zt2',root:a.id,p:'p0',d:today(),h:2,l:'L1',t:'y'});convert(ab.id,'RE');const r=LD();closeModal();const o=()=>stdOffen(a.id).length,E=[o()];
      editDoc(r.id);stdInRechnung();stdInRechnungOk();E.push(o());W=null;E.push(o());editDoc(r.id);stdInRechnung();stdInRechnungOk();saveDoc();E.push(o());editDoc(r.id);W.doc.pos=W.doc.pos.filter(p=>p.kind!=='l');saveDoc();E.push(o());return E}"""); R('Regiestunden: abgebrochen bleiben offen, gespeichert verrechnet, entfernt wieder offen', t == [2, 0, 2, 0, 2], t)
    t = await f.evaluate("""()=>{const a=mkT([{menge:1,ep:1000}]);convert(a.id,'RE');const r=LD();closeModal();r.zahl=[{d:today(),b:1220}];gsModal(r.id);$('#gsB').value='100';mkGS(r.id,'betrag');const x=LD(),v=rueckOffen(x);zahlModal(x.id);$('#rzB').value='500';rueckAdd(x.id);const zuviel=(x.zahl||[]).length;$('#rzB').value='122';rueckAdd(x.id);closeModal();const P=projects().find(p=>p.root===a.id);
      const F=finanzDaten().filter(e=>e.x.includes(x.nr));return [v,zuviel,rueckOffen(x),projStats(P).offen,F.map(e=>[e.n,e.r,e.brutto])]}"""); R('Rückzahlung einer Gutschrift: Projekt ausgeglichen, Jahresbilanz mit Minus', t == [122, 0, 0, 0, [[-100, '22', -122]]], t)
    t = await f.evaluate("""()=>{const it=S.items.find(i=>!i.aus),a=mkT([{kind:'i',ref:it.id,menge:5,ep:20,n:it.n}]);convert(a.id,'AB');const ab=LD();closeModal();const o='b:'+a.id,q=()=>bestand()[o+'|'+it.id]||0;bewAdd({ort:o,item:it.id,menge:6,ek:3,art:'zu'});convert(ab.id,'RE');ausbFertig(true);closeModal();const r=LD(),E=[q()];delDoc(r.id);DLG.yes();closeModal();E.push(q());
      const k=mkT([{menge:1,ep:1}],{status:'abgelehnt',grund:'x',statusDatum:'2026-01-01',nachgefasst:'2026-01-01'});k.log=[{t:'x',a:'alt'}];copyDoc(k.id);doCopy(k.id);const c=LD();W=null;closeModal();return [E,[c.status,c.grund,c.statusDatum,c.nachgefasst,c.log.length]]}"""); R('Rechnung löschen bringt das Material zurück', t[0] == [0, 6], t[0]); R('Kopie beginnt ohne Ablehnung und Verlauf', t[1] == ['offen', None, None, None, 1], t[1])
    t = await f.evaluate("""()=>{const r=S.docs.find(d=>d.sdi&&d.sdi.st==='hoch');VIEW='docs';W=null;editDoc(r.id);const v=VIEW,m=$('#mbody').innerText;DLG.yes();const n=VIEW;W=null;closeModal();return [v,/schon hochgeladen/.test(m),n]}"""); R('Hochgeladene Rechnung: Rückfrage vor dem Bearbeiten', t == ['docs', True, 'neu'], t)
    t = await f.evaluate("""()=>{S.wart.push({id:'w1',kundeId:'k1',root:'',ref:'PW01',baust:'',last:'',next:addDays(today(),-3),aktiv:true});S.waren.push({id:'wb',root:S.docs[0].root,d:today(),b:0,pruefen:true,t2:'x',lief:''});const Z=x=>heuteDaten().find(p=>p.text.includes(x)).ziel,E=[];
      const los=z=>{const {app,...r}=z;auftragAusfuehren(r);const e=seiteJetzt()+'|'+VIEW+'|'+!$('#modal').classList.contains('hidden');closeModal();return e};E.push(los(Z('Wartung fällig')),los(Z('vom Handy zu prüfen')),los({ziel:'umsatz'}),!!document.querySelector('#main svg'));return E}"""); R('„Heute“ führt zu Wartungen, Lieferschein und Umsatz', t[0].startswith('wartungen') and t[1].endswith('true') and t[2].startswith('umsatz') and t[3], t)
    t = await f.evaluate("""()=>{const a=mkT([{menge:1,ep:1}]);convert(a.id,'RE');const r=LD();closeModal();r.sub='GS';r.sdi={st:'hoch',d:today()};r.sdiXml='x';delete r.xml;S.zeiten.push({id:'zalt',root:a.id,p:'p0',d:today(),h:4,l:'L1',re:S.docs[0].id});delete S.fix44;fix44();return [r.sdi===undefined,r.sdiPruef,S.zeiten.find(z=>z.id==='zalt').re===undefined,heuteDaten().some(p=>p.text.includes(r.nr))]}"""); R('Alte Fehlstände werden einmalig bereinigt und gemeldet', t == [True, 1, True, True], t)
    R('Dabei kein Programmfehler', not g.fehler, g.fehler); await g.context.close()
    c = await b.new_context(timezone_id='Europe/Rome'); s = await c.new_page(); await s.clock.install(time='2026-12-31T23:30:00Z')
    for m, js in (('angebote', 'today()'), ('dico-manager', 'today()'), ('jahresbilanz', 'HTT.heute()')): await s.goto(U + f'module/{m}/index.html'); t = await s.evaluate("(()=>{try{return " + js + "}catch(e){return window.__jb.HTT.heute()}})()"); R(f'{m}: kurz nach Mitternacht gilt der neue Tag', t == '2027-01-01', t)
    await c.close()

async def elektro(b, U):
    print('Elektroplan ins Angebot')
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('ep')"); await g.wait_for_timeout(1200); q = next(x for x in g.frames if '/elektroplan/' in x.url)
    t = await q.evaluate("""()=>{const sym=[['L',3],['S',2],['W',2],['SD2',4],['TP',1],['TV',1],['SP',5],['LED',1],['UV',1],['KG',2],['EV',1],['D',1]].flatMap(([t,n])=>Array(n).fill({t}));const M=material({kreise:[],geschosse:[{sym}]});return Object.fromEntries(M.map(x=>[x.p||x.n,x.menge]))}""")
    R('Elektroplan nutzt die Pauschalen der Angebotsvorlage', t == {'PE10': 3, 'PE11': 4, 'Dimmer': 1, 'PE15': 8, 'PE16': 1, 'PE17': 1, 'PE20': 5, 'PE21': 1, 'PE23': 1, 'PE26': 1, 'PE27': 1}, t); await g.context.close()

async def eingebettet(b, U):
    print('Stromlaufplan in DiCo')
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('dico')"); await g.wait_for_timeout(2500); q = next(x for x in g.frames if '/dico-manager/' in x.url); await q.get_by_role('button', name='Verbinden').last.click(); await g.wait_for_timeout(1200)
    await q.evaluate("async()=>{const d=newDecl('a','el');S.decls.push(d);await DB.put('decls',d);await go('editor',{curId:d.id,tab:'allg'});await openSlp(d,'new')}"); ok = await warte(g, "!!IFR['dico-manager'].contentDocument.querySelector('#slpOverlay iframe')&&!IFR['dico-manager'].contentDocument.getElementById('slpWait')")
    e = next((x for x in g.frames if 'embed=1' in x.url), None); t = await e.evaluate("[EMBED,HTT.fs,state.kreise.length]") if e else None
    R('Stromlaufplan öffnet sich in DiCo', ok and t and t[0] and t[1] is None and not g.fehler, [ok, t, g.fehler])
    await e.evaluate("()=>{state.kreise.push(newKreis('licht',state.gruppen[0].id,1,'de'));saveState()}"); await g.wait_for_timeout(1500); n = await q.evaluate("(S.decls.at(-1).slp||{kreise:[]}).kreise.length"); R('Änderung am Plan kommt in der Erklärung an', n == 1, n); await g.context.close()

async def schutz(b, U):
    print('Schutz vor Datenverlust')
    for m, rel, inhalt in (('angebote', 'angebote\\daten.json', '{"docs":[],"kunden":[]}'), ('dico-manager', 'dico\\daten.json', '{"app":"dico-manager","stores":{"decls":{}}}')):
        if m not in WAHL: continue
        p = K + '\\' + rel; si = K + '\\sicherung\\taeglich\\2026-12-20\\' + rel
        for fall, d in (('beschädigt', {p: '{"docs":[{"kaputt'}), ('fehlt', {})):
            g = await seite(b, U, {**GRUND, si: inhalt, **d}); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate(f"seiteKlick('{MODULE[m]}')"); ok = await warte(g, f"!!IFR['{m}'].contentDocument.getElementById('httSchutz')"); await g.wait_for_timeout(2500)
            t = await g.evaluate("p=>(__DATEIEN__[p.toLowerCase()]||{}).d", p); a = await g.evaluate(f"!!IFR['{m}'].contentDocument.getElementById('httSchutz')&&!/Datenkern verbinden/.test(IFR['{m}'].contentDocument.body.innerText)")
            R(f'{m}: Datei {fall} – Hinweis, nichts wird überschrieben', ok and a and t == d.get(p) and not g.fehler, [ok, a, t, g.fehler])
            q = next(x for x in g.frames if f'/{m}/' in x.url); await q.click('#hsZ'); await g.wait_for_timeout(2500); t = await g.evaluate("p=>JSON.parse(__DATEIEN__[p.toLowerCase()].d)", p); R(f'{m}: Datei {fall} – Sicherung geladen', ('docs' in t or 'stores' in t) and not await g.evaluate(f"!!IFR['{m}'].contentDocument.getElementById('httSchutz')"), str(t)[:80]); await g.context.close()
    g = await seite(b, U, {**GRUND, K + '\\_heute\\angebote.json': '{"kaputt', K + '\\_status\\pos.json': '{"kaputt'}); R('„Heute“ öffnet trotz beschädigter Hilfsdateien', await warte(g, "tab==='heute'&&heute.loaded") and not g.fehler, g.fehler); await g.context.close()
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
    await s.add_script_tag(path=os.path.join(SRC, 'module', '_vendor', 'xlsx.full.min.js'))
    excel = await s.evaluate("()=>{const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([['Datum','Beschreibung','Betrag'],['02.03.2026','Huber Anna RE-2026-001',1220]]),'K');return [...new Uint8Array(XLSX.write(w,{type:'array',bookType:'xlsx'}))]}"); await c.close()
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); BUF = "const buf=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer;"
    if 'angebote' in WAHL:
        await g.evaluate("seiteKlick('projekte')"); f = next(x for x in g.frames if '/angebote/' in x.url)
        t = await f.evaluate("async p=>{" + BUF + "return await pdfText(buf(p))}", pdf); R('Angebote: PDF-Beleg wird gelesen', 'LS-4711' in t and '1.234,50' in t, t)
        t = await f.evaluate("async()=>{const X=await libLoad('../_vendor/xlsx.full.min.js','XLSX'),w=X.utils.book_new();X.utils.book_append_sheet(w,X.utils.aoa_to_sheet([['Artikel','EK'],['Dose',0.65],['Kabel',1234.5]]),'P');return await xlsxRows(X.write(w,{type:'array',bookType:'xlsx'}))}")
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

async def preislisten(b, U):
    """Preislisten, Materialliste und Lieferschein mit erfundenen Artikeln und Preisen."""
    print('Preislisten und Materialliste')
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('projekte')"); f = next(x for x in g.frames if '/angebote/' in x.url)
    await warte(g, "/Datenkern verbinden/.test(IFR.angebote.contentDocument.body.innerText)"); await f.get_by_role('button', name='Verbinden').first.click(); await g.wait_for_timeout(900)
    kopf = 'IDENTNUMMER;NUMMER2;BEZ_1_SP1;BEZ_2_SP1;EINHEIT_SP1;BEZ_1_SP2;BEZ_2_SP2;EINHEIT_SP2;HERSTELLER;LISTENPREIS;EKPREIS;Warengruppe;EAN_CODE;FESTPREIS;PREISEINHEIT\r\n'
    liste = lambda ek: (kopf + f'000111;T-1;Testrohr gr\u00fcn 20;;M;Tubo verde 20;;m;MUSTER;1.234,50;{ek};;;;1\r\n000222;T-2;Testbogen 20;;STK;Curva 20;;pz;MUSTER;4;200;;;;100\r\n000333;T-3;Ohne Preis;;STK;x;;pz;MUSTER;0;0;;;;1\r\n').encode('cp1252')
    async def lies(ek):
        await f.evaluate("plDatei()"); await f.set_input_files('#fileIn', {'name': 'Musterhandel_Preisliste.csv', 'mimeType': 'text/csv', 'buffer': liste(ek)}); await f.wait_for_selector('#plGo'); await f.click('#plGo'); await g.wait_for_timeout(500)
    await lies('2,50'); t = await f.evaluate("[S.preisl[0].name,S.preisl[0].n]"); R('Preisliste eingelesen, Artikel ohne Preis ausgelassen', t == ['Musterhandel', 2], t)
    n0 = await f.evaluate("S.items.length"); R('Preisliste füllt den Katalog nicht', not await f.evaluate("S.items.some(i=>/^Test/.test(i.n.de))"))
    t = await f.evaluate("async()=>{plSuche();PLS.q='gruen testrohr';await plFinden();const a=[PLS.n,PLS.R[0]];PLS.q='testbogen';await plFinden();return [...a,PLS.R[0].ek]}")
    if t: R('Suche findet Artikel mit Umlaut, Einheit und Preis stimmen', t[0] == 1 and t[1]['de'] == 'Testrohr grün 20' and t[1]['e'] == 'm' and t[1]['ek'] == 2.5 and t[2] == 2, t)
    t = await f.evaluate("async()=>{PLS.q='testrohr';await plFinden();plNehmen(0);plNehmen(0);closeModal();return [S.items.length,S.items.at(-1).id,S.items.at(-1).ek]}"); R('Ausgewählter Artikel kommt genau einmal in den Katalog', t == [n0 + 1, 'K0001', 2.5], t)
    await f.evaluate("()=>{IM={docs:[{src:'pdf',file:'ls.pdf',liefId:S.preisl[0].id,nr:'1',d:today(),art:'ls',lines:[{t:'Rohr',code:'111',q:3,e:'m',ep:0,mat:true},{t:'Bogen',code:'T-2',q:5,e:'Stk',ep:1.9,mat:true}]}],i:0};impDraw()}"); await g.wait_for_timeout(500)
    t = await f.evaluate("()=>{impBuchen();closeModal();return [S.items.length,S.items.at(-1).ek,S.bew.slice(-2).map(b=>[b.item,b.menge,b.ek])]}"); R('Lieferschein ordnet Bekanntes zu und legt Neues an', t == [n0 + 2, 1.9, [['K0001', 3, 2.5], ['K0002', 5, 1.9]]], t)
    await lies('2,80'); R('Neue Liste zeigt geänderten Katalogpreis', await f.evaluate("!!PLD&&PLD.some(x=>x.id==='K0001'&&x.alt===2.5&&x.neu===2.8)")); await f.evaluate("plPreisUeb()"); R('Neuer Preis übernommen', await f.evaluate("itemById('K0001').ek") == 2.8)
    t = await f.evaluate("""async()=>{const X=await libLoad('../_vendor/xlsx.full.min.js','XLSX'),w=X.utils.book_new(),B=(n,r)=>X.utils.book_append_sheet(w,X.utils.aoa_to_sheet(r),n);
      B('Artikel',[['Artikelnr','Bereich','Bezeichnung DE','Bezeichnung IT','Einheit','EK-Preis €','Lieferant','Lieferanten-Art.-Nr.'],['TX1','Sanitär','Testkasten','Cassetta','Stk',80,'Musterhandel','000999']]);
      B('Preise vorhandene Artikel',[['Artikelnr','Neuer EK-Preis €'],['E01',0.77]]);B('Material je Pauschale',[['Pauschale','Artikelnr','Menge'],['PS15','TX1',1],['PS15','E01',2],['GIBTSNICHT','TX1',1]]);
      const p=pById('PS15');p.fp=70;const vor=pText(p,'de');const wb=X.read(X.write(w,{type:'array',bookType:'xlsx'}),{type:'array'});mlVor(n=>wb.Sheets[n]?X.utils.sheet_to_json(wb.Sheets[n],{defval:''}):[]);mlDraw();
      const st=[MLI.P[0].id,fpStufe(70,mlMat(MLI.P[0])),MLI.fehlt.join()];mlUeb();const q=pById('PS15');return {st,fp:q.fp,ek:r2(pCalc(q).matEk),text:pText(q,'de')===vor,e01:itemById('E01').ek}}""")
    R('Materialliste: Festpreis unter Einkauf wird gemeldet', t['st'] == ['PS15', 'rot', 'GIBTSNICHT'], t); R('Materialliste: Material zugeordnet, Festpreis bleibt', t['fp'] == 70 and t['ek'] == 81.54 and t['e01'] == .77, t); R('Material erscheint nicht im Angebotstext', t['text'], t)
    R('Dabei kein Programmfehler', not g.fehler, g.fehler); await g.context.close()

async def smarthome(b, U):
    """Smarthome-Auswahl der Elektro-Vorlage, Umstellung alter Vorlagen und Einlesen neuer Pauschalen (erfundene Preise)."""
    print('Smarthome')
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('projekte')"); f = next(x for x in g.frames if '/angebote/' in x.url)
    await warte(g, "/Datenkern verbinden/.test(IFR.angebote.contentDocument.body.innerText)"); await f.get_by_role('button', name='Verbinden').first.click(); await g.wait_for_timeout(900)
    zl = "const z=a=>Object.fromEntries(vaZeilen(gwV('elektro'),{B:20,D:9,G:7,...a}).filter(y=>typeof y!=='string'&&/^(PE1[1-9]|SH)/.test(y[0])).map(y=>[y[0],y[1]]));"
    t = await f.evaluate("()=>{" + zl + "return [z({}),z({L:'Funk',S:3,U:'Ja'}),z({L:'KNX'})]}")
    R('Ohne Smarthome bleibt die Vorlage wie bisher', t[0].get('PE11') == 20 and t[0].get('PE18') == 7 and not [k for k in t[0] if k.startswith('SH') or k in ('PE12', 'PE14', 'PE19')], t[0])
    R('Funk: Aufpreise, Zentrale und Thermostate', [t[1].get(k) for k in ('PE11', 'PE12', 'SH02', 'PE14', 'PE19', 'SH01', 'SH04', 'PE18', 'SH07')] == [20, 17, 3, 9, 7, 1, 1, None, None], t[1])
    R('KNX: Aktoren und Zuleitungen gerechnet', [t[2].get(k) for k in ('SH07', 'SH08', 'SH09', 'SH10', 'SH11', 'SH12', 'SH13', 'SH14', 'PE11', 'PE13', 'PE12')] == [1, 2, 2, 2, 15, 20, 9, 7, None, None, None], t[2])
    t = await f.evaluate("""()=>{const v=gwV('elektro'),alt={fr:v.fr.filter(x=>!x.w).map(x=>x.k==='L'?{k:'L',l:'Smarthome (Aufpreis je Schalter)',t:'j',o:[],d:'Nein'}:{...x}),l:[['PE11','=B'],['PE12','=B','L=Ja'],['PE18','=G+1','H=Nein'],['PE19','=G','H=Ja'],['PE35','=S','L=Ja'],['PE20','=I']]};
      alt.fr.push({k:'S',l:'Eigene Frage',t:'n',o:[],d:4});const ok=shVorlage(alt),n=a=>vaZeilen(alt,{B:5,G:2,I:0,...a}).map(x=>x.join('×')).join(' ');return [ok,n({}),n({L:'Funk'}),new Set(alt.fr.map(x=>x.k)).size===alt.fr.length,shVorlage(alt)]}""")
    R('Alte Vorlage umgestellt, eigene Fragen und Mengen bleiben', t[0] and t[1] == 'PE11×5 PE18×3' and t[2] == 'PE11×5 PE12×5 PE19×2 SH01×1 PE35×4' and t[3] and not t[4], t)
    t = await f.evaluate("(()=>{const p=mkP('SH07',1);return [p.ep,p.warn,/64/.test(shHinweis([['SH01',1],['PE12',65]])),/64/.test(shHinweis([['SH01',1],['PE12',64]]))]})()"); R('Ohne Material fehlt der Preis, Warnung über 64 Funkgeräte', t == [0, True, True, False], t)
    t = await f.evaluate("""()=>{S.settings.aufschlag=10;S.lohn.forEach(l=>l.satz=l.id==='L4'?60:40);const X={'Artikel':[{'Artikelnr':'TA1','Bereich':'Elektro','Bezeichnung DE':'Alt','Einheit':'Stk','EK-Preis €':10},{'Artikelnr':'TA2','Bereich':'Elektro','Bezeichnung DE':'Neu','Einheit':'Stk','EK-Preis €':50}],
      'Material je Pauschale':[['PE12','A','TA2',1],['PE12','A','TA1',-1],['SH07','B','TA2',2],['ZZ01','Ganz neu','TA2',1]].map(z=>({'Pauschale':z[0],'Bezeichnung der Pauschale':z[1],'Artikelnr':z[2],'Menge':z[3]})),
      'Smarthome Pauschalen':[{'Pauschale':'SH07','Montage Std':1,'Programmierung Std':2},{'Pauschale':'ZZ01','Montage Std':.5,'Programmierung Std':0}]};
      mlVor(n=>X[n]||[]);mlDraw();const neu=Object.keys(MLI.NP);mlUeb();const d={pos:[{kind:'p',ref:'PE12',menge:3}]};return [neu.join(),pCalc(pById('PE12')).matEk,pCalc(pById('SH07')).preis,pCalc(pById('ZZ01')).preis,lsMaterial(d),pText(pById('SH07'),'it').slice(0,8)]}""")
    R('Materialliste: Abzug, Stunden und neue Pauschale übernommen', t[:4] == ['ZZ01', 40, 270, 75] and t[4] == [{'k': 'TA2', 'q': 3}] and t[5] == 'Compresi', t)
    R('Dabei kein Programmfehler', not g.fehler, g.fehler); await g.context.close()

async def loxone(b, U):
    """Loxone in der Elektro-Vorlage und Vergleich mit KNX (erfundene Preise)."""
    print('Loxone')
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('projekte')"); f = next(x for x in g.frames if '/angebote/' in x.url)
    await warte(g, "/Datenkern verbinden/.test(IFR.angebote.contentDocument.body.innerText)"); await f.get_by_role('button', name='Verbinden').first.click(); await g.wait_for_timeout(900)
    w = "{A:60,B:20,D:10,G:7,T:3,W:4,AB:5,AC:'Ja',AD:8,AE:6,L:'Loxone'}"
    t = await f.evaluate("()=>Object.fromEntries(vaZeilen(gwV('elektro')," + w + ").filter(y=>typeof y!=='string'&&/^(PE1[1-9]|SH|LX)/.test(y[0])).map(y=>[y[0],y[1]]))")
    R('Loxone: Mengen, Erweiterung und Audioserver gerechnet', [t.get(k) for k in ('LX01', 'LX02', 'LX03', 'LX04', 'LX05', 'LX06', 'LX07', 'LX08', 'LX10', 'LX11', 'LX13', 'LX15', 'LX21', 'PE11', 'PE13', 'PE18', 'SH07')] == [1, 1, 15, 60, 10, 7, 4, 5, 1, 8, 6, 1, 2, None, None, None, None], t)
    t = await f.evaluate("""()=>{const V=shV=>{const v={fr:GW_STD.elektro().fr,l:GW_STD.elektro().l};v.l.push(['PE35',2]);return v},v=V(),a=lxVorlage(v),b=lxVorlage(v),q=v.fr.find(x=>x.k==='L');const z=L=>vaZeilen(v,{B:4,D:2,G:1,L}).filter(y=>/^(PE1[13]|PE35)/.test(y[0])).map(y=>y.join('×')).join(' ');return [a,b,q.o.join(),new Set(v.fr.map(x=>x.k)).size===v.fr.length,z('keines'),z('KNX'),z('Loxone')]}""")
    R('Bestehende Vorlage um Loxone ergänzt, nur einmal', t == [True, False, 'keines,Funk,KNX,Loxone', True, 'PE11×4 PE13×2 PE35×2', 'PE35×2', 'PE35×2'], t)
    t = await f.evaluate("""()=>{S.pausch.forEach(p=>{if(/^(SH|LX)/.test(p.id)||p.id==='PE20')p.fp=p.id==='SH07'?1000:p.id==='LX01'?1500:p.id==='PE20'?5:10});const D=vglRechne(gwV('elektro'),{A:3,B:16,D:8,G:6,X:4,AB:2,V:1});const k=n=>(D.R.find(z=>z.t===n)||{});return [k('Zentrale und Programmierung').ks,k('Zentrale und Programmierung').xs,k('Licht mit Leuchten').ks,k('Licht mit Leuchten').xs,k('Bedienung per App').ks,D.knx,D.lox,D.plus,D.fehlt,k('Rauchmelder').beide]}""")
    R('Vergleich KNX und Loxone mit gleichen Angaben', t == [1000, 1500, 185, 30, 10, 1000 + 185 + 40 + 90 + 70 + 10, 1500 + 40 + 30 + 80 + 60, 30, False, False], t)
    await g.get_by_text('Neues Angebot').first.click(); await g.wait_for_timeout(700)
    t = await f.evaluate("()=>{W.gewerke=['elektro'];W.step=3;W.ans={};W.ansMan={};gwSetze('elektro','L','KNX');vglModal('elektro');const a=/Summe, was beide haben/.test($('#modal').textContent);vglNimm('elektro','Loxone');return [a,ans('elektro').L]}"); R('Vergleichsfenster öffnet, Auswahl wird übernommen', t == [True, 'Loxone'], t)
    R('Dabei kein Programmfehler', not g.fehler, g.fehler); await g.context.close()

async def lieferangebote(b, U):
    """Lieferantenangebote lesen (erfundene Seiten in drei Bauarten), in Katalog/Pauschale und Badplaner übernehmen."""
    print('Lieferantenangebote')
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('projekte')"); f = next(x for x in g.frames if '/angebote/' in x.url)
    await warte(g, "/Datenkern verbinden/.test(IFR.angebote.contentDocument.body.innerText)"); await f.get_by_role('button', name='Verbinden').first.click(); await g.wait_for_timeout(900); await f.evaluate("laLib()")
    bau = """const Z=(y,...t)=>({y,t:t.map(([x,s,h])=>({x,y,w:s.length*4,h:h||9,s}))}),K=y=>Z(y,[45,'Art. Nr.'],[140,'Beschreibung'],[325,'Menge'],[385,'Einzelpreis'],[498,'Betrag']);
      const A=HTT_ANG.auswerten([[Z(720,[40,'Muster GmbH']),Z(710,[40,'Nr. 7/2026 vom 01.02.2026']),K(630),
        Z(605,[140,'Wärmepumpe Muster']),Z(600,[45,'WP-1000'],[329,'1,00'],[353,'Stk.'],[387,'1.000,00'],[442,'30'],[469,'5'],[498,'665,00'],[546,'22']),Z(595,[140,'10-12 kW']),Z(584,[140,'Gewicht 50 kg',7]),
        Z(560,[45,'SP-200'],[140,'Speicher'],[329,'2,00'],[353,'Stk.'],[387,'100,00'],[442,'30'],[469,'5'],[498,'133,00'],[546,'22']),Z(540,[45,'IBN'],[140,'Inbetriebnahme'],[329,'1,00'],[353,'Stk.'],[387,'50,00'],[498,'50,00'],[546,'22']),
        Z(520,[325,'Grundlage'],[498,'848,00 €']),Z(500,[45,'Gültigkeit: 30 Tage'])]]);
      const B=HTT_ANG.auswerten([[Z(700,[40,'Datum'],[90,'05.03.2026']),Z(690,[40,'02/2026/123-1']),Z(630,[28,'Pos.'],[65,'Kodex'],[116,'Beschreibung'],[420,'Menge'],[462,'Einzelpreis'],[519,'Gesamtpreis']),
        Z(600,[28,'1.1'],[65,'000111222'],[116,'WC Muster, Farbe weiß,'],[434,'1'],[466,'200,00'],[529,'200,00']),Z(590,[116,'Material Keramik']),Z(570,[28,'1.2'],[65,'000111333'],[116,'Waschtischmischer X, mit Ablaufgarnitur'],[434,'2'],[466,'50,00'],[529,'100,00']),
        Z(550,[28,'1.3'],[116,'ALTERNATIVE']),Z(530,[28,'1.4'],[65,'000111444'],[116,'WC Luxus'],[434,'1'],[466,'900,00']),Z(500,[116,'Gesamtbetrag ohne MwSt.'],[519,'300,00']),Z(480,[40,'Beispiel AG'])]]);"""
    t = await f.evaluate("()=>{" + bau + "return [A.lief,A.nr,A.bis,A.summe,A.summeOk,A.pos.map(p=>[p.nr,p.t,p.q,p.ek,p.art]),B.nr,B.summe,B.summeOk,B.pos.map(p=>[p.t,p.var,p.bad])]}")
    R('Angebot mit Rabattspalten gelesen, Summe stimmt', t[:5] == ['Muster GmbH', '7/2026', '2026-03-03', 848, True] and t[5] == [['WP-1000', 'Wärmepumpe Muster 10-12 kW', 1, 665, 'm'], ['SP-200', 'Speicher', 2, 66.5, 'm'], ['IBN', 'Inbetriebnahme', 1, 50, 'd']], t[:6])
    R('Angebot mit Listenpreisen: Varianten und Badteile erkannt', t[6:9] == ['02/2026/123-1', 300, True] and t[9] == [['WC Muster, Farbe weiß, Material Keramik', False, 'wc'], ['Waschtischmischer X, mit Ablaufgarnitur', False, 'wt'], ['WC Luxus', True, 'wc']], t[6:])
    t = await f.evaluate("()=>{" + bau + "HTT_ANG.preise(B,new Map([['111222',{lp:200,ek:150}]]));return [B.pos.map(p=>[p.src,p.ek]),B.schaetz]}"); R('Ohne Rabatt gilt die Preisliste, sonst wird nach dem Rabatt gefragt', t == [[['liste', 150], ['offen', 37.5], ['offen', 675]], 25], t)
    t = await f.evaluate("async()=>{" + bau + "S.settings.aufschlag=10;const p=pById('PH08'),h=pById('PH09');p.fp=500;h.fp=1000;S.items.push({id:'TB1',g:'heizung',n:{de:'Boiler alt',it:'',en:''},e:'Stk',ek:90},{id:'TB2',g:'heizung',n:{de:'Pumpengruppe alt',it:'',en:''},e:'Stk',ek:30});h.c=[['TB1',1],['TB2',1]];A.pos[1].t=A.pos[1].n='Frischwasserstation';await laVor(A,'a.pdf');const st=[LA.pos.map(x=>x.pz).slice(0,2).join(),LA.pos.filter(x=>x.on).length,laBis(LA.bis),laAlt('PH09').map(a=>a.beh),laFehlt().join()];laDraw();const rot=/unter Einkauf/.test($('#modal').textContent)&&/Abgelaufen/.test($('#modal').textContent);laUeb();const n=S.items.length,ek=pCalc(p).matEk;await laVor(HTT_ANG.auswerten([]).pos.length?A:A,'a.pdf');const wieder=LA.pos.filter(x=>x.ziel).length;laUeb();return [st,rot,r2(ek),r2(pCalc(h).matEk),h.c.length,p.fp,p.cInt,wieder,S.items.length===n,!!laAbgelaufen([{kind:'p',ref:'PH08'}])]}")
    R('Angebot in Wärmepumpe und Heizraum geteilt, Boiler ersetzt, nichts doppelt', t == [['PH08,PH09', 2, True, [False, True], 'Speicher,Zirkulation,Wasserverteiler'], True, 665, 163, 2, 500, True, 2, True, True], t)
    t = await f.evaluate("async()=>{" + bau + "A.pos[1].t=A.pos[1].n='Frischwasserstation';S.items.push({id:'TB3',g:'heizung',n:{de:'Zirkulationspumpe X',it:'',en:''},e:'Stk',ek:40});await laVor(A,'a.pdf');laDraw();const setze=(n,m,e)=>{$('#lpNPH09').value=n;laPlusTipp('PH09');$('#lpMPH09').value=m;if(e)$('#lpEPH09').value=e;laPlus('PH09')},v=laMat('PH09');setze('zirkulationspumpe x','2');setze('Wasserverteiler frei','1','55,5');setze('Ohne Preis','1');const st=[r2(laMat('PH09')-v),laFehlt().join()];laUeb();const h=pById('PH09');return [st,h.c.find(x=>x[0]==='TB3')[1],S.items.at(-1).n.de,S.items.at(-1).ek,h.c.some(x=>x[0]===S.items.at(-1).id)]}")
    R('Beim Einlesen weitere Artikel ergänzt (Katalog und frei)', t == [[135.5, 'Speicher'], 2, 'Wasserverteiler frei', 55.5, True], t)
    t = await f.evaluate("""()=>{S.lohn.forEach(l=>l.satz=40);itemById('S01').ek=100;const pa=pById('PS01');delete pa.fp;const std=pCalc(pa).preis,a=(ek)=>({nr:'1',t:'WC Muster',q:1,ek,lief:'B',ang:'1',bis:'2020-01-01'});
      const mat=ek=>({nr:'BP-1',rev:1,datum:'2026-01-01',material:[{k:'wc',p:'PS01',n:'WC',menge:1,e:'Stk',art:[a(ek)]},{k:'spiegel',p:'',n:'Spiegel',menge:1,e:'Stk',art:[a(50)],std:.5},{k:'wm',p:'',n:'Anschluss',menge:1,e:'Stk'}]});
      S.pnr=S.pnr||{};S.pnr.x1='P-1';S.kern.bad={'P-1':mat(300)};W={open:{},doc:{id:'x1',typ:'AN',lang:'de',pos:[]}};const R0=render;render=()=>{};badEinfuegen();const g=()=>W.doc.pos.filter(p=>p.kind!=='t').map(p=>p.ep),e1=g();W.doc.pos.find(p=>p.text==='Anschluss').ep=77;W.doc.pos.find(p=>p.ref==='PS01').ep=999;badEinfuegen();const e2=g();S.kern.bad={'P-1':mat(400)};badEinfuegen();const e3=g();render=R0;W=null;return [r2(e1[0]-std),e1[1],e1[2],e2,r2(e3[0]-std),e3[2]]}""")
    R('Bad: gewählter Artikel ersetzt den Standard, eigene Preise bleiben', t[0] == 220 and t[1] == 75 and t[2] == 0 and t[3] == [999, 75, 77] and t[4] == 330 and t[5] == 77, t)
    await g.evaluate("seiteKlick('bp')"); await warte(g, "IFR.badplaner&&IFR.badplaner.contentWindow.eval('typeof D')==='object'"); await g.wait_for_timeout(600); q = next(x for x in g.frames if '/badplaner/' in x.url)
    t = await q.evaluate("""()=>{P=neuerPlan('');const o=objNeu('dusche');o.eben=false;P.obj.push(o,objNeu('wc'));P.la=[{id:'a',t:'Tasse',nr:'1',q:1,ek:100,k:'dusche',on:true},{id:'b',t:'Tasse 2',nr:'2',q:1,ek:120,k:'dusche',on:false},{id:'c',t:'Halter',nr:'3',q:2,ek:5,k:'zub',on:true}];const m=()=>material(P).map(r=>[r.k,(r.art||[]).map(a=>a.t).join()]);const v=m();LT={k:'duschtasse',id:'a',q:'',R:[]};laTVar('b');return [v,m()]}""")
    R('Badplaner: Artikel beim richtigen Objekt, Tauschen klappt', t == [[['wc', ''], ['duschtasse', 'Tasse'], ['zub', 'Halter']], [['wc', ''], ['duschtasse', 'Tasse 2'], ['zub', 'Halter']]], t)
    R('Dabei kein Programmfehler', not g.fehler, g.fehler); await g.context.close()

async def werkzeug(b, U):
    print('Werkzeugliste')
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('lager')"); f = next(x for x in g.frames if '/angebote/' in x.url)
    await warte(g, "/Datenkern verbinden/.test(IFR.angebote.contentDocument.body.innerText)"); await f.get_by_role('button', name='Verbinden').first.click(); await g.wait_for_timeout(900); await f.evaluate("LTAB='wz';go('lager')")
    # Excel-Datei wie aus der Tabelle: Titelzeilen, Kopfzeile, Datum als Zahl oder Text, führende Nullen, Zahl als Belegnummer
    roh = await f.evaluate("""async()=>{const X=await libLoad('../_vendor/xlsx.full.min.js','XLSX'),wb=X.utils.book_new(),H=['Gruppe','Bezeichnung','Menge','Vorhanden','Standort','Gekauft am','Lieferant','Einkauf netto gesamt','Artikelnummer','Beleg','Hinweis','Seriennummer'];
      const A=(n,r)=>X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet(r),n);A('Maschinen',[['Titel'],['Artikel in der Liste',2],H,['Maschinen','Bohrhammer A',1,'','',45259,'L1',100.5,'x','07',null,'1883'],['Maschinen','Säge B',1,'Defekt','Halle','2024 und 2025','L2','','y',1894,'','']]);
      A('Handwerkzeug',[['Titel'],H,['Zangen','Zange C',3,'','',45000,'L1',12,'z','9','','']]);A('Nur geliehen',[['Leihwerkzeug'],['Gerät','Datum','Lieferant','Leihgebühr netto','Beleg'],['Presse D',45000,'L3',10,'2187']]);return X.write(wb,{type:'base64',bookType:'xlsx'})}""")
    async def ein():
        async with g.expect_file_chooser() as c: await f.evaluate('wzDatei()')
        await (await c.value).set_files({'name': 'Liste.xlsx', 'mimeType': 'application/octet-stream', 'buffer': base64.b64decode(roh)}); return await warte(g, "/Werkzeugliste einlesen/.test(IFR.angebote.contentDocument.querySelector('#mtitle').textContent)")
    ok = await ein(); t = await f.evaluate("()=>{wzUebernehmen();return S.werkzeug.map(x=>[x.art,x.n,x.menge,x.vorh,x.d,x.ek,x.beleg])}")
    R('Excel-Liste eingelesen', ok and t == [['m', 'Bohrhammer A', 1, '', '2023-11-29', 100.5, '07'], ['m', 'Säge B', 1, 'Defekt', '2024 und 2025', None, '1894'], ['h', 'Zange C', 3, '', '2023-03-15', 12, '9'], ['l', 'Presse D', 1, '', '2023-03-15', 10, '2187']], t)
    await f.evaluate("()=>{const x=S.werkzeug[0];wzForm(x.id);$('#wz_ort').value='Ford';$('#wz_vorh').value='Ja';wzSave(x.id);S.werkzeug[1].vorh='Ja'}"); await ein(); t = await f.evaluate("()=>{const n=WZI.filter(r=>!r.alt||r.F.length).length;closeModal();return [n,S.werkzeug.length,S.werkzeug[0].ort,S.werkzeug[0].d,S.werkzeug[0].gepr===today(),S.werkzeug[1].vorh]}")
    R('Zweites Einlesen verdoppelt und überschreibt nichts', t == [0, 4, 'Ford', '2023-11-29', True, 'Ja'], t)
    t = await f.evaluate("()=>{const v=(S.bew||[]).length;wzSetzen(S.werkzeug[2].id,'Verliehen');const m=!$('#modal').classList.contains('hidden');closeModal();WZF.art='h';render();return [m,v,(S.bew||[]).length,/Verliehen/.test($('#main').innerText)]}"); R('Verliehen fragt nach dem Namen, Lagerbestand bleibt unberührt', t[0] and t[1] == t[2] and t[3], t)
    await f.evaluate('wzExport()'); await g.wait_for_timeout(500); d = await g.evaluate("Object.values(__DATEIEN__).filter(x=>/Werkzeugliste .*\\.xlsx$/.test(x.p)).map(x=>[x.p,x.d.slice(0,4)])"); R('Export als Excel liegt auf dem Desktop', len(d) == 1 and 'Desktop' in d[0][0] and d[0][1] == 'UEsD', d)
    R('Dabei kein Programmfehler', not g.fehler, g.fehler); await g.context.close()

async def handy(b, U):
    print('Handy-Seite')
    c = await b.new_context(viewport={'width': 390, 'height': 844}); g = await c.new_page(); F = []; g.on('pageerror', lambda e: F.append(str(e)[:200]))
    # genau so zusammenstellen, wie es .github/workflows/handy.yml für die echte Handy-Seite macht
    y = lies('.github/workflows/handy.yml'); bef = re.search(r'- run: \|\n((?:          .*\n)+)', y).group(1); z = os.path.join(SRC, '_seite'); shutil.rmtree(z, ignore_errors=True)
    subprocess.run(['bash', '-ec', bef.replace('_seite', 'src/_seite')], cwd=W, check=True); g.on('requestfailed', lambda r: F.append('fehlt: ' + r.url)); g.on('response', lambda r: F.append('fehlt: ' + r.url) if r.status >= 400 and 'favicon' not in r.url else None)
    await g.goto(U + '_seite/handy.html#handy'); await g.wait_for_timeout(600); t = await g.inner_text('body'); R('Handy-Seite öffnet ohne Fehler', 'Stunden' in t and not F, F); await c.close(); shutil.rmtree(z, ignore_errors=True)

async def main():
    t0 = time.time(); aufbau()
    class H(http.server.SimpleHTTPRequestHandler):
        def log_message(s, *a): pass
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=SRC)); threading.Thread(target=srv.serve_forever, daemon=True).start(); U = f'http://127.0.0.1:{srv.server_port}/'
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=shutil.which('google-chrome') or None)
        await module(b, U)
        if 'angebote' in WAHL: await angebote(b, U); await preislisten(b, U); await smarthome(b, U); await loxone(b, U); await lieferangebote(b, U); await ablauf(b, U); await werkzeug(b, U); await handy(b, U)
        if {'angebote', 'elektroplan'} & set(WAHL): await elektro(b, U)
        if {'angebote', 'jahresbilanz'} & set(WAHL): await dateien(b, U)
        if 'dico-manager' in WAHL: await eingebettet(b, U)
        await schutz(b, U); await b.close()
    f = ERG.count(False); print(f'\n{len(ERG)} Prüfungen, {f} Fehler, {time.time() - t0:.0f} s'); sys.exit(1 if f else 0)
asyncio.run(main())
