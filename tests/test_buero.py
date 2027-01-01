#!/usr/bin/env python3
"""Automatische Tests für HTT Büro. Aufruf:  python3 tests/test_buero.py [--schnell] [modul …]
Ohne Angabe laufen alle Module. Der Windows-Teil wird durch tauri_stub.js ersetzt, echte Daten werden nie berührt."""
import asyncio, base64, functools, http.server, json, os, re, shutil, subprocess, sys, threading, time
import xml.etree.ElementTree as ET
from playwright.async_api import async_playwright

W = os.path.abspath(os.path.join(os.path.dirname(__file__), '..')); SRC = os.path.join(W, 'src')
K = 'C:\\Users\\Test\\Documents\\HTT-Daten'
MODULE = {'angebote': 'projekte', 'dico-manager': 'dico', 'hydraulikschema': 'hs', 'stromlaufplan': 'slp', 'badplaner': 'bp', 'dachplaner': 'dp', 'elektroplan': 'ep', 'pos': 'pos', 'jahresbilanz': 'jb'}
WAHL = [a for a in sys.argv[1:] if a in MODULE] or ([] if {'schliessen', 'projektordner'} & set(sys.argv[1:]) else list(MODULE))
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
    R('Preislisten sind von den Sicherungen ausgenommen', lies('src/index.html').count("'sicherung', 'preislisten'") == 3)
    bek = set(re.findall(r'(?:modul::)?(\w+)', re.search(r'generate_handler!\[(.*?)\]', lies('src-tauri/src/lib.rs'), re.S).group(1))) - {'modul'}
    stub = set(re.findall(r'\b(\w+): (?:a|\(\)) =>', lies('tests/tauri_stub.js')))
    a = lies('src/module/angebote/index.html'); teil = re.search(r'const RAW_ITEMS=\[.*?\n\];', a, re.S).group(0) + re.search(r'const DEF_LOHN=.*?\n\];', a, re.S).group(0)
    R('Keine eigenen Preise im öffentlichen Code', not re.search(r'(,|satz:)(?!0\b)\d+(\.\d+)?[\]}],?\n', teil) and "aufschlag:0," in a)
    zahl = lambda v: tuple(int(x) for x in v.split('.'))
    for d, n, mind in [(d, n, m) for d, _, F in os.walk(SRC) for n in F for m in ([(4, 2, 67)] if re.match(r'pdf\.min\.m?js$', n) else [(0, 20, 2)] if n == 'xlsx.full.min.js' else [])]:
        q = open(os.path.join(d, n), encoding='utf-8').read(); v = re.search(r'\.version="(0\.\d+\.\d+)"', q) if n[0] == 'x' else re.search(r'"([345]\.\d+\.\d+)"[^"]{0,40}"[0-9a-f]{7,10}"', q) or re.search(r'pdfjsVersion\s*=\s*([\d.]+)', q)
        R(f'{os.path.relpath(os.path.join(d, n), SRC)}: Version ohne bekannte Lücke', v and zahl(v.group(1)) >= mind, v and v.group(1))
    R('Test-Nachbildung kennt alle Windows-Befehle', bek <= stub, bek - stub)

async def seite(b, url, dateien=None, startbild=False, vorschau=False):
    c = await b.new_context(viewport={'width': 1440, 'height': 900})
    d = {p.lower(): {'p': p, 'd': t} for p, t in (dateien or {}).items()}
    await c.route(lambda u: not u.startswith('http://127.0.0.1') and u.startswith('http'), lambda r: r.abort())   # nichts ins Internet
    await c.add_init_script(f'window.__VERSION__="0.0.0";window.__START_DATEIEN__={json.dumps(d)}'); await c.add_init_script(path=os.path.join(W, 'tests', 'tauri_stub.js'))
    if not vorschau: await c.add_init_script("try{localStorage.setItem('buero-vorschau','0')}catch(e){}")
    if not startbild: await c.add_init_script("try{localStorage.setItem('buero-startbild','0')}catch(e){}")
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
    x = await f.evaluate("""async()=>{const D=S.docs.filter(d=>d.typ==='RE');const E=[];Object.assign(S.settings,{firma:'Muster GmbH',strasse:'Hauptstraße 1',plz:'39012',ort:'Meran',prov:'BZ',piva:'01234567890',cf:'01234567890'});for(const d of D){try{await xmlExport(d.id)}catch(e){E.push(d.nr+': '+e)}await new Promise(r=>setTimeout(r,150));closeModal()}return {n:D.length,E,T:Object.fromEntries(D.map(d=>[d.nr,totals(d).brutto]))}}""")
    xml = await g.evaluate("Object.values(__DATEIEN__).filter(x=>/\\.xml$/i.test(x.p)).map(x=>x.d)"); xml = list(dict.fromkeys(xml))   # Ablage und Desktop: gleiche Datei nur einmal
    gut = 0; schlecht = []
    for s in xml:
        try:
            r = ET.fromstring(s.encode()); nr = r.findtext('.//DatiGeneraliDocumento/Numero'); br = float(r.findtext('.//ImportoTotaleDocumento'))
            su = sum(float(q.findtext('ImponibileImporto')) + float(q.findtext('Imposta')) for q in r.iter('DatiRiepilogo')); gut += 1
            if abs(br - su) > .02: schlecht.append(f'{nr}: {br} ≠ {su:.2f}')
        except Exception as e: schlecht.append(str(e))
    R(f'SDI-Dateien ({len(xml)} von {x["n"]} Rechnungen) gültig, Summen stimmen', len(xml) == x['n'] and not schlecht and not x['E'], [schlecht, x['E']])
    z = await f.evaluate('''async()=>{const O=[],s=JSON.stringify(S.docs),c=JSON.stringify(S.counters),w=()=>new Promise(r=>setTimeout(r,60)),neu=()=>projects().find(P=>P.docs.length===1&&P.base.typ==='AN'&&P.base.status==='offen');const auf=async(i)=>{const P=neu();projView(P.root);O.push(document.querySelector('#pNext').textContent);document.querySelector('#pNext').click();await w();document.querySelectorAll('#mbody button')[i].click();await w();const Q=projects().find(x=>x.root===P.root);O.push([Q.docs.find(d=>d.typ==='AN').status,Q.docs.length,document.querySelector('#pNext').textContent])};
      if(S.docs.filter(d=>d.typ==='AN').length<2)O.push('zu wenig');const x=clone(S.docs.find(d=>d.typ==='AN'));for(const i of [1,2])S.docs.push({...clone(x),id:'zz'+i,root:'zz'+i,nr:'AN-T-'+i,status:'offen'});await auf(1);await auf(0);S.docs=JSON.parse(s);S.counters=JSON.parse(c);closeModal();save();render();return O}''')
    R('„Kunde hat zugesagt …“: nur merken oder gleich mit Auftragsbestätigung', z == ['Kunde hat zugesagt …', ['angenommen', 1, 'Auftrag erstellen'], 'Kunde hat zugesagt …', ['angenommen', 2, 'Rechnung …']], z)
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

