/* Lieferantenangebote (PDF) lesen – gemeinsam für Angebote und Badplaner.
   Liest nach Spalten: Kopfzeile (Beschreibung, Menge, Einzelpreis, Rabatt, Betrag) suchen, dann Zeile für Zeile. */
(function(){'use strict';
const Z=s=>parseFloat(String(s).replace(/\./g,'').replace(',','.')),r2=x=>Math.round(x*100+1e-7)/100;
const EH={st:'Stk',stk:'Stk',stück:'Stk',pz:'Stk',nr:'Stk',m:'m',mt:'m',lfm:'m','m²':'m²',m2:'m²',mq:'m²',psch:'psch',kg:'Stk',set:'Stk'};
const G='\\d{1,3}(?:\\.\\d{3})*,\\d{2,3}',EHR='(?:Stk|Stück|ST|PZ|NR|m²|m2|mq|lfm|MT|M|psch|kg|Set)\\.?';
const ZAHL=new RegExp('^(?:('+EHR+')\\s+)?('+G+'|\\d{1,4})\\s*(?:('+EHR+')\\s+)?('+G+')\\s*€?((?:\\s+\\d{1,2}(?:,\\d)?(?!\\d*,?\\d)(?:[/+]\\d{1,2}(?:,\\d)?(?!\\d*,?\\d))*)*?)(?:\\s+('+G+')\\s*€?(?:\\s+(?:22|10|4|0))?|\\s+(N))?$','i');
const datum=t=>{const m=String(t).match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);return m?`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`:''};
const plus=(d,n)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
/* Positionen, die keine Ware sind */
const dienst=t=>/^(inbetriebnahme|transport|verpackung|lieferspesen|spesen|aufma(ss|ß)|montage(?![a-z])|kundendienst|trasporto|messa in (funzione|servizio)|montaggio)/i.test(t.trim());
/* Badteil: zu welchem Objekt im Badplaner gehört der Artikel? */
const BAD=[['us',/unterschrank|möbelunterteil|mobile sotto/i],['dwand',/duschkabine|schiebekabine|rundkabine|duschwand|duschabtrennung|duschtür|schiebetür|walk.?in|box doccia/i],
 ['wc',/\bwc\b|spülkasten|drückerplatte|betätigungsplatte|klosett|cassetta|vaso/i],['bidet',/bidet/i],
 ['dusche',/dusch|brause|unterputzkörper|deckenarm|anschlussbogen|ablaufgarnitur|wannenrandabdichtung|racofix|doccia/i],['wanne',/badewanne|\bwanne\b|vasca/i],
 ['wt',/waschtisch|waschbecken|siphon|eckventil|lippendichtung|lavabo/i],['spiegel',/spiegel|specchio/i],['leuchte',/leuchte|lampe|lampada/i],['hk',/handtuchheiz|badheizkörper|heizkörper|scaldasalviette/i],['zub',/garnitur|halter|haken|ablage|seifen|accessor/i]];
const badTeil=t=>{if(/bürstengarnitur|rollenhalter|papierhalter|handtuchhalter/i.test(t))return'zub';const s=t.split(/[,/]/)[0],x=BAD.find(b=>b[1].test(s))||BAD.find(b=>b[1].test(t));return x?x[0]:''};
async function lib(){const V='../elektroplan/vendor/',L=await import(new URL(V+'pdf.min.mjs',document.baseURI).href);L.GlobalWorkerOptions.workerSrc=new URL(V+'pdf.worker.min.mjs',document.baseURI).href;return L}
async function lesen(buf){const L=await lib(),doc=await L.getDocument({data:new Uint8Array(buf),isEvalSupported:false}).promise,S=[];
 for(let i=1;i<=doc.numPages;i++){const pg=await doc.getPage(i),c=await pg.getTextContent(),R=[],W={};
  // Weiche Trennstriche lässt der PDF-Leser weg („10-12 kW“ wird „1012 kW“) – aus den Zeichenbefehlen zurückholen
  try{const o=await pg.getOperatorList();o.fnArray.forEach((f,j)=>{if(f!==L.OPS.showText)return;const t=(o.argsArray[j][0]||[]).map(g=>g&&g.unicode||'').join('');if(t.includes('\u00ad'))W[t.replace(/\u00ad/g,'').trim()]=t.replace(/\u00ad/g,'-').trim()})}catch(e){}
  c.items.filter(x=>x.str.trim()).map(x=>({x:x.transform[4],y:x.transform[5],w:x.width,h:x.height,s:W[x.str.trim()]||x.str.replace(/\u00ad/g,'-').trim()})).forEach(t=>{let z=R.find(z=>Math.abs(z.y-t.y)<2.2);if(!z)R.push(z={y:t.y,t:[]});z.t.push(t)});
  // Fettdruck durch doppeltes Schreiben: Teilstücke, die in einem längeren Text liegen, weglassen
  R.sort((a,b)=>b.y-a.y).forEach(z=>{z.t=z.t.filter((t,i)=>!z.t.some((u,j)=>j!==i&&u.s.includes(t.s)&&u.x<=t.x+1&&u.x+u.w>=t.x+t.w-1.5&&(u.s.length>t.s.length||j<i)));z.t.sort((a,b)=>a.x-b.x)});S.push(R)}
 return auswerten(S)}
const text=T=>{let o='',e=null;T.forEach(t=>{o+=(e!=null&&t.x-e<1&&!/^[A-ZÄÖÜ]/.test(t.s)?'':e!=null?' ':'')+t.s;e=t.x+t.w});return o.replace(/\s+/g,' ').trim()};
function auswerten(S){const alles=S.map(R=>R.map(z=>text(z.t)).join('\n')).join('\n'),P=[];let K=null,akt=null;
 const mitte=S.some(R=>{let k=null;return R.some(z=>{const b=z.t.find(t=>/^Beschreibung/.test(t.s)),q=z.t.find(t=>/^(Menge|M\.E\.)/.test(t.s));if(b&&q){k={d:b.x-4,r:q.x-9};return false}return k&&ZAHL.test(text(z.t.filter(t=>t.x>=k.r)))&&!z.t.some(t=>t.x>=k.d&&t.x<k.r)&&z.t.some(t=>t.x<k.d)})});
 const kopfz=R=>R.some(z=>z.t.some(t=>/^(Beschreibung|Descrizione)/.test(t.s))&&z.t.some(t=>/^(Einzelpr|Prezzo)/i.test(t.s)));
 for(const R of S){if(kopfz(R))K=null;for(const z of R){const f=re=>z.t.find(t=>re.test(t.s)),d=f(/^(Beschreibung|Descrizione)/),e=f(/^(Einzelpr|Prezzo)/i),q=f(/^(Menge|M\.E\.|Qt)/);
   if(d&&e&&q){K={d:d.x-4,r:Math.min(...z.t.filter(t=>/^(Menge|M\.E\.|Qt)/.test(t.s)).map(t=>t.x))-9};z.kopf=true;akt=akt&&!akt.ep?null:akt;if(akt&&!akt.neu)akt.y=null;continue}
   if(!K||z.kopf)continue;
   const li=z.t.filter(t=>t.x<K.d),mi=z.t.filter(t=>t.x>=K.d&&t.x<K.r),re=text(z.t.filter(t=>t.x>=K.r)),code=li.map(t=>t.s).filter(s=>!/^(\d{1,2}(\.\d{1,3})?|\*)$/.test(s)).join(' ').replace(/^\*\s*/,'').replace(/^\d{1,2}\.\d{1,3}\s+/,'').trim(),pos=li.some(t=>/^\d{1,2}(\.\d{1,3})?$/.test(t.s));
   const m=re.match(ZAHL);let t=text(mi);if(/^(gesamtbetr|summe|zwischensumme|grundlage|totale)/i.test(text(li)+t)){akt=null;continue}
   if(m&&mitte){const N=R.filter(y=>y!==z&&!y.t.some(t=>t.x<K.d||t.x>=K.r)&&y.t.length);let d0=0;const o=[],u=[];for(;;){const a=N.filter(y=>y.y>z.y+d0+1).pop(),b=N.find(y=>y.y<z.y-d0-1);if(!a||!b)break;const da=a.y-z.y,db=z.y-b.y,h=a.t[0].h;if(Math.abs(da-db)>2.5||Math.abs(h-b.t[0].h)>.4||da-d0>h*1.25)break;o.unshift(text(a.t));u.push(text(b.t));d0=da}t=[...o,t,...u].filter(Boolean).join(' ')}
   if(m&&(t||code||akt&&!akt.ep)){if(!akt||akt.ep!=null||code)P.push(akt={nr:code,t,h:(mi[0]||{}).h,y:z.y});else if(t)akt.t=(akt.t+' '+t).trim();
     akt.y=z.y;akt.e=EH[String(m[1]||m[3]||'st').toLowerCase().replace('.','')]||'Stk';akt.q=/,/.test(m[2])?Z(m[2]):+m[2];akt.lp=Z(m[4]);const rb=(m[5]||'').trim().split(/[\s/+]+/).filter(Boolean).map(Z);akt.rab=rb;akt.ges=m[6]?Z(m[6]):null;akt.netto=!!m[7];akt.ep=1}
   else if(z.y<60){}   // Fußzeile
   else if(code&&/[A-Z0-9]{3}/i.test(code)&&t){akt={nr:code,t,h:mi[0].h,y:z.y};akt.offen=true;P.push(akt)}
   else if(pos){akt=null}
   else if(mitte){}
   else if(akt&&t&&(akt.neu||akt.y==null)&&akt.neu&&mi[0]&&Math.abs(mi[0].h-akt.h)<.6&&akt.t.length<260){akt.t+=' '+t;akt.y=z.y;akt.neu=false}
   else if(akt&&t&&akt.y!=null&&Math.abs(mi[0].h-akt.h)<.6&&akt.y-z.y<akt.h*1.7&&akt.y>z.y&&akt.t.length<260){akt.t+=' '+t;akt.y=z.y}
   else if(akt&&t&&akt.ep!=null&&z.y>60)akt.y=null}
  if(akt){akt.neu=akt.y!=null;akt.y=null}}
 const L=P.filter(p=>p.ep).map(p=>{const v=p.ges==null,f=(p.rab||[]).reduce((a,r)=>a*(1-r/100),1);return{nr:p.nr,t:p.t.replace(/\s+/g,' ').trim(),q:p.q,e:p.e,lp:p.lp,rab:p.rab.length?p.rab.join('+'):'',ek:r2(v?p.lp*f:p.ges/p.q),ges:p.ges,var:v,fix:p.netto,art:dienst(p.t)?'d':'m',bad:badTeil(p.t),stimmt:v||Math.abs(p.q*p.lp*f-p.ges)<.06}});
 const sum=r2(L.reduce((s,p)=>s+(p.ges||0),0)),betr=(alles.match(new RegExp(G,'g'))||[]).map(Z);
 const m1=alles.match(/Nr\.?\s*([\w/.-]+)\s+vom\s+(\d{1,2}\.\d{1,2}\.\d{4})/),m2=alles.match(/Dokumentnummer:?\s*(\S+)/),m3=alles.match(/\b(\d{2}\/\d{4}\/\d{3,}(?:-\d+)?)/);
 const d=datum(m1?m1[2]:(alles.match(/Datum:?\s*(\d{1,2}\.\d{1,2}\.\d{4})/)||alles.match(/(\d{1,2}\.\d{1,2}\.\d{4})/)||[])[1]||''),g=alles.match(/(?:G[üu]ltigkeit|g[üu]ltig)[\s\S]{0,90}?(\d{1,3})\s*Tag/i);
 const fi=[...alles.matchAll(/([A-ZÄÖÜ][\w.&äöüÄÖÜ-]*(?:\s[A-ZÄÖÜ][\w.&äöüÄÖÜ-]*){0,2})\s+(GmbH|AG|S\.?r\.?l\.?|SpA|KG|OHG)\b/g)].map(x=>(x[1].replace(/^(Firma|Fa\.)\s+/,'').replace(/([a-zäöü]{4,})\1/,'$1')+' '+x[2]).trim()).filter(x=>!/^HTT\b/i.test(x));
 const zl={};fi.forEach(x=>zl[x]=(zl[x]||0)+1);const lief=Object.keys(zl).sort((a,b)=>zl[b]-zl[a]||a.length-b.length)[0]||'';
 return{lief,nr:m1?m1[1]:m2?m2[1]:m3?m3[1]:'',d,bis:d&&g?plus(d,+g[1]):'',tage:g?+g[1]:0,pos:L,summe:sum,summeOk:L.length>0&&betr.filter(b=>Math.abs(b-sum)<.011).length>(L.some(p=>p.ges===sum)?1:0),rabatt:L.some(p=>p.rab),leer:!alles.trim()}}
/* Artikelbezeichnung kürzen: am letzten Komma vor der Grenze */
const kurz=(t,n=80)=>{t=String(t).replace(/\s*=>\s*NETTOPREIS/i,'');if(t.length<=n)return t;const i=t.lastIndexOf(',',n);return i>24?t.slice(0,i):t.slice(0,n).replace(/\s+\S*$/,'')+' …'};
/* Einkaufspreise bestimmen. nachschlagen(nummern) → Map(nr → {lp,ek}) aus der Preisliste des Lieferanten.
   Quelle: 'rab' Rabatt steht im Angebot · 'liste' Preisliste · 'fix' Nettopreis · 'offen' nur Listenpreis bekannt */
const nrK=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'').replace(/^0+/,'');
function preise(D,M){const T=[];D.pos.forEach(p=>{const l=M&&M.get(nrK(p.nr));p.pl=l||null;if(p.fix||p.art==='d')p.src='fix';else if(D.rabatt)p.src='rab';else if(l&&l.ek>0){p.src='liste';p.ek=l.ek;if(l.lp>0)T.push(1-l.ek/l.lp)}else p.src='offen'});
 T.sort((a,b)=>a-b);D.schaetz=T.length?Math.round(T[T.length>>1]*100):0;if(D.offenRab==null)D.offenRab=D.schaetz;D.pos.filter(p=>p.src==='offen').forEach(p=>p.ek=r2(p.lp*(1-D.offenRab/100)));return D}
const QU={rab:'Rabatt laut Angebot',liste:'aus deiner Preisliste',fix:'Nettopreis',offen:'Rabatt prüfen'};
window.HTT_ANG={kurz,nrK,preise,QU,lesen,auswerten,dienst,badTeil,plus};
})();