async def dachplaner(b, U):
    """Startbild, Übernahme aus dem Einzelprogramm, Projekt wählen, PDF, Materialliste bis ins Angebot, Suche."""
    print('Dachplaner und Startbild')
    import math
    J = lambda o: json.dumps(o, ensure_ascii=False); X, Y = 663500, 5170000; mod = {'modW': 1134, 'modL': 1722, 'portrait': True, 'gap': 20}; S = -math.pi / 2
    ring = lambda a, b2, c, d: [[X + a, Y + b2], [X + c, Y + b2], [X + c, Y + d], [X + a, Y + d], [X + a, Y + b2]]
    dr = {'areas': [{'id': 'a1', 'name': 'Süd', 'ring': ring(-7, -5.5, 7, 0), 'slope': 22, 'fall': S, 'material': 'ziegel'}], 'lines': [], 'openings': [], 'singles': [], 'defaults': {'kind': 'pv', 'stringPv': 'S1', 'stringSol': 'T1', **mod},
          'fields': [{'id': 'f1', 'areaId': 'a1', 'kind': 'pv', 'string': 'S1', 'origin': [X - 5.75, Y - .4], 'fall': S, 'slope': 22, 'cols': 10, 'rows': 3, 'removed': [], **mod}], 'pvModule': {'id': 'm', 'hersteller': 'Muster', 'modell': 'M430', 'wp': 430, 'breite': 1134, 'laenge': 1722, 'voc': 38.9, 'vmp': 32.3, 'isc': 14, 'imp': 13.3, 'tkVoc': -.25, 'tkP': -.3}}
    alt = {'format': 'pv-dachplaner', 'version': 1, 'id': 'altplan-1', 'name': 'Alter Plan', 'bauherr': '', 'gemeinde': 'Lana', 'kg': '', 'parzelle': '', 'createdAt': '2026-12-01T10:00:00Z', 'updatedAt': '2026-12-01T10:00:00Z', 'parcels': [], 'docs': {'cats': [{'id': 'c1', 'name': 'Unterlagen'}], 'items': [{'id': 'd1', 'cat': 'c1', 'name': 'Beilage.pdf', 'file': 'd1.pdf', 'kind': 'pdf', 'export': True}]}, 'drawing': dr, 'view': {'center': [X, Y], 'resolution': .02}}
    A = 'C:\\Users\\Test\\Documents\\PV-Dachplaner\\Projekte\\alt_1\\projekt.json'; DB = 'C:\\Users\\Test\\AppData\\Roaming\\it.pvdachplaner.app\\datenbank.json'
    BEILAGE = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R/Size 4>>\n%%EOF'
    g = await seite(b, U, {**GRUND, K + '\\firma.json': J({'daten': {'firma': 'Testfirma GmbH', 'ort': 'Meran'}}), A: J(alt), A.replace('projekt.json', 'dokumente\\d1.pdf'): BEILAGE, DB: J({'version': 1, 'module': [{'id': 'eigen', 'hersteller': 'Eigen', 'modell': 'X'}]})}, startbild=True)
    da = await g.evaluate("!!document.querySelector('.hstart .hstart-word path')"); weg = await warte(g, "!document.querySelector('.hstart')", 4000); await g.reload(); R('Startbild erscheint, verschwindet von selbst und kommt beim Neuladen nicht wieder', da and weg and not await g.evaluate("!!document.querySelector('.hstart')"), [da, weg])
    await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('projekte')"); f = next(x for x in g.frames if '/angebote/' in x.url)
    await warte(g, "/Datenkern verbinden/.test(IFR.angebote.contentDocument.body.innerText)"); await f.get_by_role('button', name='Verbinden').first.click(); await g.wait_for_timeout(900)
    nr = await f.evaluate("""async()=>{S.kunden.push({id:'k1',name:'Familie Test',plz:'39011',ort:'Lana'});const d={id:uid(),typ:'AN',nr:nextNr('AN'),datum:today(),kundeId:'k1',lang:'de',status:'offen',iva:22,rabatt:0,betreff:'PV Wohnhaus',baustelle:'Weg 1, 39011 Lana',pos:[{id:uid(),kind:'f',e:'Stk',text:'P',menge:1,ep:1}],textIds:[],log:[]};d.root=d.id;S.docs.push(d);save();window.__an=d.id;return pnrOf(d.id)}""")
    await warte(g, f"Object.values(__DATEIEN__).some(x=>/projekte\\.json$/.test(x.p)&&x.d.includes('Familie Test'))"); await g.evaluate("seiteKlick('dp')"); await warte(g, "IFR.dachplaner&&/PV-Dachplaner gefunden/.test(IFR.dachplaner.contentDocument.body.innerText)")
    q = next(x for x in g.frames if '/dachplaner/' in x.url); await q.get_by_role('button', name='Übernehmen', exact=True).click(); await g.wait_for_timeout(600)
    t = await g.evaluate("([a,k])=>{const D=__DATEIEN__,p=x=>D[x.toLowerCase()];return [!!p(a),!!p(k+'\\\\dachplaner\\\\Projekte\\\\alt_1\\\\projekt.json'),(p(k+'\\\\dachplaner\\\\datenbank.json')||{d:''}).d.includes('Eigen')]}", [A, K]); R('Alte Dachpläne und Datenbank kopiert, Original bleibt', t == [True, True, True] and await q.locator('text=Alter Plan').count() == 1, t)
    await q.get_by_role('button', name='Neuer Dachplan').click(); await q.locator('.dialog select').select_option(nr); v = [await q.locator('.dialog input').nth(i).input_value() for i in range(3)]; R('Projekt aus HTT Büro füllt Name, Bauherr und Gemeinde', v == ['PV Wohnhaus', 'Familie Test', 'Lana'], v)
    await q.get_by_role('button', name='Abbrechen').click(); await q.get_by_text('Alter Plan').click(); await q.get_by_title('Projektdaten bearbeiten').click(); await q.locator('.dialog select').select_option(nr); v = await q.locator('.dialog input').first.input_value(); await q.get_by_role('button', name='Speichern', exact=True).click(); await g.wait_for_timeout(300)
    R('Alten Plan nachträglich mit einem Projekt verbinden, Name bleibt', v == 'Alter Plan', v)
    await q.get_by_role('button', name='Ausgabe', exact=True).click(); await q.get_by_role('button', name='Exportieren').click(); await q.get_by_role('button', name='Exportieren').last.click()
    pdf = await warte(g, "__LOG__.some(x=>/^schreiben .*HTT Projekte.*Planung.*\\.pdf$/i.test(x))", 15000); R('PDF landet im Projektordner, Firma steht im Plankopf', pdf and 'Testfirma' in await q.evaluate("document.body.innerHTML"), pdf)
    t = await q.evaluate("document.body.innerText.includes('Nicht angehängt')"); R('Beilage wird ans PDF angehängt', not t, t)
    P = (await g.evaluate("n=>projDir(n,'Planung')", nr)) + '\\'; liste = "p=>Object.values(__DATEIEN__).map(x=>x.p).filter(x=>x.toLowerCase().startsWith(p.toLowerCase())&&!x.endsWith('.ordner')).map(x=>x.slice(p.length))"
    await warte(g, "/im Projektordner/.test(IFR.dachplaner.contentDocument.body.innerText)"); t = await g.evaluate(liste, P); R('Export liegt im Projektordner unter Planung, nicht zusätzlich auf dem Desktop', len(t) == 1 and t[0].startswith('Dachplan_') and t[0].endswith('.pdf') and not await g.evaluate("__LOG__.some(x=>/^schreiben .*Desktop.[^\\\\]*\\.pdf$/i.test(x))"), t)
    await g.evaluate("p=>{for(const k in __DATEIEN__)if(k.startsWith(p.toLowerCase()))delete __DATEIEN__[k];__LOG__.length=0}", P); await q.get_by_role('button', name='Exportieren').click(); hk = q.locator('label', has_text='Im Projektordner').locator('input'); an = await hk.is_checked(); await hk.uncheck(); await q.get_by_role('button', name='Exportieren').last.click()
    await warte(g, "__LOG__.some(x=>/^schreiben .*Desktop.*\\.pdf$/i.test(x))", 15000); await g.wait_for_timeout(500); t = await g.evaluate(liste, P); await q.get_by_role('button', name='Exportieren').click(); aus = not await hk.is_checked(); await hk.check(); await q.locator('label', has_text='als XML').locator('input').check(); await g.evaluate("()=>{const d=__TAURI__.dialog;window.__open=d.open;d.open=async()=>'C:\\\\Users\\\\Test\\\\Desktop'}"); await q.get_by_role('button', name='Exportieren').last.click()
    await warte(g, "__LOG__.some(x=>/HTT Projekte.*Dachplan_.*\\.xml$/i.test(x))", 15000); await g.wait_for_timeout(300); await g.evaluate("()=>{__TAURI__.dialog.open=window.__open}"); t2 = sorted(x[-4:] for x in await g.evaluate(liste, P)); R('Ohne Häkchen keine Kopie, Auswahl gemerkt, PDF und XML zusammen', [an, t, aus, t2] == [True, [], True, ['.pdf', '.xml']], [an, t, aus, t2])
    await q.get_by_role('button', name='ansehen').click(); await q.get_by_role('button', name='Ans Angebot übergeben').click(); await warte(g, "Object.values(__DATEIEN__).some(x=>/projekte\\.json$/.test(x.p)&&x.d.includes('dachGeaendert'))")
    await g.evaluate("seiteKlick('projekte')"); ok = await warte(g, "IFR.angebote.contentWindow.dachOf&&true", 100); await f.evaluate("async()=>{for(let i=0;i<40&&!dachOf(__an);i++)await new Promise(r=>setTimeout(r,250))}")
    t = await f.evaluate("""()=>{const o=dachOf(__an);if(!o)return null;editDoc(__an);dachImport();const m=/30 Stk/.test(document.body.innerText);closeModal();dachEinfuegen();const p=()=>W.doc.pos.filter(x=>x.dach&&x.kind==='f');const n=p().length;p()[0].ep=99;dachEinfuegen();return [o.module,o.kwp,m,p()[0].text,p()[0].menge,p()[0].ep,p().length===n,n>5]}""")
    R('Materialliste kommt ins Angebot, erneutes Übernehmen behält den Preis', t == [30, 12.9, True, 'PV-Modul Muster M430', 30, 99, True, True], t)
    await f.evaluate("()=>projTab(__an,'dok')"); await g.wait_for_timeout(500); t = [await f.locator('#dachDok tr').count()]; await g.evaluate("__LOG__.length=0"); await f.locator('#dachDok tr').first.click(); await g.wait_for_timeout(200); t.append(await g.evaluate("__LOG__.length>0")); await f.evaluate("()=>mappeOpen(__an)"); await g.wait_for_timeout(400)
    t += await f.evaluate("()=>{const x=MP.it.filter(x=>x.grp==='dach'),r=[x.length,x[0].on];mpVorlage('kunde',true);r.push(x[0].on);closeModal();return r}"); R('Projekt zeigt die Dateien unter Dokumente, Mappe hat die Gruppe Dachplan', t == [2, True, 1, False, True], t)
    t = await g.evaluate("async()=>{SUCHE.idx=null;return (await sucheIndex()).filter(x=>x.app==='dachplaner').map(x=>x.t)}"); R('Suche findet den Dachplan', t == ['Dachplan Alter Plan'], t)
    await g.evaluate("HTT_BUERO.zeige('dachplaner',{ziel:'plan',id2:'altplan-1'})"); R('Sprung aus der Suche öffnet den Plan', await warte(g, "aktivModul==='dachplaner'&&/Strings/.test(IFR.dachplaner.contentDocument.body.innerText)"))
    t = await g.evaluate("Object.values(IFR).filter(Boolean).map(f=>{const T=f.contentWindow.__TAURI__;return ['core','path','fs','dialog','http','app'].filter(k=>!T||!T[k])}).flat()"); R('Module erreichen alle Windows-Funktionen (Dialog, Dateien, Internet)', not t, t)
    # Seriennummern: Plan-Foto ohne Passmarken, Excel-Liste mit einem Fehler (S1-07), Typenschilder; alles erfundene Nummern
    import io, zipfile
    DT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'daten'); z = io.BytesIO(); zeilen = [['Modul', 'Optimierer', 'Seriennummer Modul', 'Bitte prüfen']] + [[f'S1-{i:02}', '', 'Z90000017' if i == 7 else 'Z90000077' if i == 17 else f'Z9000{i:04}', 'unklar' if i in (3, 7) else ''] for i in range(1, 31)] + [['S9-99', '', 'Z1', '']]
    with zipfile.ZipFile(z, 'w') as x: x.writestr('xl/worksheets/sheet1.xml', '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + ''.join('<row>' + ''.join(f'<c r="{"ABCD"[k]}{n}" t="inlineStr"><is><t>{v}</t></is></c>' for k, v in enumerate(r) if v) + '</row>' for n, r in enumerate(zeilen, 1)) + '</sheetData></worksheet>')
    await q.get_by_role('button', name='Optimierung', exact=True).click(); await q.get_by_role('button', name='Seriennummern …').click(); fi = q.locator('.ser input[type=file]'); lies = "()=>Object.fromEntries([...document.querySelectorAll('.ser-row')].map(r=>[r.querySelector('b').textContent,[r.querySelector('input.opt').value,r.querySelector('input.ser').value,r.querySelector('small').textContent,!!r.querySelector('img')]]))"
    async def rein(p, text): await fi.set_input_files(p); await q.wait_for_function("t=>document.querySelector('.ser-log').innerText.includes(t)&&![...document.querySelectorAll('.dialog button.primary')].at(-1).disabled", arg=text, timeout=60000)
    await rein(os.path.join(DT, 'plan_foto.jpg'), 'gelesen und zugeordnet'); t = await q.evaluate(lies); falsch = [k for k, v in t.items() if v[0] != f'4-{0xE10000 + int(k[3:]) - 1:06X}T' or not v[3]]; R('Plan-Foto ohne Passmarken: 30 Optimierer am richtigen Modul, mit Ausschnitt', len(t) == 30 and not falsch, falsch)
    await rein({'name': 'liste.xlsx', 'mimeType': '', 'buffer': z.getvalue()}, 'nicht im Plan: S9-99'); await rein(os.path.join(DT, 'typenschild_foto.jpg'), 'steht nicht in der Liste'); t = await q.evaluate(lies); R('Typenschild bestätigt und meldet die falsche Nummer', t['S1-01'][2] == t['S1-03'][2] == 'am Typenschild bestätigt' and t['S1-07'][1] == 'Z90000017' and t['S1-02'][2] == 'eingetragen', [t['S1-01'], t['S1-03'], t['S1-07']])
    await q.get_by_role('button', name='Bei S1-07 übernehmen').click(); await q.locator('.dialog').get_by_role('button', name='Speichern').click(); await g.wait_for_timeout(1500); d = await g.evaluate("()=>JSON.parse(Object.values(__DATEIEN__).find(x=>/dachplaner.Projekte.*projekt.json$/.test(x.p)&&x.d.includes('altplan-1')).d).drawing"); R('Seriennummern werden im Dachplan gespeichert', len(d.get('serials', {})) == 30 and 'Z90000007' in d['serials'].values() and 'Z90000017' not in d['serials'].values() and len(d['tigo']) == 30, len(d.get('serials', {})))
    await q.get_by_role('button', name='Ausgabe', exact=True).click(); await g.wait_for_timeout(800)
    if not await q.get_by_text('Seriennummern der Module anzeigen').is_visible(): await q.get_by_text('Darstellung', exact=True).first.click()
    await q.get_by_text('Seriennummern der Module anzeigen').click(); await g.wait_for_timeout(1200); t = await q.evaluate("(document.querySelector('.sheet-wrap').innerHTML.match(/Z9000\\d{4}/g)||[]).length"); R('Alle Seriennummern stehen am Plan', t == 30, t)
    R('Dabei kein Programmfehler', not g.fehler and not await g.evaluate('__UNBEKANNT__'), g.fehler); await g.context.close()

async def vorschau(b, U):
    """Druckvorschau in allen Modulen: erscheint vor dem Speichern, Abbrechen schreibt nichts, Speichern legt die Datei auf den Desktop."""
    print('Druckvorschau')
    g = await seite(b, U, {**GRUND, 'C:\\Users\\Test\\.htt\\einstellungen.json': json.dumps({'kernPfad': K})}, vorschau=True); await warte(g, "tab==='heute'&&heute.loaded")
    auf = {'elektroplan': ('ep', "()=>{planNeu&&0;window.P||0}"), 'badplaner': ('bp', ''), 'pos': ('pos', ''), 'dico-manager': ('dico', ''), 'stromlaufplan': ('slp', '')}
    ruf = {'elektroplan': "pdfMachen()", 'badplaner': "pdfMachen()", 'pos': "pdfMachen()", 'dico-manager': "pdfSave(S.decls.at(-1))", 'stromlaufplan': "slpDruck()"}
    vor = {'elektroplan': "druckHtml=()=>({html:'<p>x</p>',W:420,H:297});planSichern=async()=>{};P={nr:'EP-T',name:'Test',geschosse:[]}", 'badplaner': "druckHtml=()=>({html:'<p>x</p>',W:297,H:210});planSichern=async()=>{};unterlageLaden=async()=>{};drei3Bild=async()=>'';P={nr:'BP-T',name:'Test'}",
           'pos': "druckHtml=()=>'<p>x</p>';posSichern=async()=>{};P={nr:'POS-T',baustelle:{name:'Test'},beilagenAnh:false}", 'dico-manager': "const d=newDecl('a','el');S.decls.push(d);buildPrint=async()=>'<p>x</p>'", 'stromlaufplan': "document.querySelector('#print').innerHTML='<p>x</p>'"}
    gut = []; desk = "n=>__LOG__.slice(n).filter(x=>/Desktop.*\\.pdf/i.test(x)).length"
    async def lauf(q, name, js):
        for knopf, soll in (('Abbrechen', 0), ('Speichern', 1)):
            n = await g.evaluate('__LOG__.length'); await q.evaluate("j=>{window.__fertig=0;Promise.resolve((0,eval)(j)).then(()=>window.__fertig=1,e=>window.__fertig='F '+e);0}", js)
            await q.wait_for_function("()=>/Seite/.test((document.querySelector('.hv-f')||{}).innerText||'')||window.__fertig", timeout=20000); da = await q.locator('.hv').count(); await q.locator('.hv').get_by_role('button', name=knopf, exact=True).click() if da else None
            await q.wait_for_function('()=>window.__fertig', timeout=10000); ist = [da, await g.evaluate(desk, n), await q.evaluate('window.__fertig')]
            if ist[0] != 1 or (ist[1] > 0) != (soll > 0) or ist[2] != 1: gut.append([name, knopf, ist])
    for m, (s, _) in auf.items():
        await g.evaluate(f"seiteKlick('{s}')"); await g.wait_for_timeout(1500); q = next(x for x in g.frames if f'/{m}/' in x.url); await q.evaluate("j=>{(0,eval)(j);0}", vor[m]); await lauf(q, m, ruf[m])
        if m == 'stromlaufplan': await lauf(q, 'Maschinensteuerung', "blattDruck('Maschinensteuerung',false,document.createElement('style'))")
    R('Elektroplan, Badplaner, POS, DiCo, Stromlaufplan: Vorschau, Abbrechen und Speichern', not gut, gut); gut.clear()
    await g.evaluate("seiteKlick('heute')"); await lauf(g.main_frame, 'Wochenplan', "planDruckHtml=()=>'<p>x</p>';planPdf()"); R('Wochenplan: Vorschau, Abbrechen und Speichern', not gut, gut)
    rest = await g.evaluate("Object.values(__DATEIEN__).filter(x=>/vorschau-/.test(x.p)).length"); await g.evaluate("einGehe('programm')"); await g.wait_for_timeout(300); an = await g.is_checked('#sVorschau'); await g.uncheck('#sVorschau'); R('Zwischendateien weg, in den Einstellungen ausschaltbar', rest == 0 and an and not await g.evaluate('HTT_VORSCHAU.an()'), [rest, an])
    R('Dabei kein Programmfehler', not g.fehler and not await g.evaluate('__UNBEKANNT__'), g.fehler); await g.context.close()

async def kalkulation(b, U):
    """Stundensatz, Vor- und Nachkalkulation, lernende Pauschalen, Einplanen aus den Angebotsstunden."""
    print('Kalkulation')
    J = {'entries': [{'id': str(i), 'd': f'{y}-03-01', 't': 'out', 'x': 'x', 'n': n, 'r': '22', 'a': 100, **({'kat': k} if k else {})} for y in (2025, 2026, 2027) for i, (n, k) in enumerate([(6000, 'auto'), (300, 'sprit'), (3200, 'vers'), (4200, 'miete'), (2500, 'werkz'), (1800, 'buero'), (9999, 'mat'), (50, '')])]}
    g = await seite(b, U, {**GRUND, K + '\\jahresbilanz\\daten.json': json.dumps(J)}); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('projekte')"); f = next(x for x in g.frames if '/angebote/' in x.url)
    await warte(g, "/Datenkern verbinden/.test(IFR.angebote.contentDocument.body.innerText)"); await f.get_by_role('button', name='Verbinden').first.click(); await g.wait_for_timeout(900)
    await f.evaluate("""()=>{closeModal();S.kunden.push({id:'k1',name:'Familie Muster',strasse:'Weg 1',plz:'39012',ort:'Meran',land:'IT',lang:'de'});S.settings.aufschlag=20;S.items.push({id:'XT',g:'allgemein',n:{de:'Testmaterial',it:'x',en:'x'},e:'Stk',ek:1});
      [['X1','Rohinstallation Bad',22,1150],['X2','Verkabelung Bad',11,420],['X3','Sichtteile liefern und montieren',9,1480]].forEach(([id,n,h,m])=>S.pausch.push({id,g:'sanitaer',e:'psch',n:{de:n,it:n,en:n},c:[['XT',m]],a:[['L1',h]]}));S.personen.push({id:'p1',name:'Papa',lohn:'L1',aktiv:true});
      window.AN=()=>{W=newW();W.doc.kundeId='k1';W.doc.betreff='Badumbau';[['X1',2650],['X2',1150],['X3',2250]].forEach(([r,ep])=>{const p=mkP(r,1);p.ep=ep;W.doc.pos.push(p)});W.doc.pos.push({id:uid(),kind:'f',text:'Wanddurchbruch',e:'psch',menge:1,ep:330});W.step=4;VIEW='neu';render()}}""")
    await f.evaluate("AN()"); await f.get_by_role('button', name='📊 Kalkulation prüfen').click(); t = [await f.evaluate("/noch, was dich eine Stunde kostet/.test($('#mbody').innerText)&&/einer freien Position/.test($('#mbody').innerText)")]
    await f.get_by_role('button', name='🧮 Stundensatz berechnen').click(); await f.wait_for_selector('text=Selbstkosten je Person'); t.append(await f.evaluate("[KSR.v.k.auto,KSR.v.k.vers,KSR.v.k.werkz,KSR.jb.k.mat===undefined,KSR.jb.ohne,KSR.v.tage>=245&&KSR.v.tage<=256,/eigener Lohn fehlt/.test($('#mbody').innerText)]"))
    for n, w in (('Dein Lohn samt Abgaben', '42.000'), (None, '249'), ('Urlaub und Krankheit', '29')):
        q = f.get_by_label(n, exact=True) if n else f.locator('input[aria-label^="Werktage"]'); await q.fill(w); await q.press('Tab')
    t.append(await f.evaluate("(x=>[x.kosten,x.arb,Math.round(x.verr),x.sk,x.satz])(ksRechne(KSR.v))")); R('Stundensatz: Kosten aus der Jahresbilanz, richtig gerechnet', t == [True, [6300, 3200, 2500, True, 50, True, True], [60000, 1760, 1232, 48.7, 53.57]], t)
    await f.get_by_role('button', name='Sätze übernehmen').click(); await g.wait_for_timeout(200); t = await f.evaluate("[S.settings.kalk.sk,lById('L1').satz,lById('L2').satz,S.settings.regieSatz,W.doc.pos[0].ep,/Kalkulation prüfen/.test($('#mtitle').textContent)]"); R('Sätze übernommen, Helfer und Angebot bleiben, zurück zur Kalkulation', t == [48.7, 54, 0, 54, 2650, True], t)
    for n, w in (('Stunden Wanddurchbruch', '4'), ('Material Wanddurchbruch', '40')): await f.get_by_label(n).fill(w); await f.get_by_label(n).press('Tab')
    t = await f.evaluate("(x=>[x.E,x.h,x.m,x.g,/bis 16,4 %/.test($('#mbody').innerText),W.doc.pos.map(posAb)])(kpWerte(W.doc))"); R('Vorkalkulation: Gewinn, möglicher Rabatt, Abschnitte', t == [6380, 46, 3090, 1049.8, True, ['Rohinstallation', 'Kabelziehen / Bodenheizung', 'Heizraum / Feinmontage', 'Rohinstallation']], t)
    t = await f.evaluate("()=>{closeModal();saveDoc();const d=S.docs.at(-1);window.D1=d.id;pById('X1').a[0][1]=99;itemById('XT').ek=5;S.settings.kalk.sk=60;const x=kpWerte(d);pById('X1').a[0][1]=22;itemById('XT').ek=1;S.settings.kalk.sk=48.7;return [x.h,x.m,x.g,d.skF]}"); R('Soll bleibt fest, wenn sich Pauschale, Einkaufspreis oder Stundensatz ändern', t == [46, 3090, 1049.8, 48.7], t)
    t = await f.evaluate("""()=>{const d=S.docs.find(x=>x.id===D1),p=d.pos,Z=(i,h,x)=>S.zeiten.push({id:uid(),root:d.root,p:'p0',d:today(),h,l:'L1',pos:p[i]?p[i].id:'',t:'',...x}),M=(i,b)=>S.waren.push({id:uid(),root:d.root,d:today(),b,pos:p[i].id,lief:'',t2:''});[[0,27],[1,10.5],[2,9.5],[3,3]].forEach(([i,h])=>Z(i,h));[[0,1210],[1,405],[2,1480],[3,55]].forEach(([i,b])=>M(i,b));nkView(d.id);
      const x=nkRechne(d),E=[x.ih,x.im,x.g,x.gp,x.R.map(r=>r2(r.g)),/795,00/.test($('#mbody').innerText)];Z(9,2,{p:'p1',pos:'ab:Inbetriebnahme'});S.settings.kalk.pers={p1:20};d.skP={p1:20};E.push(r2(x.g-nkRechne(d).g));nkView(d.id);E.push(/Inbetriebnahme\\s+0 h\\s+2 h/.test($('#mbody').innerText));nkSet(p[3].id,'h','5');E.push(r2(nkRechne(d).R[3].kh));nkSet(p[3].id,'h','');closeModal();S.zeiten.pop();return E}"""); R('Nachkalkulation: Gewinn je Position, Person mit eigenem Satz, Abschnitt', t == [50, 3150, 795, 1049.8, [125.1, 233.65, 307.35, 128.9], True, 40, True, 243.5], t)
    t = await f.evaluate("""()=>{const E=[lernListe().length];for(let i=0;i<3;i++){const p={...mkP('X1',1),sollH:22,sollM:1150},d={id:'L'+i,root:'L'+i,typ:'AB',nr:'AB-L'+i,datum:'2026-0'+(i+1)+'-01',kundeId:'k1',lang:'de',status:'',iva:22,rabatt:0,betreff:'L',pos:[p],textIds:[],log:[]};S.docs.push(d,{...clone(d),id:'R'+i,typ:'RE',nr:'RE-L'+i,status:'offen'});S.zeiten.push({id:'z'+i,root:'L'+i,p:'p0',d:'2026-01-01',h:26,l:'L1',pos:p.id})}
      const L=lernListe();E.push(L.map(l=>[l.ref,l.h,l.ist,l.z,l.von]));lernAus('X1',3);E.push(lernListe().length);S.settings.lernAus={};lernSet('X1',26);E.push(pCalc(pById('X1')).h,lernListe().length,nkRechne(S.docs.find(d=>d.id===D1)).soll);return E}"""); R('Pauschale lernt aus drei abgerechneten Aufträgen, altes Soll bleibt', t == [0, [['X1', 22, 26, 3, 3]], 0, 26, 0, 46], t)
    t = await f.evaluate("()=>{S.zeiten=S.zeiten.filter(z=>z.root!==D1);S.waren=[];save();const k=stundenWarn().length;return k}"); await f.evaluate("anAnnehmen(D1)"); da = await warte(g, "document.querySelectorAll('.evz').length===3", 6000)
    t = await g.evaluate("""async()=>{const X=[...document.querySelectorAll('.evz')].map(z=>[z.querySelector('[data-e=n]').value,z.querySelector('[data-e=h]').value,z.querySelector('[data-e=von]').value]),von=X[0][2];await planAendern(d=>{d.termine.push({id:'B',art:'frei',titel:'Anderes',von,bis:von,wann:'g',wer:[planPersonen()[0].id]})});const c=document.querySelector('.evz [data-e=n]');c.dispatchEvent(new Event('change',{bubbles:true}));const neu=document.querySelector('.evz [data-e=von]').value;return [X.map(x=>x.slice(0,2)),neu>von,evTag(neu)]}""")
    R('Nach der Zusage kommt der Plan-Vorschlag, belegte Tage werden ausgelassen', da and t == [[['Rohinstallation', '26'], ['Kabelziehen / Bodenheizung', '11'], ['Heizraum / Feinmontage', '9']], True, True], [da, t])
    await g.screenshot(path='/tmp/kv_plan.png'); await g.get_by_role('button', name='In den Wochenplan').click(); await g.wait_for_timeout(500)
    t = await g.evaluate("""()=>{const T=PL.termine.filter(t=>t.art==='projekt');let n=0;for(let d=T[0].von;d<=T[0].bis;d=plPlus(d,1))if(plAm(T[0],d))n++;return [T.length,n,T[0].notiz,T[1].von>T[0].bis&&T[2].von>T[1].bis,T.every(t=>evTag(t.von)&&evTag(t.bis)&&!(t.von<=PL.termine[0].von&&t.bis>=PL.termine[0].von))]}"""); R('Drei Termine im Wochenplan, Dauer richtig, nichts überschneidet sich', t == [3, 4, 'Rohinstallation', True, True], t)
    await f.evaluate("EPG.clear();einplanFrage(D1)"); await g.wait_for_timeout(500); n = await g.evaluate("document.querySelectorAll('.evz').length"); t = await f.evaluate("()=>{const d=S.docs.find(x=>x.id===D1);S.pnr[d.root]=S.pnr[d.root]||'P-1';S.zeiten.push({id:'w',root:d.root,p:'p0',d:today(),h:40,l:'L1',pos:'',t:''});const a=stundenWarn().map(x=>x.farbe+'|'+x.text.split(': ')[1]);S.zeiten.at(-1).h=50;return [a,stundenWarn()[0].farbe,abStunden(d,40)]}")
    R('Kein zweiter Vorschlag; Hinweis ab 80 % der Stunden', n == 0 and t == [['gelb|40 von 46 geplanten Stunden verbraucht'], 'orange', [{'n': 'Heizraum / Feinmontage', 'h': 6}]], [n, t])
    R('Dabei kein Programmfehler', not g.fehler and not await g.evaluate('__UNBEKANNT__'), g.fehler); await g.context.close()

async def stromlaufplan(b, U):
    """Gemeinsame Motorrechnung, Reihenfolge 3P+N vor 1P+N, alte Pläne umstellen und zurückholen, Kunden aus HTT Büro, Zeichnung ohne überdeckte Schrift."""
    print('Stromlaufplan')
    KU = {'eintraege': [{'id': 'K1', 'name': 'Gruber Anna', 'strasse': 'Dorfweg 3', 'plz': '39012', 'ort': 'Meran', 'prov': 'BZ', 'tel': '0473 1'}, {'id': 'K2', 'name': 'Alt', 'geloescht': True}]}; ST = {'eintraege': [{'id': 'S1', 'kunde': 'K1', 'label': 'Wohnhaus', 'street': 'Seeweg', 'nr': '9', 'comune': 'Algund', 'prov': 'BZ'}]}
    D = {**GRUND, K + '\\kunden.json': json.dumps(KU), K + '\\standorte.json': json.dumps(ST), 'C:\\Users\\Test\\.htt\\einstellungen.json': json.dumps({'kernPfad': K})}
    g = await seite(b, U, D); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('slp')"); await g.wait_for_timeout(1800); f = next(x for x in g.frames if '/stromlaufplan/' in x.url)
    t = await f.evaluate("async()=>{await loadKunden();const a=allKunden();document.querySelectorAll('.modal-bg').forEach(x=>x.remove());step='projekt';renderEditor();const s=$('#kSel');s.value='K1';s.dispatchEvent(new Event('change',{bubbles:true}));const P=state.projekt,n=(settings.localKunden||[]).length;rememberKunde();return [a.customers.map(c=>c.name),P.kunde,P.adresse,P.anlage,(settings.localKunden||[]).length===n]}")
    R('Kunden und Standorte kommen aus HTT Büro, gelöschte nicht', t == [['Gruber Anna'], 'Gruber Anna', 'Seeweg 9, Algund', 'Wohnhaus', True], t); w = await g.evaluate("__LOG__.filter(x=>/writ|schreib/i.test(x)&&/kunden|standorte/.test(x)).length"); R('Kundenliste wird dabei nicht verändert', w == 0, w)
    t = await f.evaluate("""()=>{const k=newKreis('m_komp','g',1,'de');k.p=7.5;const S=defaultState();S.netz.phasen=3;S.netz.kw=15;k.gruppe=S.gruppen[0].id;S.kreise=[k];const M={...msDefault(),p:7.5},a=calc(S).kreise[k.id];const al={...k};delete al.eta;al.in=13;S.kreise=[al];const b=calc(S).kreise[k.id];
      return [a.Ib.toFixed(2),msPlan(M).I1.toFixed(2),k.char,a.In,msgsHtml(b.msgs).includes('ohne Wirkungsgrad'),msKab(14.47,{...M,laenge:150})>msKab(14.47,M),/LS 3p C/.test(msSheets({...M,schutz:'lsth'})[0].svg),/LS 3p D/.test(msSheets({...M,schutz:'lsth',char:undefined})[0].svg)]}""")
    R('Stromkreis und Motorschaltung rechnen denselben Motorstrom, Standard C', t == ['14.47', '14.47', 'C', 16, True, True, True, True], t)
    t = await f.evaluate("""()=>{const a={...AS.a,c:{...AS.a.c,wallbox:true,wp:true}};const E=[];for(const fils of ['nein','gemischt','alle']){const S=generate({...a,objekt:'Einfamilienhaus',flaeche:160,phasen:3,kw:15,fils});E.push(ordnungOk(S)&&+S.kreise[0].phasen===3&&S.kreise.every((k,i)=>k.bez==='F'+(i+1))&&S.gruppen.every(x=>x.typ==='keiner'?x.bez==='':/^Q/.test(x.bez)))}return E}"""); R('Neue Pläne: 3P+N steht vor 1P+N', t == [True] * 3, t)
    t = await f.evaluate("""()=>{const S=defaultState();delete S.ordnung;S.netz.phasen=3;const g=S.gruppen[0].id,w=newKreis('wallbox',g,3,'de');S.kreise.push(w);const ur=JSON.stringify(S.kreise.map(k=>[k.id,k.bez]));const T=p=>{const s=clone(S);p(s);return s};
      const dico=altOrdnen(clone(S),'C:\\\\x\\\\Stromlaufplan DiCo 1-27.slp'),hand=altOrdnen(T(s=>s.zeich={b1:[{t:'line'}]})),heiz=altOrdnen(T(s=>s.heizraum={...hrDefault()})),eig=T(s=>s.kreise[0].bez='Licht');altOrdnen(eig);const an=altOrdnen(S),neu=S.kreise.map(k=>k.bez+k.phasen),nochmal=altOrdnen(S);altZurueck(S);
      return [dico,hand,heiz,eig.kreise.map(k=>k.bez),an,neu,nochmal,JSON.stringify(S.kreise.map(k=>[k.id,k.bez]))===ur]}""")
    R('Alte Pläne werden einmal geordnet, mit Rückweg; Handzeichnung, Heizraum und DiCo-Datei bleiben', t == [False, False, False, ['F3', 'Licht', 'F2'], True, ['F13', 'F21', 'F31'], False, True], t)
    t = await f.evaluate("""()=>{const S=defaultState();delete S.ordnung;S.netz.phasen=3;S.kreise.push(newKreis('wallbox',S.gruppen[0].id,3,'de'));loadProject(JSON.stringify(S),'C:\\\\x\\\\alt.slp');const E=[!!$('#ordZur'),isDirty(),state.kreise[0].name];$('#ordZur').click();E.push(state.kreise[2].name,!!$('#ordJetzt'));$('#ordJetzt').click();E.push(state.kreise[0].name,!!$('#ordBox'));return E}"""); R('Hinweis beim Öffnen: zurückholen und wieder ordnen', t == [True, True, 'Wallbox 11 kW', 'Wallbox 11 kW', True, 'Wallbox 11 kW', False], t)
    t = await f.evaluate("""()=>{state=generate({...AS.a,objekt:'Einfamilienhaus',flaeche:160,phasen:3,kw:15,c:{...AS.a.c,wallbox:true,wp:true}});const d=document.createElement('div');d.style.cssText='position:absolute;left:0;top:0';document.body.append(d);let n=0,z=0;for(const sh of sheetList(state,calc(state)).filter(x=>/^d/.test(x.key))){d.innerHTML=sh.svg;d.firstChild.style.width='1680px';const L=[...d.querySelectorAll('line')].map(l=>l.getBoundingClientRect()).filter(r=>r.width<1&&r.height>40);
      d.querySelectorAll('text').forEach(t=>{if(!/^(F\\d+|[BCD]\\d+ [13]P\\+N|\\d+ mA|Typ \\w)$/.test(t.textContent))return;n++;const r=t.getBoundingClientRect();if(L.some(l=>l.left>r.left+1&&l.left<r.right-1&&l.top<r.bottom-2&&l.bottom>r.top+2))z++})}d.remove();return [n,z]}"""); R('Detailplan: keine Leitung läuft durch die Beschriftung', t[0] >= 30 and t[1] == 0, t)
    # Arbeitsfläche: neuer Plan auf einer Seite, Tabelle und Plan verbunden, Vorgaben, Prüfung, Zeichnen
    await f.evaluate("newProjectDlg(true)"); await g.wait_for_timeout(300); await f.select_option('[data-npsel=c]', 'K1'); await g.wait_for_timeout(200); await f.select_option('[data-a=objekt]', 'Einfamilienhaus'); await g.wait_for_timeout(200); await f.select_option('[data-a=phasen]', '3'); await g.wait_for_timeout(200)
    await f.fill('[data-a=flaeche]', '140'); await f.click('[data-a=kw]'); await g.keyboard.press('Control+A'); await g.keyboard.type('15'); await g.keyboard.press('Tab'); await g.wait_for_timeout(100); await g.keyboard.press('Control+A'); await g.keyboard.type('18')
    await f.evaluate("AS.a.c.wallbox=false;npRender()"); vor = await f.inner_text('#npSum b'); await f.locator('.chips label', has_text='Wallbox').click(); await g.wait_for_timeout(200); t = [vor, await f.inner_text('#npSum b'), await f.evaluate("[NP.obj.street,NP.anlage]")]
    await f.click('[data-npact=go]'); await g.wait_for_timeout(500); t.append(await f.evaluate("[state.projekt.kunde,state.projekt.adresse,state.netz.kw,state.zuleitung.laenge,state.kreise.length,state.kreise[0].name,document.querySelectorAll('#kTab [data-sel]').length,step]")); n = int(re.search(r'mit (\d+)', t[1]).group(1))
    R('Neuer Plan auf einer Seite: Kunde, Anlage, Geräte; Tab behält das Feld', int(re.search(r'mit (\d+)', vor).group(1)) + 1 == n and t[2:] == [['Seeweg', 'Wohnhaus'], ['Gruber Anna', 'Seeweg 9, Algund', 15, 18, n, 'Wallbox 11 kW', n, 'kreise']], t)
    await f.click('[data-hk] >> nth=4'); await g.wait_for_timeout(250); t = [await f.evaluate("[SEL.id===state.kreise[4].id,$('#kDet .nm').value===state.kreise[4].name,$('#kTab tr.on button').textContent]")]
    await f.fill('#kDet [data-path$=".laenge"]', '44'); await g.wait_for_timeout(250); t.append(await f.evaluate("[state.kreise[4].laenge,$('#kTab tr.on').cells[3].textContent,document.activeElement.dataset.path]"))
    await f.click('[data-blatt=d1]'); await g.wait_for_timeout(200); await f.evaluate("waehle('k',state.kreise.at(-1).id)"); await g.wait_for_timeout(250); t.append(await f.evaluate("[/^d[2-9]/.test(BLATT),document.querySelectorAll('.hk.on').length]"))
    R('Klick im Plan wählt den Stromkreis, Tabelle und Blatt ziehen mit', t == [[True, True, 'F5'], [44, '44', 'kreise.4.laenge'], [True, 1]], t)
    t = await f.evaluate("""()=>{const S=state,a=S.kreise[5],b=S.kreise[6],d=S.kreise[0];waehle('k',a.id);let s=$('#kDet [data-verl]');s.value='ap';s.dispatchEvent(new Event('change',{bubbles:true}));b.haeufung=5;const E=[a.posa];const V=(f,v)=>{step='anlage';renderEditor();const e=document.querySelector(`[data-vg=${f}]`);e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}))};V('verl','dae');V('haeufung','3');V('char','B');E.push(a.posa,b.posa,d.posa,b.haeufung,a.haeufung,S.kreise.every(k=>k.char==='B'));V('verl','up');step='kreise';renderEditor();$('#newVorl').value='klima';$('#addKreis').click();const k=S.kreise.at(-1);E.push(k.posa,k.haeufung,k.char,SEL.id===k.id);return E}"""); R('Vorgaben gelten für alle, Ausnahmen bleiben, neue Stromkreise übernehmen sie', t == ['C', 'C', 'A1', 'A2', 5, 3, True, 'B1', 3, 'B', True], t)
    t = await f.evaluate("""async()=>{const W=()=>new Promise(r=>setTimeout(r,120)),S=state,k=S.kreise[2],n=S.kreise.length;k.laenge=0;refresh();await W();const E=[$('#chkBtn').className];$('#chkBtn').click();document.querySelector('#chkPop .pz.err').click();await W();E.push(SEL.id===k.id,$('#chkPop').hidden);k.laenge=10;renderEditor();$('#kDet [data-del]').click();E.push(S.kreise.length-n);document.querySelector('#toasts .toast:last-child button').click();E.push(S.kreise.length-n,S.kreise[2]===k);
      document.querySelector('[data-add=blatt]').click();await W();E.push(step,/^f:/.test(BLATT));$('#btnZeichnen').click();await W();E.push(step,sheetList(S,calc(S)).at(-1).free);return E}"""); R('Prüfung springt zur Stelle, Löschen mit Rückgängig, leeres Blatt zeichnen', t == ['err', True, True, -1, 0, True, 'zeichnen', True, 'kreise', True], t)
    t = await f.evaluate("""async()=>{const W=()=>new Promise(r=>setTimeout(r,150)),E=[];for(const m of ['heiz','motor','blatt']){await newProjectDlg(true);NP.teile={[m]:true};npRender();document.querySelector('[data-npact=go]').click();await W();E.push([step,BLATT.slice(0,2),state.kreise.length>0,sheetList(state,calc(state)).map(x=>x.key[0]).join('')])}await slpModus('liste');E.push(getComputedStyle($('#app')).display,getComputedStyle($('#slpListe')).display!=='none');await slpModus('edit');return E}"""); R('Heizraum, Motorschaltung und leeres Blatt allein: nur die passenden Blätter', t == [['heiz', 'h1', True, 'bhhh'], ['motor', 'm:', False, 'emmm'], ['zeichnen', 'f:', False, 'f'], 'none', True], t)
    t = await f.evaluate("""async()=>{const W=()=>new Promise(r=>setTimeout(r,150)),E=[];await newProjectDlg(true);Object.assign(AS.a,{objekt:'Einfamilienhaus',phasen:3,kw:20,flaeche:140});AS.a.c.wallbox=false;NP.teile={haupt:true,heiz:true,motor:true};NP.hrv='hybrid';NP.mb='Kompressor';NP.mp='7,5';npRender();document.querySelector('[data-npact=go]').click();await W();const S=state,SL=()=>sheetList(S,calc(S)),K=z=>abgang(S,z),L=SL(),all=L.map(x=>x.svg).join('');
      E.push(L.map(x=>x.key[0]).join(''),L.every((x,i)=>x.svg.includes('Blatt '+(i+1)+'/'+L.length)),S.kreise.slice(0,2).map(k=>k.bez+k.name),/von F1 im Hauptverteiler/.test(L.find(x=>x.key==='h1').svg),/NaN|undefined/.test(all));
      const t=hrListe(S.heizraum).map(x=>x.n).join('|');E.push(['Ladepumpe','Außeneinheit','M-Bus-Zentrale','Gaskessel','Frischwasserstation','Heizkreispumpe 2'].filter(x=>!t.includes(x)));
      const H=S.heizraum,set=(k,v)=>{zeigeBlk('heiz');const e=document.querySelector(`[data-hr=${k}]`);if(e.type==='checkbox')e.checked=v;else e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}))};const p0=K('heiz').p;set('fws','4');set('wpKw','12');set('wpIn','25');set('wpAussen',false);E.push([hrListe(H).filter(x=>/Frischwasser/.test(x.n)).length,K('heiz').p>p0+5,calc(S).kreise[K('heiz').id].In>=32,/Außeneinheit/.test(hrListe(H).map(x=>x.n).join())]);
      K('heiz').p=30;set('pumpen','3');E.push(K('heiz').p);const M=S.motoren[0];zeigeBlk('m:'+M.id);const e=document.querySelector('[data-ms=p]');e.value='15';e.dispatchEvent(new Event('change',{bubbles:true}));const R=calc(S),k=K('m:'+M.id);E.push([k.p,R.kreise[k.id].Ib.toFixed(1)===msPlan(M).I1.toFixed(1),R.kreise[k.id].In]);return E}""")
    z = await f.evaluate("""async()=>{const S=state,H=S.heizraum,E=[],SL=k=>sheetList(S,calc(S)).filter(x=>x.key.startsWith(k)).map(x=>x.svg).join(''),L=()=>hrListe(H).map(x=>x.n+' '+x.d).join('|');const set=(q,v)=>{const e=document.querySelector(q);if(e.type==='checkbox')e.checked=v;else e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}))};
      zeigeBlk('heiz');set('[data-hr=zirk]',true);E.push([/Zeitschaltuhr/.test(L()),/Thermostat \\(Öffner/.test(L())]);set('[data-hr=zirkSt]','uhr');E.push([/Zeitschaltuhr/.test(L()),/Thermostat \\(Öffner/.test(L())]);set('[data-hr=zirkSt]','regler');E.push([/Zeitschaltuhr/.test(L()),/Ausg\\. A\\d/.test(SL('h')),/Zirkulation/.test(SL('h'))]);set('[data-hr=zirkSt]','wp');E.push(/Ausgang Zirkulation/.test(SL('h')));
      set('[data-hrls=gas]','16');set('[data-hrls=mbus]','10');set('[data-hr=fiTyp]','B');const r=hrSub(S).S2||null;E.push([/Gaskessel C16/.test(L()),/M-Bus-Zentrale C10/.test(L()),/30 mA, Typ B/.test(L()),/C16/.test(SL('h')),/30 mA Typ B/.test(SL('h1'))]);
      const k=abgang(S,'heiz'),ms=()=>calc(S).kreise[k.id].msgs.filter(m=>/Zuleitung ohne FI/.test(m.t)).map(m=>m.l);set('[data-abfi]','LS');E.push([k.geraet,ms(),(k.kabel='FROR',ms())]);k.kabel='FG16OR16';
      const M=S.motoren[0],q=abgang(S,'m:'+M.id),er=()=>calc(S).kreise[q.id].msgs.filter(m=>/FI/.test(m.t)).map(m=>m.l);q.geraet='LS';E.push(er());zeigeBlk('m:'+M.id);set('[data-ms=fi]',true);E.push([er(),/-F0/.test(SL('m:'))]);return E}"""); R('Heizraum-Werte änderbar, Zirkulation dreifach ansteuerbar, Zuleitung mit oder ohne FI', z == [[True, True], [True, False], [False, True, True], True, [True] * 5, ['LS', ['info'], ['warn']], ['err'], [['info'], True]], z)
    z = await f.evaluate("""async()=>{const S=state,L=sheetList(S,calc(S)),g=k=>L.find(x=>x.key===k),E=[];const h=g('h0').svg,e=g('e1').svg,b=g('b1').svg;E.push(hrSub(S,calc(S)).S.kreise.every(k=>h.includes('>'+k.bez+'<')),/von F1 im Hauptverteiler \\(Blatt 1\\)/.test(h),!/-K\\d</.test(h+e)&&/-Q0</.test(h)&&/-Q0</.test(e)&&/-Q0</.test(g('h1').svg)&&/>-Q0</.test(g('m:'+S.motoren[0].id+':1').svg)&&/Hauptschalter/.test(b),b.includes('→ Blatt '+g('h0').nr),b.includes('→ Blatt '+g('e1').nr),/von F2 im Hauptverteiler/.test(e));
      const M=S.motoren[0],alt=M.vorlage,a2=M.schutz;for(const s of ['mss','lsth'])for(const v in MS_VORL){M.vorlage=v;M.schutz=s;const R=msPlan(M),x=sheetList(S,calc(S)).find(x=>x.key==='e1').svg;const D=[...R.G.flatMap(G=>[G.pre[0].b]),'Q0'],A=msListe(M,R).map(x=>x.b);if(/NaN|undefined/.test(x)||new Set(A).size<A.length||!A.includes('Q0')||D.some(d=>!x.includes('>-'+d+'<')))E.push(v+s)}M.vorlage=alt;M.schutz=a2;
      zeigeBlk('kreise');blattWahl('e1');E.push(step);blattWahl('h0');E.push(step,BLATT);return E}"""); R('Einlinienschema mit Heizraum und Motoren, nur Automaten; jeder Verteiler mit Hauptschalter, alle 8 Motorvorlagen', z == [True] * 6 + ['motor', 'heiz', 'h0'], z)
    R('Haus, Heizraum und Motor in einem Plan, Abgänge folgen', t == ['bheddhhhmmm', True, ['F1Heizraum', 'F2Kompressor'], True, False, [], [4, True, True, False], 30, [15, True, 40]], t)
    t = await f.evaluate("""async()=>{const W=()=>new Promise(r=>setTimeout(r,150)),S=state,E=[],n=S.kreise.length;const B=dicoBoards(S,calc(S));E.push(B.map(b=>b.name),B[1].feedFrom===abgang(S,'heiz').id,B[1].groups.flatMap(g=>g.circuits).every(c=>/^hr:/.test(c.id)));zeigeBlk('heiz');document.querySelector('[data-teil=weg]').click();await W();E.push(hrDa(S),S.kreise.length-n,step);document.querySelector('#toasts .toast:last-child button').click();await W();E.push(hrDa(S),S.kreise.length-n);
      window.slpDruck=slpDruck=async()=>{};doPrint();E.push($('#print').querySelectorAll('svg').length===sheetList(S,calc(S)).length,/<b>Heizraum<\\/b>/.test($('#print').innerHTML));
      const A={...defaultState(),motor:{...msDefault(),bez:'Alt'}};delete A.motor.id;loadProject(JSON.stringify(A),'C:/x/a.slp');await W();E.push(sheetList(state,calc(state)).map(x=>x.key[0]).join(''),state.motoren[0].bez,'motor' in state);
      const H={...defaultState(),heizraum:{...hrDefault('wp')}};hrApply(H);const v=H.kreise.map(k=>k.bez+k.name).join();loadProject(JSON.stringify(H),'C:/x/h.slp');await W();E.push(sheetList(state,calc(state)).map(x=>x.key[0]).join(''),state.kreise.map(k=>k.bez+k.name).join()===v);document.querySelector('[data-add=haus]').click();await W();E.push(state.kreise.map(k=>k.name),hrOn(state));return E}""")
    R('Entfernen mit Rückgängig, Druck, DiCo-Verteiler, alte Motor- und Heizraum-Pläne', t == [['Hauptverteiler', 'Heizraum'], True, True, False, -1, 'kreise', True, 0, True, True, 'emmm', 'Alt', False, 'bhhh', True, ['Heizraum'], False], t)
    R('Dabei kein Programmfehler', not g.fehler and not await g.evaluate('__UNBEKANNT__'), g.fehler); await g.context.close()

async def eingebettet(b, U):
    print('Stromlaufplan in DiCo')
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('dico')"); await g.wait_for_timeout(2500); q = next(x for x in g.frames if '/dico-manager/' in x.url); await q.get_by_role('button', name='Verbinden').last.click(); await g.wait_for_timeout(1200)
    await q.evaluate("async()=>{const d=newDecl('a','el');S.decls.push(d);await DB.put('decls',d);await go('editor',{curId:d.id,tab:'allg'});await openSlp(d,'new')}"); ok = await warte(g, "!!IFR['dico-manager'].contentDocument.querySelector('#slpOverlay iframe')&&!IFR['dico-manager'].contentDocument.getElementById('slpWait')")
    e = next((x for x in g.frames if 'embed=1' in x.url), None); t = await e.evaluate("[EMBED,HTT.fs,state.kreise.length]") if e else None
    R('Stromlaufplan öffnet sich in DiCo', ok and t and t[0] and t[1] is None and not g.fehler, [ok, t, g.fehler])
    await e.click('#btnAssist'); await g.wait_for_timeout(300); t = await e.evaluate("[!!document.querySelector('.npm'),!!document.querySelector('.npm .tiles'),!!document.querySelector('.npm [data-npsel]')]"); await e.click('[data-npact=go]'); await g.wait_for_timeout(1500); n = await q.evaluate("(S.decls.at(-1).slpSheets||[]).length"); t.append(n > 1)
    R('Neuer Plan in DiCo: ohne Kundenauswahl, Blätter landen in der Erklärung', t == [True, True, False, True], [t, n]); await e.evaluate("state.kreise=[];renderEditor()")
    await e.evaluate("()=>{state.kreise.push(newKreis('licht',state.gruppen[0].id,1,'de'));saveState()}"); await g.wait_for_timeout(1500); n = await q.evaluate("(S.decls.at(-1).slp||{kreise:[]}).kreise.length"); R('Änderung am Plan kommt in der Erklärung an', n == 1, n)
    t = await q.evaluate("()=>{const K=(b,n,i)=>({id:i,bez:b,name:n}),d={mess:{elec:{rows:[{circ:'F1 Licht',riso:'500'},{circ:'F2 Wallbox',riso:'300'},{circ:'eigene Zeile',riso:'1'}]}}};messMitziehen(d,{kreise:[K('F1','Licht','a'),K('F2','Wallbox','b')]},{kreise:[K('F1','Wallbox','b'),K('F2','Licht','a')]});return d.mess.elec.rows.map(r=>r.circ+'='+r.riso)}"); R('Messwerte bleiben beim Neunummerieren beim richtigen Stromkreis', t == ['F2 Licht=500', 'F1 Wallbox=300', 'eigene Zeile=1'], t)
    t = await q.evaluate("()=>{const C=(id,name)=>({id,name}),d={mess:{elec:{rows:[{circ:'F1 Licht',riso:'500'}]}}};messMitziehen(d,{kreise:[]},{kreise:[]},[{name:'Hauptverteiler',groups:[{circuits:[C('a','F1 Licht')]}]}],[{name:'Hauptverteiler',groups:[{circuits:[C('h','F1 Heizraum'),C('a','F2 Licht')]}]},{name:'Heizraum',groups:[{circuits:[C('hr:x','F1 x')]}]}]);return d.mess.elec.rows[0].circ}"); R('Messwerte bleiben richtig, wenn der Heizraum dazukommt', t == 'Hauptverteiler: F2 Licht', t); await g.context.close()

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

async def einkauf(b, U):
    """Einkaufsarchiv und Gutschriften mit erfundenen Rechnungen."""
    print('Einkaufsarchiv')
    import io, zipfile
    def re_(piva, name, nr, td, zeilen, ddt='', datum='2025-03-05', an='01234567890'):
        L = ''.join(f"<DettaglioLinee><NumeroLinea>{i}</NumeroLinea>" + (f"<CodiceArticolo><CodiceTipo>X</CodiceTipo><CodiceValore>{c}</CodiceValore></CodiceArticolo>" if c else '') + f"<Descrizione>{t}</Descrizione>" + (f"<Quantita>{q}</Quantita><UnitaMisura>{e}</UnitaMisura>" if q else '') + f"<PrezzoUnitario>{p}</PrezzoUnitario><PrezzoTotale>{g}</PrezzoTotale><AliquotaIVA>22.00</AliquotaIVA></DettaglioLinee>" for i, (c, t, q, e, p, g) in enumerate(zeilen, 1))
        n = sum(float(z[5]) for z in zeilen)
        return f"""<?xml version="1.0" encoding="UTF-8"?><p:FatturaElettronica xmlns:p="x" versione="FPR12"><FatturaElettronicaHeader><CedentePrestatore><DatiAnagrafici><IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>{piva}</IdCodice></IdFiscaleIVA><Anagrafica><Denominazione>{name}</Denominazione></Anagrafica></DatiAnagrafici></CedentePrestatore><CessionarioCommittente><DatiAnagrafici><IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>{an}</IdCodice></IdFiscaleIVA></DatiAnagrafici></CessionarioCommittente></FatturaElettronicaHeader><FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><TipoDocumento>{td}</TipoDocumento><Data>{datum}</Data><Numero>{nr}</Numero></DatiGeneraliDocumento>{f'<DatiDDT><NumeroDDT>{ddt}</NumeroDDT><DataDDT>{datum}</DataDDT></DatiDDT>' if ddt else ''}</DatiGenerali><DatiBeniServizi>{L}<DatiRiepilogo><AliquotaIVA>22.00</AliquotaIVA><ImponibileImporto>{n:.2f}</ImponibileImporto><Imposta>{n*.22:.2f}</Imposta></DatiRiepilogo></DatiBeniServizi></FatturaElettronicaBody></p:FatturaElettronica>""".encode()
    mat = re_('11111111111', 'Muster Handel', '10', 'TD24', [('A1    1', 'Schraube klein', '100.00', 'PZ', '0.0337', '3.37'), ('K1', 'Kabel 3G1,5', '0.100', 'CHILOMETRI', '800.00', '80.00'), ('', 'LSCH. NR.  3177 VOM 03/02/2025', '', '', '0.00', '0.00')], 'EN_000011051')
    neu = re_('11111111111', 'Muster Handel', '11', 'TD01', [('A1    1', 'Schraube klein', '10.00', 'PZ', '0.05', '0.50')], datum='2026-01-07'); gs = re_('11111111111', 'Muster Handel', '12', 'TD04', [('K1', 'Kabel 3G1,5', '20.00', 'M', '0.80', '16.00')], datum='2026-02-01')
    z = io.BytesIO(); a = zipfile.ZipFile(z, 'w', zipfile.ZIP_DEFLATED)
    for n, x in {'a.xml': mat, 'b.xml': neu, 'c.xml': gs, 'd.xml': re_('22222222222', 'Gasthaus Muster', '5', 'TD01', [('', 'Menü', '2.00', '', '12.00', '24.00')]), 'e.xml': re_('33333333333', 'Monteur Muster', '1/RC', 'TD16', [('', 'Aushelfen', '1.00', '', '500.00', '500.00')]), 'f.xml': re_('01234567890', 'Test', 'R1', 'TD01', [('', 'Eigene', '1.00', '', '9.00', '9.00')], an='44444444444')}.items(): a.writestr('ordner/' + n, x)
    a.close()
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('lager')"); f = next(x for x in g.frames if '/angebote/' in x.url)
    await warte(g, "/Datenkern verbinden/.test(IFR.angebote.contentDocument.body.innerText)"); await f.get_by_role('button', name='Verbinden').first.click(); await g.wait_for_timeout(900); await f.evaluate("closeModal();LTAB='ek';go('lager')"); await g.wait_for_timeout(300)
    async def ein(js, *d):
        async with g.expect_file_chooser() as c: await f.evaluate(js)
        await (await c.value).set_files([{'name': n, 'mimeType': 'application/octet-stream', 'buffer': x} for n, x in d])
    v = await f.evaluate("[S.waren.length,S.bew.length]"); await ein("()=>{IM={docs:[],i:0,root:''};impDatei()}", ('Export.zip', z.getvalue())); ok = await warte(g, "!!IFR.angebote.contentDocument.querySelector('#ekGo')")
    t = await f.evaluate("[EKI.L.length,EG.R.length,EG.rc,r2(EKI.L.reduce((s,b)=>s+b.n,0)),EKI.L.map(b=>b.k)]"); R('ZIP gelesen: Eigenbeleg ausgelassen, eigene Rechnung nur fürs Archiv, Gutschrift abgezogen', ok and t == [4, 1, 1, 91.87, ['mat', 'mat', 'mat', 'essen']], t)
    await f.evaluate("egAlles()"); await g.wait_for_timeout(400); t = await f.evaluate("()=>{const A=ekArtikel(),s=A.find(a=>a.nr==='A1'),k=A.find(a=>a.nr==='K1');return [EKA.b[0].ls,s.min,s.max,s.ek,k.q,k.e,k.ek,EKA.b[0].z[0][5],S.waren.length,S.bew.length]}")
    R('Artikel mit genauem Preis, Kabel in Metern, Lieferscheine erkannt, nichts gebucht', t == [['EN11051', '3177'], 0.0337, 0.05, 0.05, 80, 'm', 0.8, 3.37] + v, t)
    t = await f.evaluate("async()=>{await shLaden();const n=S.docs.length;ARS='re';go('docs');DFILTER='AR';DSEARCH='';render();const M=$('#main'),r=[RAA.b.length,RAA.b[0].n,/nur lesbar/.test(M.innerText),M.querySelectorAll('.dlist tr').length,S.docs.length-n];raZeig(encodeURIComponent(RAA.b[0].id));r.push(document.querySelectorAll('#modal input,#modal textarea,#modal select,#mbody input').length,/Eigene/.test($('#mbody').innerText));closeModal();DFILTER='';LTAB='ek';go('lager');return r}"); R('Eigene Rechnung im Archiv: lesbar, ohne Bearbeitung, zählt nirgends', t == [1, 9, True, 2, 0, 0, True], t)
    t = await g.evaluate("()=>Object.values(window.__DATEIEN__).map(x=>x.p).filter(p=>/\\\\belege\\\\/.test(p)).map(p=>p.replace(/^.*?.belege./,'')).sort()"); s = await f.evaluate("[EKA.b.every(b=>b.f),RAA.b[0].f]")
    R('Originaldateien liegen nach Jahr und Art im Datenkern', len(t) == 6 and '2025\\Eigenbelege\\2025-03-05 Monteur Muster 1-RC.xml' in t and '2026\\Eingang\\2026-02-01 Muster Handel 12 Gutschrift.xml' in t and s == [True, '2025\\Ausgang\\2025-03-05 R1.xml'.join(['belege\\', ''])], [t, s])
    t = await f.evaluate("""async()=>{const z={k:'J2025',t:'Jahr 2025',von:'2025-01-01',bis:'2025-12-31'},o=stbZeitraeume;window.stbZeitraeume=()=>[z];STB_Z='J2025';let l='';const b=zipBauen;window.zipBauen=F=>{l=F;return b(F)};await stbErstellen('J2025');window.zipBauen=b;window.stbZeitraeume=o;closeModal();const L=new TextDecoder().decode(l.find(x=>x.name==='Liste.csv').data);return [l.map(x=>x.name).sort(),/EINGANGSRECHNUNGEN/.test(L),/Summe;;;;;;107,37;23,62;130,99/.test(L),/EIGENE RECHNUNGEN AUS DEM ARCHIV/.test(L)]}""")
    R('Steuerberater-Paket mit Originalen, Eigenbeleg und Summen', t == [['Eigenbelege Reverse Charge/2025-03-05 Monteur Muster 1-RC.xml', 'Eigene Rechnungen Archiv/2025-03-05 R1.xml', 'Eingangsrechnungen/2025-03-05 Gasthaus Muster 5.xml', 'Eingangsrechnungen/2025-03-05 Muster Handel 10.xml', 'Liste.csv'], True, True, True], t)
    t = await g.evaluate("async()=>{SUCHE.idx=null;await sucheIndex();const q=x=>sucheTreffer(x).map(e=>e.art);return [q('muster handel 3177'),q('101,71'),q('archiv r1')]}"); R('Suche Strg+K findet Eingangsrechnung, Lieferschein-Nummer, Betrag und Archiv', t == [['Eingangsrechnung'], ['Eingangsrechnung'], ['Archiv-Rechnung']], t)
    t = await g.evaluate("""async()=>{cfg.settings.sichZweit='E:\\\\Stick';await sicherungMachen(false);const P=()=>Object.values(window.__DATEIEN__).map(x=>x.p),n=r=>P().filter(p=>r.test(p)).length,a=[n(/sicherung.belege.20/),n(/taeglich.*belege/),n(/^E:.Stick.HTT-Belege.20/)];const L=window.__LOG__.length;await sicherungMachen(false);cfg.settings.sichZweit='';return [...a,window.__LOG__.slice(L).filter(x=>/belege/i.test(x)).length]}"""); R('Belege werden gesichert, aber nur einmal kopiert', t == [6, 0, 6, 0], t)
    await ein("()=>{IM={docs:[],i:0,root:''};impDatei()}", ('Export.zip', z.getvalue()), ('kostenarten.csv', 'MwSt-Nr;Kostenart\n22222222222;Sonstiges'.encode())); await g.wait_for_timeout(500); t = await f.evaluate("()=>{const r=[EKI.L.length+EG.R.length,EG.alt+EG.raAlt,EKA.b.find(b=>b.p==='22222222222').k];closeModal();return r}"); R('Zweites Einlesen verdoppelt nichts, Kostenarten-Liste gilt', t == [0, 5, 'sonst'], t)
    t = await f.evaluate("()=>{const E=[];for(const s of ['b','a','u']){EKF.s=s;for(const q of ['','EN 11051','schraube']){LSUCH=q;render();E.push(document.querySelectorAll('#main .card tr').length)}}LSUCH='';ekVerlauf(ekArtikel().find(a=>a.nr==='A1').k);const n=S.items.length;ekKatalog(ekArtikel().find(a=>a.nr==='A1').k);return [E,S.items.length-n,S.items.at(-1).ek]}"); R('Suche nach Lieferschein und Artikel, Übernahme in den Katalog', t == [[5, 2, 3, 3, 2, 2, 4, 4, 4], 1, 0.05], t)
    await f.evaluate("()=>{S.ekAb='2020-01-01';save()}")
    await ein("()=>{IM={docs:[],i:0,root:''};impDatei()}", ('gs.xml', gs)); await g.wait_for_timeout(400); t = await f.evaluate("()=>{$('#imO').value='mag';const h=/aus dem Lager genommen/.test($('#mbody').innerText);impBuchen();closeModal();const b=S.bew.at(-1);return [h,b.menge,b.ek,b.art,S.waren.at(-1).b,S.waren.at(-1).kat]}"); R('Gutschrift nimmt Material aus dem Lager', t == [True, -20, 0.8, 'ab', -16, 'mat'], t)
    t = await f.evaluate("""()=>['ROHR ISOL. 6MM 16 50MT','GUAINA SPIRAL DIAM.20 MT10','PROFILATO 47X37X3300MM','INOX ROHR 22X1,2 6MT','HT ROHR 1 MUFFE 2,00MT 75','GEWEBEBAND 48MM X 50M','PATCH CORD RJ45 5 MT','ROHRSCHELLE 3/4','KABELTROMMEL 3G1,5 15M','TERM.BUSS.ISOL.NERO 6 L 12 M'].map(emAuto)"""); R('Meterware am Text erkannt, Muffenrohr und Klebeband bleiben Stück', t == [50, 10, 3.3, 6, 0, 0, 0, 0, 0, 0], t)
    rolle = re_('11111111111', 'Muster Handel', '20', 'TD01', [('R50', 'ROHR ISOL. 6MM 16 50MT', '2.00', 'N', '100.00', '200.00')], datum='2026-03-01')
    await ein("()=>{IM={docs:[],i:0,root:''};impDatei()}", ('r.xml', rolle)); await g.wait_for_timeout(400); t = await f.evaluate("""async()=>{$('#imO').value='mag';impBuchen();closeModal();await new Promise(r=>setTimeout(r,200));const b=S.bew.at(-1),A=()=>ekArtikel().find(a=>a.nr==='R50'),a=A(),r=[b.menge,b.ek,lgItem(b.item).e,a.q,a.e,a.ek,a.stk,EKA.b.at(-1).z[0].slice(2,5)];ekVerlauf(a.k);$('#ekLm').value='';ekLaenge(a.k);const c=A();closeModal();return [...r,c.q,c.e,c.ek]}""")
    R('Rolle wird zu Metern in Lager und Archiv, Original bleibt, umstellbar', t == [100, 2, 'm', 100, 'm', 2, 2, [2, 'Stk', 100], 2, 'Stk', 100], t)
    await ein("()=>{IM={docs:[],i:0,root:''};impDatei()}", ('es.xml', re_('55555555555', 'Pizzeria Muster', '8', 'TD01', [('', 'Pizza', '1.00', '', '10.00', '10.00')]))); await g.wait_for_timeout(400); t = await f.evaluate("async()=>{const n=S.bew.length;impBuchen();closeModal();await new Promise(r=>setTimeout(r,200));return [S.bew.length-n,S.waren.at(-1).kat,EKA.b.at(-1).k,EKA.b.length]}"); R('Essensrechnung: nur Ausgabe, kein Lager, auch im Archiv', t == [0, 'essen', 'essen', 6], t)
    # Gemeinsamer Eingang: Lieferschein, Sammelrechnung, neuer Preis
    await f.evaluate("""()=>{S.ekAb='2027-01-01';S.bew=[];S.ls=[];S.waren=[];S.ekNeu={};const l=S.lief.find(x=>x.piva==='11111111111')||(S.lief.push({id:'lm',name:'Muster Handel',piva:'11111111111'}),S.lief.at(-1));window.LM=l.id;S.items.push({id:'KX1',g:'elektro',n:{de:'Kabel X',it:'',en:''},e:'m',ek:1,kIn:true});S.artMap=S.artMap||{};S.artMap[l.id+'|X1']='KX1';
      IM={docs:[{src:'pdf',file:'ls.pdf',liefId:l.id,nr:'EN 1900',d:'2027-01-05',art:'ls',lines:[{t:'Kabel X',code:'X1',q:100,e:'m',ep:0,mat:true}]}],i:0,root:''};impDraw();$('#imO').value='mag';impBuchen();closeModal()}""")
    sam = re_('11111111111', 'Muster Handel', '77', 'TD24', [('', 'LSCH. NR. 1900 VOM 05/01/2027', '', '', '0.00', '0.00'), ('X1', 'Kabel X', '100.00', 'M', '1.20', '120.00'), ('', 'LSCH. NR. 1901 VOM 08/01/2027', '', '', '0.00', '0.00'), ('Y1', 'Dose Y', '5.00', 'PZ', '2.00', '10.00')], datum='2027-01-31')
    ess = re_('22222222222', 'Gasthaus Muster', '9', 'TD01', [('', 'Menü', '1.00', '', '12.00', '12.00')], datum='2027-01-12')
    await ein("()=>{IM={docs:[],i:0,root:''};impDatei()}", ('a.xml', sam), ('b.xml', ess), ('c.xml', re_('11111111111', 'Muster Handel', '5', 'TD01', [('Z1', 'Alt', '1.00', 'PZ', '3.00', '3.00')], datum='2026-12-01'))); ok = await warte(g, "!!IFR.angebote.contentDocument.querySelector('#ekGo')")
    t = await f.evaluate("[EG.B.length,EG.B.map(D=>D.lsLink.length),EG.B.find(D=>D.nr==='77').lines.filter(l=>l.on).map(l=>l.code),EKI.L.length]"); R('Eingang: Stichtag trennt, Lieferschein gefunden, nur Fehlendes wird gebucht', ok and t == [2, [0, 1], ['Y1'], 1], t)
    await f.evaluate("egAlles()"); await g.wait_for_timeout(500); t = await f.evaluate("()=>[S.bew.map(b=>[lgItem(b.item).n,b.menge,b.ek]),S.waren.map(w=>[w.beleg,w.b,w.kat]),S.ls.map(l=>!!l.re),(S.ekNeu.KX1||{}).ek,itemById('KX1').ek]")
    R('Sammelrechnung: Menge nur einmal, Preis und Ausgabe ergänzt, neuer Preis nur als Vorschlag', t == [[['Kabel X', 100, 1.2], ['Dose Y', 5, 2]], [['9', 12, 'sonst'], ['77', 130, 'mat']], [True], 1.2, 1], t)
    t = await f.evaluate("""()=>{IM={docs:[{src:'pdf',file:'ls2.pdf',liefId:LM,nr:'1901',d:'2027-01-08',art:'ls',lines:[{t:'Dose Y',code:'Y1',q:5,e:'Stk',ep:0,mat:true}]}],i:0,root:''};impDraw();const h=/nichts doppelt gebucht/.test($('#mbody').innerText);impBuchen();closeModal();ekNeuModal();ekNeuOk(true);return [h,S.bew.length,!!S.ls.at(-1).re,itemById('KX1').ek,ekNeuListe().length]}"""); R('Später gescannter Lieferschein bucht nicht doppelt, Preis nach Bestätigung im Katalog', t == [True, 2, True, 1.2, 0], t)
    await g.wait_for_timeout(300); await ein("()=>{IM={docs:[],i:0,root:''};impDatei()}", ('a.xml', sam), ('b.xml', ess)); await g.wait_for_timeout(500); t = await f.evaluate("()=>{const r=[EG.B.length,EG.alt];egZu();return r}"); R('Noch einmal eingelesen: nichts Neues', t == [0, 2], t)
    t = await f.evaluate("""async()=>{const w=S.waren.find(w=>w.beleg==='77'),n=EKA.b.length;weLoeschen(w.id);DLG.yes();await new Promise(r=>setTimeout(r,300));closeModal();return [S.waren.length,S.bew.map(b=>lgItem(b.item).n),S.ls.map(l=>!!l.re),n-EKA.b.length]}"""); R('Beleg löschen entfernt Ausgabe, Lager und Archiv', t == [1, ['Kabel X'], [False, False], 1], t)
    R('Dabei kein Programmfehler', not g.fehler, g.fehler); await g.context.close()

async def lagerpreise(b, U):
    print('Lagerpreise: ältester zuerst')
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('lager')"); f = next(x for x in g.frames if '/angebote/' in x.url)
    await warte(g, "/Datenkern verbinden/.test(IFR.angebote.contentDocument.body.innerText)"); await f.get_by_role('button', name='Verbinden').first.click(); await g.wait_for_timeout(900)
    await f.evaluate("""()=>{closeModal();S.kunden.push({id:'k1',name:'Testkunde',lang:'de',land:'IT'});const d={id:'pr1',root:'pr1',typ:'AB',nr:'AB-1',datum:today(),kundeId:'k1',lang:'de',status:'offen',iva:22,rabatt:0,betreff:'T',pos:[{id:'p1',kind:'f',e:'Stk',text:'Pos',menge:1,ep:500}],textIds:[],log:[]};S.docs.push(d);
      window.K=lgKey('Testrohr','m');window.neu=()=>{S.bew=[];save()};window.Z=(d,q,ek,x)=>bewAdd({d,ort:'mag',item:K,menge:q,ek,art:'zu',...x});window.A=(d,q,x)=>{bewAdd({d,ort:'mag',item:K,menge:-q,art:'ab',...x});return fifoSumme(fifo().K[S.bew.at(-1).id])};window.R=o=>{const r=lgRows(o||'mag').find(r=>r.item===K);return r?[r.q,r.wert,r.ekA,r.ekL]:null}}""")
    t = await f.evaluate("()=>{neu();Z('2026-01-10',100,2);Z('2026-03-10',100,3);const a=A('2026-04-01',60),r1=R(),b=A('2026-04-02',60),r2_=R();return [a,r1,b,r2_]}"); R('Entnahme nimmt den ältesten Preis, danach den nächsten', t == [120, [140, 380, 2, 3], 140, [80, 240, 3, 3]], t)
    t = await f.evaluate("()=>{Z('2025-12-01',50,1);const b=S.bew.filter(b=>b.menge<0).map(b=>fifoSumme(fifo().K[b.id]));return [b,R()]}"); R('Nachgetragener älterer Beleg wirkt auf spätere Entnahmen', t == [[70, 120], [130, 360, 2, 3]], t)
    t = await f.evaluate("()=>{neu();Z('2026-01-10',10,2);Z('2026-03-10',10,3);bewAdd({d:'2026-04-01',ort:'mag',item:K,menge:-15,ek:3,art:'um',text:'x'});bewAdd({d:'2026-04-01',ort:'b:pr1',item:K,menge:15,ek:3,art:'um',text:'x'});const a=[R(),R('b'),lagerKosten('pr1')];bewAdd({d:'2026-04-05',ort:'b:pr1',item:K,menge:-5,art:'um',text:'x'});bewAdd({d:'2026-04-05',ort:'fz',item:K,menge:5,art:'um',text:'x'});const P=projects().find(p=>p.root==='pr1');return [...a,R('fz'),R('b'),lagerKosten('pr1'),nkStats(P).im]}"); R('Umbuchen nimmt den Preis mit, Projekt bekommt die Kosten', t == [[5, 15, 3, 3], [15, 35, 2, 3], 35, [5, 10, 2, 3], [10, 25, 2, 3], 25, 25], t)
    t = await f.evaluate("()=>{neu();const a=A('2026-01-01',5);Z('2026-01-10',10,2);const r=R();neu();Z('2026-01-10',10,2);Z('2026-02-10',10,3);const g=A('2026-03-01',4,{ek:3,text:'Gutschrift 1'}),r2_=R();Z('2026-04-01',7,9,{ref:'w1'});const v=A('2026-04-01',7,{text:'direkt verbraucht',ref:'w1'});return [r,g,r2_,v,R()]}"); R('Zu früh Abgebuchtes, Gutschrift und direkter Verbrauch richtig bewertet', t == [[5, 10, 2, 2], 12, [16, 38, 2, 3], 63, [16, 38, 2, 9]], t)
    t = await f.evaluate("()=>[fifoWert([{q:10,ek:2},{q:10,ek:3}],15),fifoWert([{q:10,ek:2},{q:10,ek:3}],22),fifoWert([{q:10,ek:2}],0)]"); R('Inventurwert: Fehlendes ist das Älteste', t == [40, 56, 0], t)
    await f.evaluate("()=>{for(const t of ['mag','b','bew']){LTAB=t;go('lager');render()}nkView('pr1');closeModal()}"); R('Dabei kein Programmfehler', not g.fehler, g.fehler); await g.context.close()

async def monat(b, U):
    """Monats-Assistent für den Steuerberater: Erinnerung, Dateien, Paket, geschickt, nachreichen."""
    print('Monats-Assistent Steuerberater')
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('angebote')"); f = next(x for x in g.frames if '/angebote/' in x.url)
    await warte(g, "/Datenkern verbinden/.test(IFR.angebote.contentDocument.body.innerText)"); await f.get_by_role('button', name='Verbinden').first.click(); await g.wait_for_timeout(1500)
    dat = "const _D=Date;window.__t='2027-01-03';Date=class extends _D{constructor(...a){a.length?super(...a):super(window.__t+'T10:00:00')}static now(){return new _D(window.__t+'T10:00:00').getTime()}}"
    await f.evaluate("()=>{closeModal();const s=document.createElement('script');s.textContent=" + json.dumps(dat) + ";document.body.appendChild(s)}")
    t = await f.evaluate("()=>{const r=[];for(const d of ['2026-12-31','2027-01-01','2027-01-06','2027-01-10','2027-01-14']){window.__t=d;const h=smHeute();r.push(h.length?h[0].farbe:'-')}r.push(smHeute()[0].text);window.__t='2027-01-03';return r}")
    R('Erinnerung ab dem 1., dringend ab dem 10., Mail bis 12.', t == ['-', 'gelb', 'orange', 'rot', 'rot', 'Unterlagen Dezember 2026 für den Steuerberater: 0 von 4 fertig, seit 2 Tagen überfällig'], t)
    F_ = lambda n, d: {'name': n, 'mimeType': 'application/octet-stream', 'buffer': d}
    await f.evaluate("smStart()"); await f.set_input_files('#smF', [F_('Auszug.csv', b'Datum;Beschreibung;Betrag\n02.12.2026;Huber;100,00')]); await g.wait_for_timeout(300)
    await f.evaluate("()=>{SM.i=1;smKein('karte',true);SM.i=2;smKein('ausland',true);SM.i=3;smDraw()}"); await f.set_input_files('#smF', [F_('Maut.jpg', b'abc'), F_('Essen.jpg', b'def'), F_('Maut.jpg', b'abc')]); await g.wait_for_timeout(400)
    t = await f.evaluate("()=>{const m=smDat('2026-12');return [m.f.konto.map(x=>x.f),m.f.belege.length,smOffen('2026-12').length,smHeute()[0].text]}")
    R('Dateien abgelegt, doppelte nur einmal, Liste vollständig', t == [['belege\\2026\\Steuerberater\\2026-12 Kontoauszug Auszug.csv'], 2, 0, 'Unterlagen Dezember 2026 für den Steuerberater: alles da, noch schicken, Mail bis 12.1.2027'] or (t[1:3] == [2, 0] and 'alles da' in t[3]), t)
    t = await f.evaluate("""async()=>{smDat('2026-12').f.belege[0].t='Maut A22';S.settings.stbMail='kanzlei@example.com';SM.i=99;smDraw();let L;const b=zipBauen;window.zipBauen=F=>{L=F;return b(F)};await smPaket();window.zipBauen=b;const u=new TextDecoder().decode(L.at(-1).data),vor=!!smDat('2026-12').sent;smGeschickt();return [L.length,/Maut A22/.test(u)&&/Nexi-Auszug;keine in diesem Monat/.test(u),STB_MAIL.an,/2 Dateien/.test(STB_MAIL.b),vor,smDat('2026-12').sent,smHeute().length]}""")
    R('Paket mit Übersicht und Mail, geschickt erst nach Bestätigung', t == [4, True, 'kanzlei@example.com', True, False, '2027-01-03', 0], t)
    await f.evaluate("()=>{SM.i=2;smDraw()}"); await f.set_input_files('#smF', [F_('Loxone.pdf', b'%PDF')]); await g.wait_for_timeout(300)
    t = await f.evaluate("""async()=>{const h=smHeute().map(x=>x.text);let L;const b=zipBauen;window.zipBauen=F=>{L=F;return b(F)};SM.i=99;smDraw();await smPaket();window.zipBauen=b;smGeschickt();return [h,L.map(x=>x.name),smHeute().length]}""")
    R('Nachreichen schickt nur das neue Dokument', t[0] == ['Steuerberater Dezember 2026: 1 Dokument nachzureichen'] and len(t[1]) == 2 and 'Loxone' in t[1][0] and t[2] == 0, t)
    await f.evaluate("()=>{SM.i=0;smDraw();return smBilanz('konto',0)}"); await g.wait_for_timeout(800); j = next(x for x in g.frames if '/jahresbilanz/' in x.url)
    t = await j.evaluate("()=>[location.hash,document.querySelector('#bPrev').innerText]"); R('Kontoauszug geht in die Vorschau der Jahresbilanz', t[0] == '#kontoauszug' and 'Auszug.csv' in t[1], t)
    R('Dabei kein Programmfehler', not g.fehler, g.fehler); await g.context.close()

def paradox(felder, zeilen):
    """Kleine Paradox-Tabelle (Version 7) für den Test bauen. felder: [(Name, Typ, Länge)], Typ A Text, N Zahl, S kurz, D Datum, L Ja/Nein, M Memo (kurz, in der Zeile)."""
    import struct, datetime
    TYP = {'A': 1, 'N': 6, 'S': 3, 'D': 2, 'L': 9, 'M': 12}; GR = {'N': 8, 'S': 2, 'D': 4, 'L': 1}
    F = [(n, TYP[t], GR.get(t, l), t) for n, t, l in felder]; rs = sum(f[2] for f in F); hs = 2048; bs = 4
    def w(t, g, v):
        if v in (None, ''): return bytes(g)
        if t == 'A': return str(v).encode('cp1252')[:g].ljust(g, b'\0')
        if t == 'S': return struct.pack('>H', v + 0x8000)
        if t == 'L': return bytes([0x81 if v else 0x80])
        if t == 'D': return struct.pack('>I', (datetime.date.fromisoformat(v) - datetime.date(1, 1, 1)).days + 1 + 0x80000000)
        if t == 'N': r = struct.pack('>d', v); return bytes([r[0] | 0x80]) + r[1:] if v >= 0 else bytes(255 - c for c in r)
        r = v.encode('cp1252'); return r.ljust(g - 10, b'\0') + struct.pack('<IIH', 0, len(r), 1)
    h = bytearray(hs); struct.pack_into('<HHBBI', h, 0, rs, hs, 0, bs, len(zeilen)); struct.pack_into('<HH', h, 0xC, 1, 1); struct.pack_into('<H', h, 0x21, len(F)); h[0x39] = 0xC; p = 0x78
    for f in F: h[p] = f[1]; h[p + 1] = f[2]; p += 2
    p += 4 + 4 * len(F) + 261
    for f in F: e = f[0].encode('cp1252') + b'\0'; h[p:p + len(e)] = e; p += len(e)
    d = b''.join(b''.join(w(f[3], f[2], z.get(f[0])) for f in F) for z in zeilen); assert len(d) < bs * 1024 - 6
    return bytes(h) + (struct.pack('<HHh', 0, 0, len(d) - rs) + d).ljust(bs * 1024, b'\0')

async def uebernahme(b, U):
    """Alte Daten übernehmen: SHM-Tabellen, Lieferscheine und Zählung (erfundene Daten)."""
    print('Alte Daten übernehmen (SHM, Lieferscheine, Magazin)')
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('lager')"); f = next(x for x in g.frames if '/angebote/' in x.url)
    await warte(g, "/Datenkern verbinden/.test(IFR.angebote.contentDocument.body.innerText)"); await f.get_by_role('button', name='Verbinden').first.click(); await g.wait_for_timeout(1500)
    P = lambda nr, a, d, n, **x: {'Belegnummer': nr, 'Belegart': a, 'Belegdatum': d, 'Projektnummer': 'P24-0001', 'Identnummer': '1', 'Name 1': 'Muster Bau', 'Text': 'Bad Muster', 'Gesamtbetrag Netto': n, 'Gesamtbetrag Brutto': n * 1.22, 'Erledigt': 'X', **x}
    proj = paradox([('Belegnummer', 'A', 12), ('Belegart', 'S', 0), ('Belegdatum', 'D', 0), ('Projektnummer', 'A', 12), ('Stammbeleg', 'A', 12), ('Identnummer', 'A', 10), ('Name 1', 'A', 30), ('Name 2', 'A', 30), ('Text', 'A', 40), ('Gesamtbetrag Netto', 'N', 0), ('Gesamtbetrag Brutto', 'N', 0), ('Erledigt', 'A', 1)],
        [P('P24-0001', 0, '2024-02-01', 0), P('A24-0001', 1, '2024-02-02', 110), P('U24-0001', 2, '2024-03-01', 110), P('G24-0001', 5, '2024-04-01', -50), P('Z99-9999', 3, '2024-04-01', 10)])
    Q = lambda i, a, t, m, ep, s, **x: {'LinkNr': 'U24-0001', 'LfdNr': i, 'PosArt': a, 'Position': str(i), 'Text': t, 'Menge': m, 'Einheit': 'Stk' if m else '', 'Einzelpreis Netto': ep, 'Summe Nettopreis': s, **x}
    pos = paradox([('LinkNr', 'A', 12), ('LfdNr', 'S', 0), ('PosArt', 'A', 1), ('Position', 'A', 8), ('Text', 'M', 120), ('Langtext', 'M', 20), ('Menge', 'N', 0), ('Einheit', 'A', 5), ('Einzelpreis Netto', 'N', 0), ('Rabatt-Prozent', 'N', 0), ('Summe Nettopreis', 'N', 0), ('Identnummer', 'A', 12), ('EK-Preis', 'N', 0), ('Alternativ', 'L', 0), ('Eventual', 'L', 0)],
        [Q(2, 'A', "{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\f0 T\\'fcr wei\\'df\\par zwei}", 2, 55, 110, **{'EK-Preis': 30.5, 'Identnummer': 'X1'}), Q(1, 'I', 'Titel', 0, 0, 110), Q(3, 'U', 'Teil', 4, 5, 20)])
    adr = paradox([('Identnummer', 'A', 10), ('Adress-Art', 'A', 1), ('Name 1', 'A', 30), ('Ort', 'A', 20), ('UStIdNr', 'A', 14), ('Kunden-Nr', 'A', 10), ('Stichwort 2', 'A', 20), ('Telefon', 'A', 16)],
        [{'Identnummer': '1', 'Adress-Art': 'K', 'Name 1': 'Muster Bau', 'UStIdNr': '09876543210', 'Kunden-Nr': 'ABC1234', 'Telefon': '0473'}, {'Identnummer': '2', 'Adress-Art': 'K', 'Name 1': 'Gleich'}, {'Identnummer': '3', 'Adress-Art': 'K', 'Name 1': 'Gleich'}, {'Identnummer': '4', 'Adress-Art': 'L', 'Name 1': 'Lieferant'}])
    xl = lambda n, A: f.evaluate("async([n,A])=>{const X=await libLoad('../_vendor/xlsx.full.min.js','XLSX'),w=X.utils.book_new();X.utils.book_append_sheet(w,X.utils.aoa_to_sheet(A),n);return [...new Uint8Array(X.write(w,{type:'array',bookType:'xlsx'}))]}", [n, A])
    KZ = ['Fach', 'Artikel', 'Nummer', 'Lieferant', 'Einheit', 'Soll', 'Gezählt', 'Differenz', 'Einkauf je Einheit', 'Wert Differenz', 'Notiz', 'Hinweis']; Z = lambda n, c, s, q, p: ['Regal A', n, c, 'MEB', 'Stk', s, q, '', p, '', '', '']
    zl = bytes(await xl('Alle Artikel', [KZ, Z('Dose', 'D1', 10, '', 2), Z('Dose', 'D2', 5, 4, 3), Z('Weg', 'W', 3, 0, 10), Z('Rest', 'R', 0, '', 1)])); ls = bytes(await xl('Lieferscheine', [['Datum', 'Lieferant', 'Lieferschein', 'Auftrag oder Notiz', 'Material', 'Einkauf netto'], ['01.03.2024', 'MEB', '4711', 'U24-0001, Rest offen', '10 Dosen', 20.5], ['02.03.2024', 'MEB', '4712', 'offen', '1 Zeilen', '']]))
    D_ = lambda n, d: {'name': n, 'mimeType': 'application/octet-stream', 'buffer': d}
    await f.evaluate("ueStart()"); await f.set_input_files('#ueF', [D_('PROJEKT.DB', proj), D_('PROPOS.DB', pos), D_('PROPOS.MB', b'x'), D_('ADRESSEN.DB', adr), D_('Zählung Magazin.xlsx', zl), D_('Lieferscheine Lieferanten.xlsx', ls)]); await g.wait_for_timeout(1200)
    t = await f.evaluate("[UE.err,UE.shm.B.length,UE.shm.B[3].n,UE.shm.B[1].d,UE.shm.Z['U24-0001'].map(z=>z[2]),UE.shm.Z['U24-0001'][1][9],UE.shm.KD.map(k=>k.piva+k.sdi+k.tel),UE.lg.R.length,UE.ls.R.length]")
    R('SHM-Tabellen, Zählung und Lieferscheine gelesen', t == ['', 4, -50, '2024-02-02', ['Titel', 'Tür weiß\nzwei', 'Teil'], 30.5, ['09876543210ABC1234', '', ''], 4, 2], t)
    n0 = await f.evaluate("[S.docs.length,S.kunden.length]"); await f.evaluate("ueGo()"); await g.wait_for_timeout(900)
    t = await f.evaluate("([d,k])=>[S.docs.length-d,S.kunden.length-k,document.querySelectorAll('#main .plist tr').length,S.invLauf.rows.map(r=>[r.n,r.s,r.q]).sort((a,b)=>a[0].localeCompare(b[0])),r2(lgRows('mag').reduce((s,r)=>s+r.wert,0)),SHM.ls.length]", n0)
    R('Archiv, Kunden, Soll und Inventur angelegt, keine Belege gebucht', t == [0, 3, 2, [['Dose · D1', 10, None], ['Dose · D2', 5, 4], ['Weg', 3, 0]], 65, 2], t)
    t = await f.evaluate("async()=>{shProj('P24-0001','ueb');let a=$('#main').innerText;shProj('P24-0001','ls');a+=$('#main').innerText;await shBeleg('U24-0001');const b=$('#mbody');return [/U24-0001/.test(a)&&/4711/.test(a)&&!/4712/.test(a),/Tür weiß/.test(b.innerText),b.querySelectorAll('.shu[hidden]').length,b.querySelectorAll('input,textarea,select').length]}"); R('Projekt mit Belegen und Lieferscheinen, nur lesbar', t == [True, True, 1, 0], t)
    t = await g.evaluate("async()=>{SUCHE.idx=null;await sucheIndex();const q=x=>sucheTreffer(x).map(e=>e.art);return [q('A24-0001'),q('4711')]}"); R('Suche Strg+K findet SHM-Belege und Lieferscheine', t == [['SHM-Angebot'], ['Lieferschein Lieferant']], t)
    await f.evaluate("shProj('P24-0001','ueb')"); await f.set_input_files('#shF', [D_('DiCo 2024-01.pdf', b'%PDF1'), D_('POS Muster.pdf', b'%PDF2'), D_('Auftrag unterschrieben.pdf', b'%PDF3'), D_('DiCo 2024-01.pdf', b'%PDF1')]); await g.wait_for_timeout(500)
    t = await f.evaluate("()=>{const d=shmP('P24-0001').dok,o=[d.map(x=>x.k),d[0].f,S.docs.length];shProj('P24-0001','ueb');return [...o,/DiCo 2024-01/.test($('#main').innerText),seiteJetzt()]}"); da = await g.evaluate("()=>Object.values(window.__DATEIEN__).filter(x=>/HTT Projekte.*P24-0001.*Dokumente.[^.]/.test(x.p)).length")
    R('Eigene Dokumente beim SHM-Projekt, Art erkannt, doppelte nur einmal', t == [['dico', 'pos', 'auftrag'], '@P24-0001\\Dokumente\\DiCo 2024-01.pdf', n0[0], True, 'projekt'] and da == 3, [t, da])
    await f.evaluate("ueStart()"); await f.set_input_files('#ueF', [D_('Zählung Magazin.xlsx', bytes(await xl('Alle Artikel', [KZ, Z('Dose', 'D1', 10, 7, 2), Z('Dose', 'D2', 5, 4, 3), Z('Weg', 'W', 3, 0, 10)])))]); await g.wait_for_timeout(500)
    t = await f.evaluate("async()=>{await ueGo();const v=invStand();window.pdfDesktop=()=>{};invAbschluss();const w=r2(lgRows('mag').reduce((s,r)=>s+r.wert,0)),i=S.inventuren.at(-1);invLoeschen(i);FIFO_C=null;return [v.f,v.n,w,i.quelle,lgRows('mag').length]}")
    R('Neue Zählung ergänzt, Abschluss bucht das Gezählte, alles rücknehmbar', t == [3, 3, 26, 'ue', 0], t)
    t = await f.evaluate('''async()=>{const O=[];SHM.b.push({nr:'U24-0002',d:'2024-05-01',a:2,p:'P24-0001',s:'',kd:'1',k:'Muster Bau',t:'Heizung',n:1000.01,b:1100.01,x:0},{nr:'U24-0003',d:'2024-05-02',a:2,p:'P24-0001',s:'',kd:'1',k:'Muster Bau',t:'Anderes',n:50,b:61,x:0},{nr:'R24-0002',d:'2024-06-01',a:5,p:'P24-0001',s:'U24-0002',kd:'1',k:'Muster Bau',t:'',n:400,b:440,x:1},{nr:'R24-0003',d:'2024-06-02',a:5,p:'P24-0001',s:'',kd:'1',k:'Muster Bau',t:'',n:20,b:22,x:1});
      SHMZ['U24-0002']=[['1','I','Titel',0,'',0,0,1000.01,'',0,''],['1.1','A','Kessel',1,'Stk',900,0,900,'',0,10],['1.2','L','Arbeit',2,'Std.',50.004,0,100.01,'',0,10],['1.3','A','Wunsch',1,'Stk',70,0,0,'',0,10],['1.4','A','leer',0,'Stk',70,0,0,'',0,10]];SHMZ['U24-0002'][3][1]='Ae';SHMZ['R24-0002']=[['1','A','x',1,'Stk',400,0,400,'',0,10]];
      const um=()=>r2(umsatzJahr(2024).reduce((a,b)=>a+b,0)),u0=um();await shWeiter();O.push(SW_.L.map(x=>[x.u.nr,x.an,x.iva,x.R.map(r=>r.an)]));SW_.L.find(x=>x.u.nr==='U24-0002').an=true;await shWGo();const d=S.docs.find(x=>x.shm==='U24-0002');
      O.push([totals(d).basis,totals(d).brutto,d.pos.map(p=>p.kind+(p.opt?'o':'')+(p.e||'')).join(' '),um()===u0,shOffen().length,verrInv(d.root),projStats(projects().find(p=>p.root===d.root)).offen]);convert(d.id,'RE');const r=S.docs.at(-1);O.push([r.sub,totals(r).basis,totals(r).brutto,r.shm===undefined&&r.shmRe===undefined,/SHM/.test($('#main').innerText)]);S.docs=S.docs.filter(x=>x!==r&&x!==d);O.push(shOffen().length);closeModal();return O}''')
    R('SHM-Auftrag auf Wunsch weitergeführt, alte Rechnung wird abgezogen und zählt nicht zum Umsatz', t == [[['U24-0003', False, '22', [False, False, False]], ['U24-0002', False, '10', [False, True, False]]], [1000.01, 1100.01, 't fStk fh foStk t fpsch', True, 1, 400, 0], ['SR', 600.01, 660.01, True, True], 2], t)
    t = await f.evaluate("()=>{S.bew=Array.from({length:450},(_,i)=>({id:'v'+i,d:'2026-12-31',ort:'mag',item:'x:Teil '+String(i).padStart(3,'0'),menge:1,ek:1,art:'zu',text:'',ref:''}));FIFO_C=null;LTAB='mag';LSUCH='';go('lager');const n=()=>document.querySelectorAll('#main table tr').length,o=[n(),/200 von 450/.test($('#main').innerText),/450,00/.test($('#main').innerText)];LMAX.n+=500;render();o.push(n());LSUCH='Teil 44';render();o.push(n());LSUCH='';invStart('2026-12-31');const q=()=>document.querySelectorAll('.iv-q').length;o.push(q());const l=[...document.querySelectorAll('.iv-q')].at(-1);invTaste({key:'Enter',target:l,preventDefault(){}});o.push(q());return o}")
    R('Lager und Inventur zeigen lange Listen in Teilen, Summen über alles, Enter lädt weiter', t == [203, True, True, 452, 12, 200, 400], t)
    t = await f.evaluate('''async()=>{S.lagerInfo=S.lagerInfo||{};S.invLauf.rows.forEach((r,i)=>r.b=i<300?'Abfluss':'Heizung');S.lagerInfo=Object.fromEntries(S.invLauf.rows.map(r=>[r.item,{l:'',b:r.b}]));const O=[];zwStart();O.push([...document.querySelectorAll('[data-zw]')].map(x=>x.checked),$('#zwP').disabled);const x=[...document.querySelectorAll('[data-zw]')].find(x=>/Heizung/.test(x.closest('label').innerText));x.click();
      const h=()=>PREVH.replace(/<style>.*?<\/style>/g,'');$('#zwP').click();O.push([/Abfluss/.test(h()),(h().match(/Teil \d/g)||[]).length,/>Soll</.test(h()),/>Stimmt</.test(h())]);ZW.soll=false;invListe(zwRows(),ZW);O.push([/>Soll</.test(h()),/>Stimmt</.test(h())]);
      await invHandy(zwRows(),ZW);O.push(IVH.n);const alt=H;H={z:[],b:[],m:[],r:[],setup:{personen:[]}};window.hRender_=hRender;const lies=async()=>{for(const u of IVH.T)await hInvLesen(u.split('#i=')[1])};await lies();O.push([H.inv.R.length,H.inv.h,H.inv.T.length===H.inv.n]);ZW.F=new Set(ZW.K.filter(k=>/Abfluss/.test(k)));ZW.soll=true;await invHandy(zwRows(),ZW);await lies();O.push([H.inv.R.length,H.inv.h,H.inv.T.length===H.inv.n]);H=alt;ZW=null;closeModal();document.body.classList.remove('hmode');return O}''')
    R('Zählliste nach Fächern: Papier mit und ohne Soll, Handy fügt mehrere Fächer zusammen', t == [[False, False], True, [False, 150, True, True], [False, False], 150, [150, 1, True], [450, 0, True]], t)
    t = await g.evaluate("async()=>{const o=readJ;readJ=async p=>/shm.liste/.test(p)?{b:[{nr:'R24-0007',a:5,n:100,k:'M',d:'2024-01-01',t:''}],ls:[]}:/rechnungen/.test(p)||/archiv/.test(p)&&!/einkauf/.test(p)?{b:[{id:'1',nr:'R24-0007',n:100,b:122,k:'M',d:'2024-01-01'},{id:'2',nr:'R24-0008',n:50,b:61,k:'M',d:'2024-01-01'}]}:o(p);SUCHE.idx=null;await sucheIndex();const q=x=>sucheTreffer(x).map(e=>e.art);const r=[q('R24-0007'),q('R24-0008')];readJ=o;return r}")
    R('Gleiche Rechnung aus SHM und Archiv steht nur einmal in der Suche', t == [['SHM-Rechnung'], ['Archiv-Rechnung']], t)
    R('Dabei kein Programmfehler', not g.fehler, g.fehler); await g.context.close()

async def projektordner(b, U):
    """HTT Projekte\\Kunde\\Nummer Titel\\Angebot … – anlegen, ablegen, umbenennen, sichern, alte Kundenordner übernehmen"""
    print('\nProjektordner')
    B = 'C:\\Users\\Test\\Desktop\\HTT Projekte\\'; Z = 'G:\\Zweit'
    pr = lambda t: json.dumps({'app': 'htt-daten', 'v': 1, 'typ': 'projekte', 'eintraege': [{'id': 'P-2027-001', 'kunde': 'k1', 'kundeName': 'Gruber Anna', 'titel': t}, {'id': 'P-2027-002', 'kunde': 'k2', 'kundeName': 'Mair: Söhne/Co.', 'titel': ''}]})
    ku = lambda n: json.dumps({'app': 'htt-daten', 'v': 1, 'typ': 'kunden', 'eintraege': [{'id': 'k1', 'name': n}, {'id': 'k2', 'name': 'Mair: Söhne/Co.'}]})
    dat = {**GRUND, K + '\\projekte.json': pr('Bad und Küche'), K + '\\kunden.json': ku('Gruber Anna'), K + '\\Projekte\\P-2027-001\\Angebot 2026-5.pdf': '%PDF alt', K + '\\Projekte\\P-2027-001\\Stromlaufplan DiCo 1.slp': '{}', K + '\\Projekte\\P-2027-001\\DiCo_1.pdf': '%PDF d',
           K + '\\shm\\liste.json': json.dumps({'v': 1, 'stand': '2026-12-30', 'ls': [], 'b': [{'nr': 'P22-0012', 'a': 0, 'd': '2022-05-01', 'p': 'P22-0012', 'k': 'Almar', 't': 'Heizwerk', 'n': 0, 'b': 0, 'x': 0}]}),
           'G:\\Alt\\Almar\\Angebot 1.pdf': '%PDF 1', 'G:\\Alt\\Almar\\Plan\\eg.pdf': '%PDF 2', 'G:\\Alt\\Almar\\nein.pdf': '%PDF 3', 'G:\\Alt\\Almar\\neu.pdf': '%PDF 4'}
    liste = "p=>Object.values(__DATEIEN__).map(x=>x.p).filter(x=>x.startsWith(p)&&!x.endsWith('.ordner')).map(x=>x.slice(p.length)).sort()"
    g = await seite(b, U, dat); await warte(g, "PO.map&&PO.map['P-2027-002']&&PO.map['P-2027-002'].alt"); d1 = 'Gruber Anna\\P-2027-001 Bad und Küche\\'
    t = [sorted(await g.evaluate("p=>__TAURI__.core.invoke('list_subdirs',{dir:p})", B + d1[:-1])), await g.evaluate("p=>__TAURI__.core.invoke('list_subdirs',{dir:p})", B + 'Mair- Söhne-Co')]
    R('Ordner je Kunde und Projekt mit fünf Unterordnern, verbotene Zeichen ersetzt', t == [['Angebot', 'Dokumente', 'Fotos', 'Material', 'Planung'], ['P-2027-002']], t)
    t = await g.evaluate(liste, B); R('Bisherige Projektdateien einmal kopiert, Originale bleiben', t == [d1 + 'Angebot\\Angebot 2026-5.pdf', d1 + 'Dokumente\\DiCo_1.pdf', d1 + 'Planung\\Stromlaufplan DiCo 1.slp'] and len(await g.evaluate(liste, K + '\\Projekte')) == 3, t)
    # alte Kundenordner übernehmen
    await g.evaluate("modulZeigen('angebote')"); await g.wait_for_timeout(2500); f = next(x for x in g.frames if '/angebote/' in x.url); await f.get_by_role('button', name='🔗 Verbinden').last.click(); await warte(f, 'kernAn()'); await g.wait_for_timeout(800)
    L = {'htt': 'kundenordner', 'basis': 'G:\\Alt', 'ordner': {'P22-0012': {'k': 'Almar Biomasse', 't': 'Heizwerk'}}, 'd': [['Almar/Angebot 1.pdf', 'P22-0012', 'Angebot'], ['Almar/Plan/eg.pdf', 'P22-0012', 'Planung\\1. Stock', 'Plan EG.pdf'], ['Almar/fehlt.pdf', 'P22-0012', 'Dokumente'], ['Almar/nein.pdf', '', 'Almar Biomasse\\Nicht angenommene Angebote'], ['Almar/neu.pdf', 'N1', 'Angebot']],
         'neu': [{'key': 'N1', 'nr': 'A26-1', 'kunde': 'Mair: Söhne/Co.', 'betreff': 'Bad Tscherms', 'datum': '2026-10-02', 'netto': 30.5, 'iva': 22, 'pos': [{'kind': 't', 'text': 'Bad'}, {'kind': 'f', 'text': 'Rohr', 'e': 'm', 'menge': 2, 'ep': 15.25}, {'kind': 'f', 'text': 'Bohrung', 'e': 'Stk', 'menge': 1, 'ep': 99, 'opt': True}]}]}
    auf = {'name': 'Kundenordner.json', 'mimeType': '', 'buffer': json.dumps(L).encode()}
    await f.evaluate("ueStart()"); await f.set_input_files('#ueF', [auf]); await g.wait_for_timeout(500); await f.evaluate("ueGo()"); await g.wait_for_timeout(1200); d2 = 'Almar Biomasse\\P22-0012 Heizwerk\\'
    t = [[x for x in await g.evaluate(liste, B) if x.startswith('Almar')], await f.evaluate("shmP('P22-0012').dok.map(d=>[d.n,d.k])"), 'fehlt.pdf' in await f.evaluate("document.body.innerText"), len(await g.evaluate(liste, 'G:\\Alt'))]
    R('Alte Kundenordner kopiert und beim SHM-Projekt eingetragen, Fehlendes gemeldet', t == [['Almar Biomasse\\Nicht angenommene Angebote\\nein.pdf', d2 + 'Angebot\\Angebot 1.pdf', d2 + 'Planung\\1. Stock\\Plan EG.pdf'], [['Angebot 1.pdf', 'beleg'], ['Plan EG.pdf', 'plan']], True, 4], t)
    t = [await f.evaluate("(()=>{const L=S.docs.filter(d=>d.altNr==='A26-1');return [L.length,L[0].typ,totals(L[0]).basis,L[0].nr.slice(0,7),pnrOf(L[0].root)]})()"), [x for x in await g.evaluate(liste, B) if 'Tscherms' in x]]; R('Neues Projekt mit Angebot angelegt, Datei liegt dort', t[0][:4] == [1, 'AN', 30.5, 'AN-2026'] and t[1] == [f'Mair- Söhne-Co\\{t[0][4]} Bad Tscherms\\Angebot\\neu.pdf'], t)
    await g.evaluate("__LOG__.length=0"); await f.evaluate("()=>{shProj('P22-0012','dok');shDokAuf('P22-0012',1);return shOrdner('P22-0012')}"); await g.wait_for_timeout(300); t = await g.evaluate("__LOG__.filter(x=>x.startsWith('öffnen'))")
    R('Dokument und Projektordner lassen sich öffnen', t == ['öffnen ' + B + d2 + 'Planung\\1. Stock\\Plan EG.pdf', 'öffnen ' + B + d2[:-1]], t)
    await f.evaluate("async()=>{ueStart();UE.ord=" + json.dumps({**L, 'd': L['d'][:2] + L['d'][3:]}) + ";await ueGo()}"); t = await f.evaluate("[shmP('P22-0012').dok.length,S.docs.filter(d=>d.altNr).length]"); R('Zweite Übernahme legt nichts doppelt an', t == [2, 1], t)
    # Sicherung
    t = await g.evaluate("async z=>{cfg.settings.sichZweit=z;await sicherungMachen(true);return [cfg.settings.sichInfo,cfg.settings.sichZweitSeit||'']}", Z); n = len([x for x in await g.evaluate(liste, Z + '\\HTT-Projekte\\')]); R('Projektordner kommen an den zweiten Sicherungsort', 'auch am zweiten Ort' in t[0] and not t[1] and n == 7, [t, n])
    # Angebot, Rechnung, Mail, Regiebericht, Foto, Mappe
    await f.evaluate("""async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));Object.assign(S.settings,{piva:'01234567890',cf:'01234567890',firma:'Test',strasse:'X 1',plz:'39012',ort:'Meran'});S.kunden.push({id:'kt',name:'Testkunde',strasse:'Weg 1',plz:'39012',ort:'Meran',prov:'BZ',land:'IT',cf:'RSSMRA80A01F205X',lang:'de',mail:'a@b.it'});
      const a={id:'ta',root:'ta',typ:'AN',nr:nextNr('AN'),datum:today(),kundeId:'kt',lang:'de',status:'offen',iva:22,rabatt:0,betreff:'Neubau',pos:[{id:'p',kind:'f',e:'Stk',text:'Pos',menge:1,ep:100}],textIds:[],log:[]};S.docs.push(a);convert('ta','RE');const r=S.docs.at(-1);closeModal();S.pnr.ta='P-2027-009';pnrAll();
      previewDoc(a);await pdfDesktop();closeModal();await xmlExport(r.id);await w(400);closeModal();previewHTML('Regiebericht',regieHTML('ta',today(),today(),'de',true,false),'','ta');await pdfDesktop();closeModal();previewHTML('Zählliste','<p>x</p>');await pdfDesktop();closeModal();
      S.fotos.push({id:'f1',root:'ta',d:today(),tag:'vor',cap:'',src:'data:image/png;base64,AAAA',regie:true});await fotosAblegen();await mappeOpen('ta');await mappeErstellen();closeModal()}""")
    nr = await f.evaluate("pnrOf('ta')"); d4 = 'Testkunde\\' + nr + ' Neubau\\'; t = [x[len(d4):] for x in await g.evaluate(liste, B) if x.startswith(d4)]; lose = [x for x in await g.evaluate(liste, B[:-len('HTT Projekte\\')]) if '\\' not in x]
    R('PDF, SDI-Datei, Regiebericht, Foto und Mappe liegen nur im Projektordner, der Rest am Desktop', sorted({x.split('\\')[0] + x[-4:] for x in t}) == ['Angebot.pdf', 'Angebot.xml', 'Dokumente.pdf', 'Fotos.png'] and len(t) == 5 and lose == ['Zählliste.pdf'], [t, lose])
    # Ablage in den übrigen Modulen
    t = []
    for m, js in (('elektroplan', "ablage('P-2027-001','Planung','x.pdf')"), ('badplaner', "ablage('P-2027-001','Planung','x.pdf')"), ('pos', "ablage('P-2027-001','Dokumente','x.pdf')"), ('dico-manager', "HTT.ziel('P-2027-001','Dokumente','x.pdf')"), ('pos', "ablage('','Dokumente','x.pdf')")):
        await g.evaluate(f"modulZeigen('{m}')"); await g.wait_for_timeout(1500); t.append((await next(x for x in g.frames if f'/{m}/' in x.url).evaluate(js))['p'].replace(B + d1, ''))
    R('Elektro- und Badplan nach „Planung“, POS und DiCo nach „Dokumente“, ohne Projekt auf den Desktop', t == ['Planung\\x.pdf'] * 2 + ['Dokumente\\x.pdf'] * 2 + ['C:\\Users\\Test\\Desktop\\x.pdf'], t)
    # Pläne: neuer Plan mit Projekt, Plan vom Desktop zieht um, PDF
    await g.evaluate("modulZeigen('stromlaufplan')"); await g.wait_for_timeout(2500); s = next(x for x in g.frames if '/stromlaufplan/' in x.url)
    await s.evaluate("()=>{document.querySelectorAll('.modal-bg').forEach(x=>x.remove());slpModus('edit');curPath='';state.projekt.pnr='';state.projekt.kunde='Gruber';state.projekt.anlage='Haus'}"); await s.evaluate("saveProject()"); p1 = await s.evaluate('curPath'); await s.evaluate("async()=>{state.projekt.pnr='P-2027-001';await saveProject();await slpDruck()}"); await g.wait_for_timeout(500)
    t = [p1, await s.evaluate('curPath'), await g.evaluate("p=>!!__DATEIEN__[p.toLowerCase()]", p1), [x for x in await g.evaluate(liste, B + d1 + 'Planung\\') if 'DiCo' not in x], await g.evaluate("k=>JSON.parse(__DATEIEN__[(k+'\\\\stromlaufplan\\\\plaene.json').toLowerCase()].d).eintraege.map(e=>e.pfad)", K)]; pl = t[1]
    R('Plan ohne Projekt auf dem Desktop; mit Projekt zieht er samt Liste in „Planung“ um, PDF daneben', re.match(r'.*Desktop.[^\\]+\.slp$', p1) and pl.startswith(B + d1 + 'Planung\\') and not t[2] and sorted(x[-4:] for x in t[3]) == ['.pdf', '.slp'] and t[4] == [pl], t)
    F_ = g.fehler; U_ = await g.evaluate('__UNBEKANNT__'); stand = await g.evaluate("Object.fromEntries(Object.values(__DATEIEN__).map(x=>[x.p,x.d]))"); await g.context.close()
    # Kunde umbenannt, ein Ordner von Hand umbenannt, einer gelöscht
    stand[K + '\\kunden.json'] = ku('Gruber Anna & Karl'); stand[K + '\\projekte.json'] = pr('Bad und Küche'); stand = {p: d for p, d in stand.items() if 'Mair- S' not in p}
    g = await seite(b, U, stand); await warte(g, "PO.map&&PO.map['P-2027-001']&&PO.map['P-2027-001'].k.includes('Karl')"); await g.wait_for_timeout(600); d3 = 'Gruber Anna & Karl\\P-2027-001 Bad und Küche\\'
    t = [sorted(await g.evaluate("p=>__TAURI__.core.invoke('list_subdirs',{dir:p})", B[:-1])), await g.evaluate("k=>JSON.parse(__DATEIEN__[(k+'\\\\stromlaufplan\\\\plaene.json').toLowerCase()].d).eintraege[0].pfad", K)]
    R('Kunde umbenannt: Ordner und gemerkter Plan ziehen mit; gelöschter Ordner kommt nicht von selbst zurück', t == [['Almar Biomasse', 'Gruber Anna & Karl', 'Testkunde'], pl.replace(d1, d3)], t)
    stand = await g.evaluate("Object.fromEntries(Object.values(__DATEIEN__).map(x=>[x.p,x.d]))"); F_ += g.fehler; await g.context.close()
    hand = {p.replace(d3, 'Gruber\\P-2027-001 Hofstelle\\'): d for p, d in stand.items()}; g = await seite(b, U, hand); await g.wait_for_timeout(1500)
    t = await g.evaluate("async()=>[await projDir('P-2027-001','Fotos'),await projDir('P-2027-002',''),await projDir('P99-1','')]"); R('Von Hand umbenannter Ordner wird an der Nummer erkannt und behält den Namen', t == [B + 'Gruber\\P-2027-001 Hofstelle\\Fotos', B + 'Mair- Söhne-Co\\P-2027-002', ''], t)
    R('Dabei kein Programmfehler', not F_ + g.fehler and not U_, [F_ + g.fehler, U_]); await g.context.close()

async def bilanz(b, U):
    """Jahresbilanz: Kostenart, abziehbarer Anteil, Auslandsrechnungen und Übernahme aus dem Einkauf (erfundene Belege)."""
    print('Jahresbilanz mit Kostenarten')
    B = lambda id, d, td, n, v, k, **x: {'id': id, 'p': '1', 'l': 'Muster ' + id, 'nr': id, 'd': d, 'td': td, 'n': n, 'k': k, 'v': v, 'ls': [], 'z': [], **x}
    arch = {'v': 1, 'b': [B('M1', '2026-03-10', 'TD24', 1000, {'22': 1000}, 'mat'), B('S1', '2026-03-12', 'TD01', 100, {'22': 100}, 'sprit'), B('A1', '2026-04-02', 'TD18', 500, {'22': 500}, 'mat'), B('E1', '2026-04-03', 'TD01', 30, {'10': 20, '0': 10}, 'essen'),
        B('G1', '2026-05-03', 'TD04', -50, {'22': -50}, 'mat'), B('ALT', '2025-05-03', 'TD01', 70, {'22': 70}, 'mat'), B('NEU', '2027-01-03', 'TD01', 70, {'22': 70}, 'mat'), B('LS', '2026-05-03', 'LS', 0, {}, 'mat')]}
    fin = {'eintraege': [{'k': 'W|w1|22', 'z': 'W|w1', 'd': '2027-02-01', 't': 'out', 'x': 'Muster F', 'n': 200, 'r': 'rc', 'rs': 22, 'kat': 'sprit', 'lf': 'Muster F', 'brutto': 200}]}
    g = await seite(b, U, {**GRUND, K + '\\projekte.json': '{"eintraege":[]}', K + '\\finanzen.json': json.dumps(fin), K + '\\einkauf\\archiv.json': json.dumps(arch), K + '\\rechnungen\\archiv.json': json.dumps({'v': 1, 'b': [{'id': 'r', 'nr': 'R1', 'd': '2025-02-01', 'td': 'TD01', 'n': 100, 'b': 122}]})}); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('jb')")
    f = None
    for _ in range(40):
        f = next((x for x in g.frames if '/jahresbilanz/' in x.url), None)
        if f and await f.evaluate("!!window.__jb"): break
        await g.wait_for_timeout(150)
    t = await f.evaluate("""async pf=>{const J=window.__jb;J.demo=false;J.entries.length=0;const K=J.KS();K.an=true;K.pfad=pf;K.ausgAb=2027;K.archAb=2026;J.entries.push({id:'h1',d:'2026-04-20',t:'out',x:'Tankstelle Karte',n:100,r:'22',a:40});await J.kOpen();const T=[...document.querySelectorAll('#kT [data-kk]')].map(c=>[c.dataset.kk.split('|').slice(2,-1).join('|')||c.dataset.kk,c.checked]);return [T.length,T.filter(x=>!x[1]).length,/5 Rechnungen aus dem Einkauf/.test(document.querySelector('#kOv').innerText)]}""", K)
    R('Einkauf 2026 wird vorgeschlagen, schon Erfasstes ist nicht angehakt', t == [7, 1, True], t)
    t = await f.evaluate("""()=>{const J=window.__jb;J.kApplyJ();const R=J.calcY(2026,0,0),Q=J.calcY(2027,0,0),x=J.entries.find(e=>e.kk==='W|w1|22');return [J.entries.length,r2_(R.deb),r2_(R.cred),r2_(R.tout),[Q.deb,Q.cred,r2_(Q.tout)],[x.kat,x.a,x.rs]];function r2_(v){return Math.round(v*100)/100}}""")
    R('MwSt: Auslandsrechnung neutral, Treibstoff nur zum Anteil', t == [7, 110, 329.8, 1593.2, [44, 17.6, 226.4], ['sprit', 40, 22]], t)
    t = await f.evaluate("""()=>{const J=window.__jb;J.S.year=2027;const i=document.querySelector('[data-abz=sprit]');i.value='100';i.dispatchEvent(new Event('change',{bubbles:true}));const Q=J.calcY(2027,0,0);J.S.year=2026;const e=J.entries.find(e=>e.kk==='W|w1|22');J.openPanel(e);document.querySelector('#f').requestSubmit();const n=J.entries.find(x=>x.id===e.id);return [Q.deb,Q.cred,n.kk,n.src,n.rs]}""")
    R('Anteil änderbar, Bearbeiten behält die Verbindung zum Beleg', t == [44, 44, 'W|w1|22', 'kern', 22], t)
    t = await f.evaluate("async()=>{const n=window.__jb.entries.length;await window.__jb.jvLaden();return [document.querySelector('#jvCard').hidden,[...document.querySelectorAll('#jvT tbody tr')].map(r=>[...r.cells].map(c=>c.textContent.replace(/[^\\d,-]/g,'')).join('|')),window.__jb.entries.length-n]}"); R('Jahresvergleich aus Rechnungen: nur Anzeige, ohne laufendes Jahr', t[0] is False and [x.split('|')[0] for x in t[1]] == ['2026', '2025'] and t[1][1].startswith('2025|1|100') and t[1][1].endswith('30,00') and t[2] == 0, t)
    t = await f.evaluate('''async()=>{const J=window.__jb,q=s=>document.querySelector(s),w=()=>new Promise(r=>setTimeout(r,250)),E=J.entries;const weg=E.filter(e=>e.kk&&/M1|W.w1/.test(e.kk)).map(e=>E.splice(E.indexOf(e),1)[0]);await J.kCheckJ();const o=[q('#kNeu').hidden,/Übernehmen\?/.test(q('#kNeu').innerText),/zum Prüfen/.test(q('#kNeu').innerText)];q('#kNSp').click();o.push(q('#kNeu').hidden);await J.kCheckJ();o.push(q('#kNeu').hidden);
      const x=E.length;weg.slice(0,0);const e=J.entries.find(e=>e.kk&&/E1/.test(e.kk));J.entries.splice(J.entries.indexOf(e),1);await J.kCheckJ();o.push(q('#kNeu').hidden);q('#kNGo').click();await w();return [...o,J.entries.filter(e=>/M1|W.w1|E1/.test(e.kk||'')).length,J.KN,q('#kNeu').innerText.includes('Bitte ansehen')]}''')
    R('Neue Buchungen fragen von selbst, „Später“ blendet aus, Fragliches bleibt zum Ansehen', t == [False, True, True, True, True, False, 4, 1, True], t)
    t = await f.evaluate("async()=>{const J=window.__jb;await J.kCheckJ();J.buildItems([{d:'2026-05-10',x:'Bonifico MUSTER M1',amt:-1220},{d:'2026-05-11',x:'Kontoführung',amt:-5}]);return [J.KN,J.B.items.map(i=>i.on)]}"); R('Bankzahlung zu einer übernommenen Rechnung zählt nicht doppelt', t == [1, [False, True]], t)
    R('Dabei kein Programmfehler', not g.fehler, g.fehler); await g.context.close()

async def magazin(b, U):
    print('Magazin-PC')
    X = 'C:\\Austausch'; konf = lambda **k: {'C:\\Konfig\\apps.json': json.dumps({'version': 1, 'settings': {'magOrdner': X, **k}})}
    g = await seite(b, U, {**GRUND, **konf(kernPfad=K)}); await warte(g, "tab==='heute'&&heute.loaded"); await warte(g, "IFR.angebote&&IFR.angebote.contentWindow.HTT_BEREIT", 12000); f = next(x for x in g.frames if '/angebote/' in x.url)
    R('Büro lädt die Buchungen im Hintergrund, „Heute“ bleibt offen', await g.evaluate("tab==='heute'&&!aktivModul&&!$('#zentrale').classList.contains('hidden')"))
    await f.evaluate("""()=>{S.personen=[{id:'p1',name:'Anna',aktiv:true,lohn:'L1'},{id:'p2',name:'Bernd',aktiv:true,lohn:'L1'}];const k={...(S.kunden[0]||{}),id:'mk',name:'Muster Kunde'};S.kunden.push(k);S.docs.push({id:'mab',root:'mab',typ:'AB',nr:'AB-2026-77',datum:'2026-12-01',kundeId:'mk',lang:'de',betreff:'Bad',pos:[{id:'q',kind:'f',text:'x',e:'Stk',menge:1,ep:100,lt:''}],rabatt:0,iva:22,show:{},status:'',textIds:[],log:[]});const i=lgKey('Kugelhahn 1/2','Stk');S.lagerInfo={...(S.lagerInfo||{}),[i]:{l:'',b:'Hähne'}};bewAdd({ort:'mag',item:i,menge:10,ek:7.77,art:'zu'});invStart('2026-12-31');save()}"""); await f.evaluate("mgLauf()")
    st = await g.evaluate("__DATEIEN__['c:\\\\austausch\\\\magazin_stand.json'].d"); j = json.loads(st)
    R('Bestandsliste fürs Magazin ohne Preise', [a['q'] for a in j['art'] if a['n'] == 'Kugelhahn 1/2'] == [{'mag': 10}] and [p['k'] for p in j['proj']] == ['Muster Kunde'] and '7.77' not in st and not re.search(r'"(ek|ep|piva|iban|email|tel)"', st), st[:300])
    m = await seite(b, U, {**konf(modus='magazin'), X + '\\magazin_stand.json': st}); await warte(m, "IFR.magazin&&IFR.magazin.contentWindow.HTT_BEREIT"); h = next(x for x in m.frames if '/magazin/' in x.url)
    R('Magazin-PC zeigt nur die Magazin-Ansicht', await m.evaluate("$('#seite').classList.contains('hidden')&&Object.keys(IFR).join()==='magazin'") and await h.locator('.kach button').count() == 4)
    await h.click('text=Material holen'); await h.click('text=Bernd'); await h.click('text=Muster Kunde'); await h.click('text=Kugelhahn'); await h.click('[data-z="3"]'); await h.click('#ok'); await h.click('#go'); await m.wait_for_timeout(300)
    await h.evaluate("()=>{const r=ST.inv.R.find(x=>/Kugel/.test(x.n));geh('zaehlen')}"); await h.click('text=Kugelhahn'); await h.click('[data-z="7"]'); await h.click('#ok'); await m.wait_for_timeout(300)
    D = await m.evaluate("Object.fromEntries(Object.values(__DATEIEN__).filter(x=>/Magazin_.*json$/.test(x.p)).map(x=>[x.p,x.d]))"); q = await h.evaluate("best(ST.art.find(a=>/Kugel/.test(a.n)),'mag')")
    R('Holen und Zählen legen Dateien ab, Bestand stimmt sofort, Datenkern unberührt', len(D) == 2 and q == 7 and not await m.evaluate("Object.keys(__DATEIEN__).some(x=>x.includes('htt-daten'))"), [len(D), q])
    R('Magazin zeigt, was noch nicht im Büro ist', (await h.inner_text('#st')).startswith('1 Buchung noch nicht im Büro'), await h.inner_text('#st'))
    leg = "D=>{for(const [p,d] of Object.entries(D))window.__TAURI__.core.invoke('write_text',{path:p,data:d})}"
    zahl = "()=>{const k=S.bew.find(b=>/kugelhahn/i.test(b.item)).item,M=bestand();return [M['mag|'+k],M['b:mab|'+k],S.invLauf.rows.find(r=>r.item===k).q,S.bew.filter(b=>/Magazin-PC, Bernd/.test(b.text)).length]}"
    for _ in 1, 2: await g.evaluate(leg, D); await g.wait_for_timeout(100); await f.evaluate("mgLauf()")
    t = await f.evaluate(zahl); w = await g.evaluate("Object.values(__DATEIEN__).filter(x=>/Magazin_.*json$/.test(x.p)).every(x=>/übernommen/.test(x.p))"); R('Büro bucht jede Datei genau einmal und legt sie weg', t == [7, 3, 7, 2] and w, [t, w])
    v = await f.evaluate("async()=>{const z=()=>HTT_BUERO&&inv('read_text',{path:mgOrdner()+'\\\\magazin_stand.json'}),a=await z();await mgLauf();const b=await z();MGZ=0;await mgLauf();const c=await z();return [a===b,b!==c,JSON.parse(c).ids.length]}"); R('Bestandsliste wird höchstens alle 5 Minuten neu geschrieben', v == [True, True, 1], v)
    await h.evaluate("()=>{const o=T.core.invoke;window.__o=o;ordnerWeg=true}"); await m.evaluate("()=>{cfg.settings.magOrdner=''}"); await h.evaluate("()=>{window.confirm=()=>true;geh('log');storno(D.log[0].id)}"); await m.wait_for_timeout(200); a = await h.evaluate("[OFFLINE,D.warten.length]")
    await m.evaluate("()=>{cfg.settings.magOrdner='C:\\\\Austausch'}"); await h.evaluate("abgleich()"); await m.wait_for_timeout(200); R('Ohne Verbindung warten Buchungen am Magazin-PC und gehen danach raus', a == [True, 1] and await h.evaluate("D.warten.length") == 0, a)
    await m.evaluate("()=>{window.neuStart=()=>{};neuStart=()=>{window.__NEU__=1};magEin()}"); await m.click('[data-r="e"]'); await m.wait_for_timeout(300); R('Magazin-Ansicht lässt sich beenden', await m.evaluate("window.__NEU__===1&&!JSON.parse(__DATEIEN__['c:\\\\konfig\\\\apps.json'].d).settings.modus"))
    R('Dabei kein Programmfehler', not g.fehler and not m.fehler, g.fehler + m.fehler); await g.context.close(); await m.context.close()

async def handy(b, U):
    print('Handy-Seite')
    c = await b.new_context(viewport={'width': 390, 'height': 844}); g = await c.new_page(); F = []; g.on('pageerror', lambda e: F.append(str(e)[:200]))
    # genau so zusammenstellen, wie es .github/workflows/handy.yml für die echte Handy-Seite macht
    y = lies('.github/workflows/handy.yml'); bef = re.search(r'- run: \|\n((?:          .*\n)+)', y).group(1); z = os.path.join(SRC, '_seite'); shutil.rmtree(z, ignore_errors=True)
    subprocess.run(['bash', '-ec', bef.replace('_seite', 'src/_seite')], cwd=W, check=True); g.on('requestfailed', lambda r: F.append('fehlt: ' + r.url)); g.on('response', lambda r: F.append('fehlt: ' + r.url) if r.status >= 400 and 'favicon' not in r.url else None)
    await g.goto(U + '_seite/handy.html#handy'); await g.wait_for_timeout(600); t = await g.inner_text('body'); R('Handy-Seite öffnet ohne Fehler', 'Stunden' in t and not F, F); await c.close(); shutil.rmtree(z, ignore_errors=True)

async def bereit(b, U):
    """Reverse Charge je Position, Prüfliste vor der ersten Rechnung, vergessene Stunden."""
    print('Gemischte Rechnung, Prüfliste, Stunden')
    g = await seite(b, U, {**GRUND, K + '\\planung.json': json.dumps({'termine': [{'id': 't1', 'art': 'frei', 'titel': 'Urlaub', 'von': '2027-01-12', 'bis': '2027-01-12', 'wer': ['ich']}, {'id': 't2', 'art': 'frei', 'titel': 'Urlaub', 'von': '2027-01-13', 'bis': '2027-01-13', 'wer': ['px']}], 'aufgaben': []})})
    await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('projekte')"); f = next(x for x in g.frames if '/angebote/' in x.url)
    await warte(g, "/Datenkern verbinden/.test(IFR.angebote.contentDocument.body.innerText)"); await f.get_by_role('button', name='Verbinden').first.click(); await g.wait_for_timeout(1500)
    await f.evaluate("""()=>{closeModal();Object.assign(S.settings,{firma:'Muster GmbH',strasse:'Hauptstraße 1',plz:'39012',ort:'Meran',prov:'BZ',piva:'12345678903',cf:'12345678903',iban:'IT60X0542811101000000123456'});
      S.kunden=[{id:'k1',name:'Bau GmbH',lang:'de',land:'IT',strasse:'Weg 2',plz:'39011',ort:'Lana',prov:'BZ',piva:'01234567897',sdi:'ABC1234'},{id:'k2',name:'Hans',lang:'de',land:'IT',strasse:'Weg 3',plz:'39011',ort:'Lana',cf:'MSTHNS80A01F132X'}];
      const p=(id,menge,ep,x)=>({id,kind:'f',e:'Stk',text:'Pos '+id,menge,ep,lt:'',...x});window.AB=(id,k,pos,x)=>{const d={id,root:id,typ:'AB',nr:'AB-'+id,datum:'2027-01-02',kundeId:k,lang:'de',status:'',iva:22,rabatt:0,betreff:'T',pos,textIds:[],log:[],show:{...DEF_SHOW},...x};S.docs.push(d);return d};
      S.docs=[];AB('m1','k1',[p('a',1,3000,{iva:'RC'}),p('b',4,120)],{rabatt:10});save()}""")
    t = await f.evaluate("()=>{const x=totals(S.docs[0]);return [x.netto,x.basis,x.iva,x.brutto,x.groups.map(g=>[g.rate,g.base,g.iva])]}"); R('Gemischter Beleg: MwSt. nur auf den normalen Teil, Rabatt auf beide', t == [3480, 3132, 95.04, 3227.04, [['22', 432, 95.04], ['RC', 2700, 0]]], t)
    t = await f.evaluate("()=>{const h=l=>docHTML({...S.docs[0],lang:l}).replace(/<[^>]+>/g,' ');return [/Reverse Charge auf 2.700,00/.test(h('de')),/a-ter/.test(h('de')),/Inversione contabile su/.test(h('it')),/NaN|undefined/.test(h('de')+h('it')+h('en')+h('deit'))]}"); R('Druck zeigt beide Teile und den Hinweis', t == [True, True, True, False], t)
    t = await f.evaluate("""async()=>{mkAkonto_=null;reModal('m1');$('#akP').value='50';mkAkonto('m1',null,null);const a=S.docs.at(-1),A=totals(a);closeModal();convert('m1','RE');const s=S.docs.at(-1),T=totals(s);closeModal();if(DLG&&DLG.no)try{DLG.no()}catch(e){}return [a.pos.map(p=>[p.iva,p.ep]),A.brutto,s.sub,T.groups.map(g=>[g.rate,g.base]),r2(A.brutto+T.brutto)]}""")
    R('Akonto und Schlussrechnung teilen auf, zusammen der volle Betrag', t == [[[22, 216], ['RC', 1350]], 1613.52, 'SR', [['22', 216], ['RC', 1350]], 3227.04], t)
    x = await f.evaluate("async()=>{const s=S.docs.at(-1);xmlExport(s.id);await new Promise(r=>setTimeout(r,300));closeModal();return s.sdiXml}"); r = ET.fromstring(x.encode()); z = [(q.findtext('AliquotaIVA'), q.findtext('Natura')) for q in r.iter('DatiRiepilogo')]
    su = {}
    for q in r.iter('DettaglioLinee'): su[q.findtext('AliquotaIVA')] = round(su.get(q.findtext('AliquotaIVA'), 0) + float(q.findtext('PrezzoTotale')), 2)
    ri = {q.findtext('AliquotaIVA'): float(q.findtext('ImponibileImporto')) for q in r.iter('DatiRiepilogo')}
    R('SDI-Datei: je Satz eine Zusammenfassung, N6.7 nur bei Reverse Charge, Zeilen = Summen', z == [('22.00', None), ('0.00', 'N6.7')] and su == ri and all((q.findtext('Natura') == 'N6.7') == (q.findtext('AliquotaIVA') == '0.00') for q in r.iter('DettaglioLinee')), [z, su, ri])
    t = await f.evaluate("""()=>{const n=S.docs.length,s=S.docs.at(-1);gsModal(s.id);const o=[...$('#gsR').options].map(x=>[x.value,x.text]);$('#gsB').value='100';$('#gsR').value='RC';mkGS(s.id,'betrag');const g=S.docs.at(-1),e=[S.docs.length-n,totals(g).brutto,totals(g).groups[0].rate];closeModal();S.docs.pop();return [o,e]}""") if await f.evaluate("typeof gsModal==='function'") else None
    R('Gutschrift über den Teil mit Reverse Charge', t is not None and t[0] == [['22', 'MwSt. 22 %'], ['RC', 'Reverse Charge']] and t[1] == [1, 100, 'RC'], t)
    t = await f.evaluate("""async()=>{const d=clone(S.docs.at(-1));d.id=d.root='pr';d.kundeId='k2';delete d.sdiXml;delete d.xml;delete d.kunde;delete d.kundeSnap;S.docs.push(d);xmlExport('pr');await new Promise(r=>setTimeout(r,100));const o=[!!d.sdiXml,/Reverse Charge geht nur/.test(document.body.innerText)];if(DLG&&DLG.yes)try{DLG.yes()}catch(e){}closeModal();S.docs.pop();return o}"""); R('Reverse Charge ohne MwSt.-Nummer des Kunden wird gestoppt', t == [False, True], t)
    # Prüfliste
    t = await f.evaluate("()=>[pivaOk('12345678903'),pivaOk('12345678901'),ibanOk('IT60 X054 2811 1010 0000 0123 456'),ibanOk('IT61X0542811101000000123456')]"); R('Prüfziffern von MwSt.-Nummer und IBAN', t == [True, False, True, False], t)
    t = await f.evaluate("""()=>{S.docs=S.docs.filter(d=>d.typ==='AB');const o=[bereitOffen().map(x=>x.t)];S.settings.iban='';S.kunden[0].sdi='';o.push(bereitOffen().map(x=>x.t));bereitModal();o.push(/Bau GmbH/.test($('#mbody').innerText),/Hans/.test($('#mbody').innerText));const vor=JSON.stringify(S.counters);bereitNr();o.push(!!S.settings.nrOk,vor===JSON.stringify(S.counters));bereitNr();S.settings.iban='IT60X0542811101000000123456';S.kunden[0].sdi='ABC1234';closeModal();const h=()=>heuteDaten().filter(x=>x.ziel.ziel==='bereit').map(x=>x.text);o.push(h());S.settings.nrOk='2027-01-20';o.push(h().length);delete S.settings.nrOk;return o}""")
    R('Prüfliste: nur Kunden mit laufenden Projekten, Nummer bleibt offen bis geklärt', t == [['Nächste Rechnung'], ['IBAN', 'Nächste Rechnung', 'SDI-Kodex oder PEC bei Firmen'], True, False, True, True, ['Erste Rechnung: Rechnungsnummer noch mit dem Steuerberater klären'], 0], t)
    # Vergessene Stunden: Freitag 15.1.2027; 6.1. Feiertag, 9.1. Samstag
    dat = "const _D=Date;window.__t='2027-01-15';Date=class extends _D{constructor(...a){a.length?super(...a):super(window.__t+'T10:00:00')}static now(){return new _D(window.__t+'T10:00:00').getTime()}}"
    await f.evaluate("()=>{const s=document.createElement('script');s.textContent=" + json.dumps(dat) + ";document.body.appendChild(s)}")
    t = await f.evaluate("""()=>{const z=(d,p)=>S.zeiten.push({id:'z'+d+p,root:'m1',p,d,h:8,l:'L1',pos:'',t:''});S.zeiten=[];const o=[stdFehlt()];z('2027-01-13','px');o.push(stdFehlt());z('2027-01-05','p0');z('2027-01-11','p0');o.push(stdFehlt());window.__t='2027-01-08';o.push(stdFehlt());window.__t='2027-01-15';const kid=S.personen.find(x=>x.id==='p0').kid,T=parent.eval('PL').termine;T[0].wer=[kid];o.push(!!kid,stdFehlt());T[0].wer=['px'];o.push(stdFehlt().length);T[0].wer=['ich'];return o}""")
    R('Stunden: erst ab dem ersten Eintrag, ohne Samstag, Feiertag und eigenen Urlaub', t == [[], [], ['2027-01-08', '2027-01-13', '2027-01-14'], ['2027-01-07'], True, ['2027-01-08', '2027-01-13', '2027-01-14'], 4], t)
    t = await f.evaluate("""()=>{const o=[heuteDaten().filter(x=>x.ziel.ziel==='stundenfehlen').map(x=>x.text)];stdFehltModal();stdFrei('2027-01-08');const q=document.querySelector('[data-sf="2027-01-13"]');q.querySelector('.sfR').value='m1';q.querySelector('.sfH').value='7,5';stdNach('2027-01-13');o.push(stdFehlt(),S.zeiten.at(-1).h,S.zeiten.at(-1).l);closeModal();return o}""")
    R('Stunden nachtragen und „War frei“', t == [['Stunden fehlen: Freitag 8.1.2027, Mittwoch 13.1.2027, Donnerstag 14.1.2027'], ['2027-01-14'], 7.5, 'L1'], t)
    t = await g.evaluate("()=>{PL.termine.push({id:'s',art:'projekt',von:'2027-01-09',bis:'2027-01-09',wer:['ich']});const r=HTT_BUERO.tagInfo('2027-01-09');PL.termine.pop();return r}"); R('Samstag zählt nur, wenn etwas eingeplant ist', t == {'feiertag': '', 'frei': False, 'geplant': True}, t)
    R('Dabei kein Programmfehler', not g.fehler, g.fehler); await g.context.close()

async def jahresende(b, U):
    """Inventur im Jänner, Inventurbericht im Paket, Prüfung der Sicherung."""
    print('Jahresende: Inventur, Paket, Sicherung')
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('lager')"); f = next(x for x in g.frames if '/angebote/' in x.url)
    await warte(g, "/Datenkern verbinden/.test(IFR.angebote.contentDocument.body.innerText)"); await f.get_by_role('button', name='Verbinden').first.click(); await g.wait_for_timeout(900)
    dat = "const _D=Date;window.__t='2027-01-10';Date=class extends _D{constructor(...a){a.length?super(...a):super(window.__t+'T10:00:00')}static now(){return new _D(window.__t+'T10:00:00').getTime()}}"
    await f.evaluate("()=>{const s=document.createElement('script');s.textContent=" + json.dumps(dat) + ";document.body.appendChild(s)}")
    # A: 10 am Stichtag, 4 im Jänner entnommen · B: 5, unverändert · C: erst im Jänner gekauft · D: 3, im Jänner aufgebraucht
    await f.evaluate("""()=>{closeModal();window.K={};for(const n of 'ABCD')K[n]=lgKey('Art '+n,'Stk');const z=(d,n,q,ek,art)=>bewAdd({d,ort:'mag',item:K[n],menge:q,ek:ek||0,art});
      window.neu=()=>{delete S.invLauf;S.inventuren=[];S.bew=[];z('2026-05-01','A',6,2,'zu');z('2026-06-01','A',4,3,'zu');z('2026-05-01','B',5,1,'zu');z('2026-05-01','D',3,1,'zu');z('2027-01-04','A',-4,0,'ab');z('2027-01-05','C',7,9,'zu');z('2027-01-05','D',-3,0,'ab');invStart('2026-12-31')};
      window.Z=n=>S.invLauf.rows.find(r=>r.item===K[n]);window.B=()=>'ABCD'.split('').map(n=>[bestand('2026-12-31')['mag|'+K[n]]||0,bestand()['mag|'+K[n]]||0])}""")
    t = await f.evaluate("()=>{neu();return ['ABCD'.split('').map(n=>Z(n)&&[Z(n).s,invSoll(Z(n))]),Z('C').ek,!!$('#invSp'),/7-mal|3 Lagerbuchungen/.test($('#invSp').innerText)]}"); R('Zählung im Jänner: Soll ist, was jetzt im Regal liegt', t == [[[10, 6], [5, 5], [0, 7], [3, 0]], 9, True, True], t)
    t = await f.evaluate("()=>{invTipp(Z('A').id,{value:'5',style:{}});invHaken(Z('B').id,true);invTipp(Z('C').id,{value:'7',style:{}});invHaken(Z('D').id,true);const d='ABCD'.split('').map(n=>invMenge(Z(n))),s=invStand();invFertigModal();const h=/zurückgerechnet/.test($('#mbody').innerText)&&/im Regal 5/.test($('#mbody').innerText);invAbschluss();closeModal();return [d,s.g,h,B(),S.inventuren[0].wert,S.inventuren[0].diff]}")
    R('Abschluss: Stichtag und heutiger Bestand stimmen beide', t == [[9, 5, 0, 3], 1, True, [[9, 5], [5, 5], [0, 7], [3, 0]], 30, 1], t)
    t = await f.evaluate("()=>{neu();invAlt(true);const s='ABCD'.split('').map(n=>Z(n)?invSoll(Z(n)):null);invTipp(Z('A').id,{value:'9',style:{}});const m=invMenge(Z('A'));return [s,m,invFertig(Z('A'))]}"); R('Schon am Stichtag gezählt: nichts wird zurückgerechnet', t == [[10, 5, None, 3], 9, True], t)
    t = await f.evaluate("()=>{neu();const T=invTeil(S.invLauf.rows,1,1).R.map(r=>r[3]);const n=invVomHandy({inv:{i:S.invLauf.id,R:[{id:Z('A').id,q:5,s:6,z:'2027-01-10T09:00:00Z'},{id:Z('B').id,ok:1,s:5,z:'2027-01-10T09:00:00Z'},{id:Z('D').id,ok:1,s:0,z:'2027-01-10T09:00:00Z'}]}});return [T,n,'ABD'.split('').map(n=>invMenge(Z(n))),mgStand().inv.R.map(r=>r.s)]}"); R('Zählung am Handy und im Magazin genauso', t == [[6, 5, 7, 0], 3, [9, 5, 3], [6, 5, 7, 0]], t)
    t = await f.evaluate("()=>{neu();S.bew=S.bew.filter(b=>b.d<'2027');S.invLauf.rows=[];render();const a=!$('#invSp');invTipp(Z('A').id,{value:'8',style:{}});return [a,Z('A').v===undefined,invMenge(Z('A')),invStich()]}"); R('Ohne Buchungen im Jänner bleibt alles wie bisher', t == [True, True, 8, '2026-12-31'], t)
    t = await f.evaluate("()=>{const T=I=>{const d=document.createElement('div');d.innerHTML=invBerichtHTML(I);return d.innerText};neu();S.invLauf.rows.forEach(r=>{r.ok=1});invAbschluss();closeModal();const I=S.inventuren[0],a=T(I),b=T({...I,quelle:'liste'});return [/zuerst verbraucht/.test(a),/letzten Einkaufspreis\./.test(a),/laut Zählliste/.test(b),/NaN|undefined/.test(a+b)]}"); R('Inventurbericht nennt die richtige Bewertung', t == [True, False, True, False], t)
    # save_pdf_html/save_pdf legen im Test nur „%PDF“ ab: Namen und Liste im ZIP prüfen
    t = await f.evaluate("""async()=>{S.docs=[];S.waren=[];const z=stbZeitraeume().find(x=>x.k==='J2026'),q=stbZeitraeume().find(x=>x.k==='J2027'),I=stbInhalt(z);STB_Z='J2026';stbModal();await new Promise(r=>setTimeout(r,400));const m=[/Inventurbericht/.test($('#mbody').innerText),$('#stbGo').disabled];let N=null;const alt=zipBauen;window.zipBauen=F=>{N=F;return new Uint8Array([1])};await stbErstellen('J2026');window.zipBauen=alt;closeModal();const L=new TextDecoder().decode(N.find(x=>x.name==='Liste.csv').data);return [I.IV.length,stbInhalt(q).IV.length,m,N.map(x=>x.name),/INVENTUR[^]*Lagerwert/.test(L)]}""")
    R('Paket enthält den Inventurbericht', t == [1, 0, [True, False], ['Inventur/Inventurbericht 2026-12-31.pdf', 'Liste.csv'], True], t)
    # Sicherung
    t = await g.evaluate(r"""async()=>{const D=window.__DATEIEN__,P=cfg.settings.kernPfad,tag=heuteISO(),T=kj(P,'sicherung','taeglich'),setz=(p,d)=>{D[p.toLowerCase()]={p,d}},da=p=>Object.keys(D).some(x=>x.startsWith(p.toLowerCase()+'\\')),lies=p=>(D[p.toLowerCase()]||{}).d;
      for(let i=1;i<=9;i++)setz(kj(T,'2025-03-0'+i,'x.json'),'{}');cfg.settings.sichZweit='E:\\Stick';const R=['belege','2026','Rechnungen','a.xml'];setz(kj(P,...R),'<ganz/>');setz(kj(P,'sicherung',...R),'<g');
      setz(kj(P,'kaputt.json'),'{"a":');await sicherungMachen(false);await loadHeute();const a=[cfg.settings.sichFehler,heute.punkte.some(x=>x.farbe==='rot'&&/kaputt.json ist nicht lesbar/.test(x.text)),da(kj(T,'2025-03-02')),da(kj('E:\\Stick','HTT-Sicherung '+tag))];
      delete D[kj(P,'kaputt.json').toLowerCase()];await sicherungMachen(false);await loadHeute();return [...a,cfg.settings.sichFehler===undefined,/geprüft/.test(cfg.settings.sichInfo),heute.punkte.some(x=>/nicht in Ordnung/.test(x.text)),da(kj(T,'2025-03-02')),lies(kj(P,'sicherung',...R)),lies(kj('E:\\Stick','HTT-Belege','2026','Rechnungen','a.xml'))]}""")
    R('Sicherung: Fehler wird gemeldet, ältere bleiben, halber Beleg wird ersetzt', t == ['kaputt.json ist nicht lesbar', True, True, True, True, True, False, False, '<ganz/>', '<ganz/>'], t)
    R('Dabei kein Programmfehler', not g.fehler, g.fehler); await g.context.close()

async def anleitung(b, U):
    """Alle Themen, Suche, Sprungknöpfe; Knopfnamen in „…“ müssen im Programm vorkommen."""
    print('Anleitung')
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.click('[data-seite="anleitung"]'); await g.wait_for_timeout(200)
    t = await g.evaluate("()=>[document.querySelectorAll('.anl-t').length,ANL.length,ANL.every(x=>{anlWahl=x.id;anlListe();return document.querySelectorAll('.anl-s li').length===x.s.length&&!/undefined/.test($('#anlR').innerText)}),document.querySelector('[data-seite=\"anleitung\"]').classList.contains('on')]"); R('Elf Themen, alle mit Schritten', t == [11, 11, True, True], t)
    await g.fill('#anlQ', 'akonto'); t = [await g.evaluate("[...document.querySelectorAll('.anl-t')].map(x=>x.dataset.anl)")]; await g.fill('#anlQ', 'xyzxyz'); t.append(await g.evaluate("document.querySelectorAll('.anl-t').length")); await g.fill('#anlQ', ''); R('Suche findet das passende Thema', t == [['angebot'], 0], t)
    import html as H
    D = [os.path.join(o, n) for o, _, L in os.walk(SRC) if 'vendor' not in o for n in L if n.endswith(('.html', '.js')) and n != 'anleitung.js']
    alles = H.unescape(''.join(open(d, encoding='utf-8').read() for d in D))
    namen = await g.evaluate("[...new Set(ANL.flatMap(x=>[x.v,x.w,x.tipp,...x.s.flat()]).filter(Boolean).flatMap(s=>[...s.matchAll(/„([^“]+)“/g)].map(m=>m[1])))]"); eigen = await g.evaluate("ANL.map(x=>x.t)")
    fehlt = [n for n in namen if n not in alles and n not in eigen]; R('Genannte Knöpfe gibt es im Programm', not fehlt and len(namen) > 50, fehlt)
    ziele = await g.evaluate("ANL.flatMap(x=>x.b.map((b,i)=>[x.id,i]))"); schlecht = []
    for th, i in ziele:
        await g.evaluate("([t,i])=>anlGehe(ANL.find(x=>x.id===t).b[i][1])", [th, i]); await g.wait_for_timeout(250)
        if await g.evaluate("tab==='anleitung'&&!aktivModul"): schlecht.append([th, i])
        await g.evaluate("seiteKlick('anleitung')")
    R('Alle Sprungknöpfe führen weiter', not schlecht, schlecht); R('Dabei kein Programmfehler', not g.fehler, g.fehler)
    t = await g.evaluate("ANL.every(x=>x.bsp&&x.bsp.length>=3&&x.s.every(y=>y[2]))"); R('Jedes Thema mit Beispiel und „Genauer erklärt“', t)
    await g.evaluate("anlWahl='dico';anlListe()"); t = await g.evaluate("[document.querySelectorAll('#anlR details.anl-g').length,document.querySelectorAll('#anlR .anl-bsp li').length]"); R('Aufklapptexte und Beispiel werden angezeigt', t == [7, 6], t)
    await g.context.close()
    print('DiCo: Hinweise für den Betreiber')
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('dico')"); await g.wait_for_timeout(2500); q = next(x for x in g.frames if '/dico-mana' in x.url)
    t = await q.evaluate("async()=>{const d=newDecl('a','el');d.desc='PV-Anlage mit Speicher';S.decls.push(d);await DB.put('decls',d);await go('editor',{curId:d.id,tab:'erkl'});const ohne=(await buildPrint(d)).includes('Hinweise für den Betreiber');await act('hinwPassend',{});const h=await buildPrint(d);return [ohne,d.hinw.liste.map(x=>x.id).join(),h.includes('Hinweise für den Betreiber')&&h.includes('autotest dell')]}"); R('Passende Hinweise werden angehakt und als Anlage gedruckt', t == [False, 'autotest,pvdc', True], t)
    t = await q.evaluate("async()=>{const d=cur();d.status='abgeschlossen';await act('hinwTog',{id:'autotest'});const n=d.hinw.liste.length;d.status='entwurf';await act('hinwTog',{id:'autotest'});return [n,d.hinw.liste.length]}"); R('Abgeschlossene Erklärung: Hinweise bleiben gesperrt', t == [2, 1], t)
    t = await q.evaluate("async()=>{const d=newDecl('d','hsg');setPath(d,'hinw.frei','Eigener <Text>');const k=tHinw(d),h=await buildPrint(d);await 0;return [k.includes('Eigener &lt;Text&gt;'),h.includes('Eigener &lt;Text&gt;'),/undefined/.test(k)]}"); R('Eigener Hinweis ohne Baustein wird gedruckt', t == [True, True, False], t)
    t = await q.evaluate("async()=>{const d=newDecl('a','el');d.customerId='';d.objectId='';const h=await buildPrint(d),f=tAllg(d);return [[...h.matchAll(/secn.>([0-9])</g)].map(x=>x[1]).join(''),h.includes('Standort der Anlage')&&!h.includes('Auftraggeber und Standort'),f.includes('>Auftraggeber</h3>')&&f.includes('>Standort der Anlage</h3>')]}"); R('Auftraggeber und Standort der Anlage sind getrennt', t == ['12345678', True, True], t)
    t = await q.evaluate("""async()=>{const al=[],wa=window.alert;window.alert=x=>al.push(x);S.customers.push({id:'kA',name:'Bau A'},{id:'kB',name:'Privat B'});S.objects.push({id:'oA',customerId:'kA',label:'Lager A',street:'Weg'},{id:'oB',customerId:'kB',label:'Haus B',street:'Gasse'});
      const d=newDecl('a','el');S.decls.push(d);await DB.put('decls',d);await go('editor',{curId:d.id,tab:'allg'});const w=(f,v)=>{const e=document.querySelector(`[data-f="${f}"]`);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))},E=[];
      w('customerId','kA');w('objectId','oB');E.push([d.customerId,d.objectId,document.querySelector('[data-f="objectId"]').value,document.body.innerText.includes('Standort von Kunde Privat B')]);const h=await buildPrint(d);E.push(/Bau A/.test(h)&&/Gasse/.test(h)&&/Proprietario.*?Privat B/s.test(h));
      await act('custDel',{id:'kB'});E.push(al.length===1&&!!custById('kB'));w('objectId','oA');w('customerId','kB');E.push(d.objectId);w('objectId','oA');w('customerId','');E.push(d.objectId);window.alert=wa;return E}""")
    R('Standort eines anderen Kunden wählbar, Kunde dann nicht löschbar', t[:3] == [['kA', 'oB', 'oB', True], True, True], t); R('Auftraggeber wechseln: eigener Standort wird geleert, fremder bleibt', t[3:] == ['', 'oA'], t)
    R('Jeder Hinweis auf Deutsch und Italienisch', await q.evaluate("HINW.length>=18&&new Set(HINW.map(x=>x.id)).size===HINW.length&&HINW.every(x=>x.de&&x.it&&x.t&&x.wann&&'abcdefg'.includes(x.g))"))
    R('Dabei kein Programmfehler', not g.fehler, g.fehler); await g.context.close()
    print('Normen')
    nj = json.loads(lies('normen.json')); R('Normenliste im Programm gleich wie auf GitHub', nj == json.loads(lies('src/normen.json')))
    R('Jede Norm mit Titel, Beschreibung, Punkten, Beispiel und Gewerk', all(x.get('titel') and x.get('d') and x.get('punkte') and x.get('beispiel') and x.get('gw') in 'abcdefg' and x.get('art') in ('standard', 'zusatz') for x in nj['info'].values()))
    g = await seite(b, U, GRUND); await warte(g, "tab==='heute'&&heute.loaded"); await g.click('[data-seite="normen"]'); await g.wait_for_selector('#nrmL .anl-t')
    t = await g.evaluate("[document.querySelectorAll('#nrmL .anl-t').length,Object.keys(nrmListe.info).length,document.querySelector('[data-seite=\"normen\"]').classList.contains('on')]"); R('Seite „Normen“ zeigt alle Normen', t[0] == t[1] > 30 and t[2], t)
    t = await g.evaluate("nrmEintraege().every(x=>{nrmWahl=x.id;nrmListeZeichnen();const r=$('#nrmR').innerText;return r.includes(x.titel)&&r.includes('Beispiel aus der Praxis')&&!/undefined/.test(r)})"); R('Jede Norm wird vollständig angezeigt', t)
    await g.click('[data-nrmgw="g"]'); await g.wait_for_selector('#nrmL .anl-t'); t = await g.evaluate("[...document.querySelectorAll('#nrmL .anl-t')].every(x=>nrmListe.info[x.dataset.nrm].gw==='g')"); R('Filter nach Gewerk', t)
    await g.click('[data-nrmgw=""]'); await g.fill('#nrmQ', 'blitzschutz'); t = await g.evaluate("[...document.querySelectorAll('#nrmL .anl-t')].map(x=>x.dataset.nrm)"); R('Suche findet die passende Norm', 'CEI EN IEC 62305-1÷4' in t, t)
    await g.fill('#nrmQ', ''); tj = json.loads(lies('normen-texte.json')); R('Normentexte gleich wie auf GitHub, jede Norm hat einen', tj == json.loads(lies('src/normen-texte.json')) and set(tj['texte']) == set(nj['info']))
    t = await g.evaluate("Object.keys(nrmTexte).filter(id=>{nrmWahl=id;nrmLeseseite();const r=$('#tab-normen').innerText;return !(r.includes(nrmTexte[id].bsp[0].t)&&r.includes('Kontrolle vor der Übergabe')&&!/undefined|\\[object/.test(r))})"); R('Jeder ausführliche Text wird vollständig angezeigt', not t, t)
    await g.evaluate("nrmWahl='CEI 64-8';renderNormen()"); await g.wait_for_selector('[data-nrmlesen]'); await g.click('[data-nrmlesen]'); ok = await g.locator('.nrm-art').count() == 1; await g.click('[data-nrmkap="2"]'); await g.click('[data-nrmzurueck]'); await g.wait_for_selector('#nrmL .anl-t'); R('„Ausführlich lesen“ öffnet den Text, „Zurück“ führt zur Übersicht', ok)
    R('Standardnormen in DiCo gleich wie in der Normenliste', all(f"{k}:'{v}'" in lies('src/module/dico-manager/index.html') for k, v in nj['normen'].items()))
    await g.click('[data-nrmdico]'); await g.wait_for_timeout(600); t = await g.evaluate("tab!=='normen'||!!aktivModul"); R('„DiCo öffnen“ führt weiter', t)
    R('Dabei kein Programmfehler', not g.fehler, g.fehler); await g.context.close()

ZU = "async()=>{let p=false;await __ZU__({preventDefault(){p=true},isPreventDefault:()=>p});if(!p)__LOG__.push('fenster zu')}"
async def schliessen(b, U):
    """X schließt immer (oder fragt sichtbar), Strg+S in jedem Modul, neue Pläne bekommen selbst eine Datei, Entwürfe der Assistenten bleiben."""
    print('Schließen und Schnellspeichern')
    fr = lambda g, m: next(x for x in g.frames if f'/{m}/' in x.url); D = {**GRUND, 'C:\\Users\\Test\\.htt\\einstellungen.json': json.dumps({'kernPfad': K})}
    zahl = "__LOG__.filter(x=>x==='fenster zu').length"
    async def auf(*ids, dat=D):
        g = await seite(b, U, dat); await warte(g, "tab==='heute'&&heute.loaded")
        for i in ids: await g.evaluate(f"seiteKlick('{MODULE[i]}')"); await warte(g, f"IFR['{i}']&&IFR['{i}'].contentDocument.readyState==='complete'"); await g.wait_for_timeout(900)
        return g
    # jedes Modul einzeln: X schließt ohne Frage, Strg+S ohne Fehler
    aus = []
    for m in MODULE:
        g = await auf(m); f = fr(g, m); await g.wait_for_timeout(300); await f.evaluate("document.querySelectorAll('.modal-bg').forEach(x=>x.remove())"); await f.evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'s',ctrlKey:true,bubbles:true,cancelable:true}))"); await g.wait_for_timeout(500)
        await g.evaluate(f"()=>{{window.zuP=({ZU})()}}"); await warte(g, zahl + '>0', 6000); n = await g.evaluate(zahl)
        if n != 1 or g.fehler: aus.append([m, n, g.fehler, await f.evaluate("[...document.querySelectorAll('.modal-bg,.modal,#dlg')].filter(x=>x.getClientRects().length).map(x=>x.innerText.slice(0,80))")])
        await g.context.close()
    R(f'X schließt und Strg+S geht in allen {len(MODULE)} Modulen', not aus, aus)
    # Stromlaufplan: alter Plan ohne Datei, danach anderes Modul offen
    g = await auf('stromlaufplan'); f = fr(g, 'stromlaufplan'); await f.evaluate("()=>{document.querySelectorAll('.modal-bg').forEach(x=>x.remove());NEU_HASH=null;curPath='';savedHash='alt'}"); await g.evaluate("seiteKlick('angebote')"); await g.wait_for_timeout(900)
    await g.evaluate(f"()=>{{window.zuP=({ZU})()}}"); await g.wait_for_timeout(700); t = [await g.evaluate("aktivModul"), await f.is_visible('[data-ask=save]'), await g.evaluate(zahl)]
    await f.click('[data-ask=cancel]'); await g.wait_for_timeout(200); t.append(await g.evaluate(zahl)); await g.evaluate(f"()=>{{window.zuP=({ZU})()}}"); await g.wait_for_timeout(700); await f.click('[data-ask=discard]'); await g.wait_for_timeout(300); t.append(await g.evaluate(zahl))
    R('X mit ungespeichertem Plan: Frage kommt sichtbar nach vorne, Abbrechen und Verwerfen gehen', t == ['stromlaufplan', True, 0, 0, 1], t); await g.context.close()
    # neuer Plan: Datei auf dem Desktop ohne Nachfrage, zweiter mit eigenem Namen, Änderung landet darin
    g = await auf('stromlaufplan'); f = fr(g, 'stromlaufplan'); neu = "async()=>{await newProjectDlg(true);NP.kd.name='Gruber Anna';NP.anlage='Haus';NP.dupOk=true;NP.teile={motor:true};npRender();document.querySelector('[data-npact=go]').click()}"
    await f.evaluate(neu); await g.wait_for_timeout(3200); p1 = await f.evaluate('curPath'); await f.evaluate(neu); await g.wait_for_timeout(3200); p2 = await f.evaluate('curPath')
    await f.fill('[data-ms=p]', '11'); await g.evaluate(f"()=>{{window.zuP=({ZU})()}}"); await warte(g, zahl + '>0', 6000); t = [p1, p2, await g.evaluate("p=>JSON.parse(__DATEIEN__[p.toLowerCase()].d).motoren[0].p", p2), await g.evaluate("__LOG__.filter(x=>/^speichern-unter/.test(x)).length"), await g.evaluate(zahl)]
    R('Neuer Plan liegt sofort auf dem Desktop; X sichert auch das Feld, in dem man gerade schreibt', p1.startswith('C:\\Users\\Test\\Desktop\\Stromlaufplan Gruber Anna - Haus') and p2.endswith(' 2.slp') and t[2:] == ['11', 0, 1], t); await g.context.close()
    g = await auf('hydraulikschema'); f = fr(g, 'hydraulikschema'); a = await f.evaluate('filePath'); await f.evaluate("()=>{doc.meta.projekt='Heizung Gruber';markDirty()}"); await g.wait_for_timeout(3600); t = [a, await f.evaluate('[filePath,dirty]')]
    R('Hydraulikschema: erste Änderung legt die Datei auf dem Desktop an', t == ['', ['C:\\Users\\Test\\Desktop\\Heizung Gruber.hydraulik', False]], t); await g.context.close()
    # Angebot: Entwurf überlebt das Schließen
    g = await auf('angebote', dat=GRUND); f = fr(g, 'angebote'); await f.evaluate("()=>{go('neu');W=newW();render()}"); await g.wait_for_timeout(1700); await f.evaluate("()=>{W.doc.betreff='Badumbau';render()}"); await g.evaluate(f"()=>{{window.zuP=({ZU})()}}"); await warte(g, zahl + '>0', 6000)
    await g.reload(); await warte(g, "tab==='heute'&&heute.loaded"); await g.evaluate("seiteKlick('angebote')"); await g.wait_for_timeout(4200); f = fr(g, 'angebote'); await f.evaluate("()=>{closeModal();go('docs')}"); t = [await f.inner_text('.ewbar')]; os.environ.get('BILD') and await g.screenshot(path=os.environ['BILD']); await f.click('.ewbar >> text=Fortsetzen'); await g.wait_for_timeout(200); t.append(await f.evaluate("[VIEW,W.doc.betreff,!!document.querySelector('.ewbar')]"))
    await f.evaluate("()=>{W.step=4;W.generated=true;render();saveDoc()}"); await g.wait_for_timeout(200); t.append(await f.evaluate("[S.docs.at(-1).betreff,ewL().length]"))
    await f.evaluate("()=>{const d=S.docs.at(-1);W={step:4,edit:true,doc:clone(d),open:{}};VIEW='neu';render();W.doc.betreff='Badumbau 2'}"); await f.evaluate("HTT_SCHNELL()"); await g.wait_for_timeout(300); t.append(await f.evaluate("[S.docs.at(-1).betreff,VIEW,S.docs.length]"))
    R('Angefangenes Angebot bleibt nach dem Schließen; Strg+S speichert und lässt offen', 'Badumbau' in t[0] and t[1] == ['neu', 'Badumbau', False] and t[2] == ['Badumbau', 0] and t[3][:2] == ['Badumbau 2', 'neu'] and not g.fehler, [t, g.fehler]); await g.context.close()

async def main():
    t0 = time.time(); aufbau()
    class H(http.server.SimpleHTTPRequestHandler):
        def log_message(s, *a): pass
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=SRC)); threading.Thread(target=srv.serve_forever, daemon=True).start(); U = f'http://127.0.0.1:{srv.server_port}/'
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=shutil.which('google-chrome') or None)
        if 'schliessen' in sys.argv[1:]: await schliessen(b, U); f = ERG.count(False); print(f'{len(ERG)} Prüfungen, {f} Fehler'); sys.exit(1 if f else 0)
        if 'projektordner' in sys.argv[1:]: await projektordner(b, U); f = ERG.count(False); print(f'{len(ERG)} Prüfungen, {f} Fehler'); sys.exit(1 if f else 0)
        await module(b, U)
        if 'angebote' in WAHL: await angebote(b, U); await preislisten(b, U); await smarthome(b, U); await loxone(b, U); await lieferangebote(b, U); await ablauf(b, U); await werkzeug(b, U); await einkauf(b, U); await lagerpreise(b, U); await handy(b, U)
        if {'angebote', 'elektroplan'} & set(WAHL): await elektro(b, U)
        if {'angebote', 'jahresbilanz'} & set(WAHL): await dateien(b, U)
        if 'jahresbilanz' in WAHL: await bilanz(b, U)
        if 'angebote' in WAHL: await monat(b, U); await bereit(b, U); await jahresende(b, U); await anleitung(b, U)
        if 'angebote' in WAHL: await uebernahme(b, U); await projektordner(b, U)
        if 'angebote' in WAHL: await magazin(b, U)
        if 'dachplaner' in WAHL: await dachplaner(b, U)
        if not sys.argv[1:] or 'vorschau' in sys.argv[1:]: await vorschau(b, U)
        if 'angebote' in WAHL: await kalkulation(b, U)
        if 'stromlaufplan' in WAHL: await stromlaufplan(b, U)
        if {'dico-manager', 'stromlaufplan'} & set(WAHL): await eingebettet(b, U)
        await schutz(b, U); await schliessen(b, U); await b.close()
    f = ERG.count(False); print(f'\n{len(ERG)} Prüfungen, {f} Fehler, {time.time() - t0:.0f} s'); sys.exit(1 if f else 0)
asyncio.run(main())
