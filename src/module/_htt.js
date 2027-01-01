/* Datenkern-Anbindung für alle Module: Ordner aus HTT Büro, Sperre, Status, tägliche Sicherung */
const HTT={fs:null,
 // Kostenarten für Einkauf (Angebots-Modul) und Jahresbilanz
 kostenarten:{mat:'Material',fremd:'Fremdleistung',essen:'Essen',nacht:'Übernachtung',sprit:'Treibstoff und Maut',auto:'Fahrzeuge',buero:'Büro und Verwaltung',miete:'Miete und Entsorgung',kleid:'Arbeitskleidung',vers:'Versicherungen',werkz:'Werkzeug und Kleinmaterial',sonst:'Sonstiges'},
 j:(...a)=>a.filter(x=>x!=null&&x!=='').map((x,i,arr)=>{x=String(x);if(i)x=x.replace(/^[\\/]+/,'');if(i<arr.length-1)x=x.replace(/[\\/]+$/,'');return x}).join('\\'),
 heute:()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')},
 async cfgDatei(){return HTT.j(await HTT.fs.home(),'.htt','einstellungen.json')},
 async cfg(){try{if(!HTT.fs)return null;const p=await HTT.cfgDatei();if(!(await HTT.fs.exists(p)))return null;return JSON.parse(await HTT.fs.read(p))}catch(e){return null}},
 async kernPfad(){const c=await HTT.cfg();return(c&&c.kernPfad)||''},
 // Projektdateien gehören in den Projektordner (HTT Büro, projektordner.js), alles andere auf den Desktop
 async projDir(pnr,art){try{return pnr&&window.HTT_BUERO&&HTT_BUERO.projDir?(await HTT_BUERO.projDir(pnr,art))||'':''}catch(e){return ''}},
 async aufDesktop(p){const T=window.__TAURI__;try{return String(p).replace(/[\\/][^\\/]*$/,'').toLowerCase()===String(await T.path.desktopDir()).replace(/[\\/]+$/,'').toLowerCase()}catch(e){return false}},
 async ziel(pnr,art,name){const d=await HTT.projDir(pnr,art);if(d)return{p:HTT.j(d,name),t:'Projektordner '+pnr+' · '+art};const T=window.__TAURI__;return{p:await T.path.join(await T.path.desktopDir(),name),t:'Desktop'}},
 async zentrale(){return !!(await HTT.cfg())},
 // Sperre: nur eine App schreibt gleichzeitig in den Datenkern (max. 3 s warten, Sperre verfällt nach 15 s)
 async sperre(pfad,fn){const d=HTT.j(pfad,'_lock'),lk=HTT.j(d,'kern.lock');
  for(let i=0;i<30;i++){let frei=true;try{if(await HTT.fs.exists(lk)){const t=+(await HTT.fs.read(lk))||0;if(Date.now()-t<15000)frei=false}}catch(e){}if(frei)break;await new Promise(r=>setTimeout(r,100))}
  try{await HTT.fs.mkdir(d);await HTT.fs.write(lk,String(Date.now()))}catch(e){}
  try{return await fn()}finally{try{await HTT.fs.remove(lk)}catch(e){}}},
 async status(pfad,o){try{const d=HTT.j(pfad,'_status');await HTT.fs.mkdir(d);const f=HTT.j(d,o.app+'.json');let alt={};try{if(await HTT.fs.exists(f))alt=JSON.parse(await HTT.fs.read(f))}catch(e){}
  await HTT.fs.write(f,JSON.stringify({...alt,...o,last:new Date().toISOString()},null,1))}catch(e){}},
 // Tägliche Sicherung in HTT-Daten\sicherung\<app>\, ältere als „tage“ werden entfernt
 async sicherung(pfad,app,daten,tage=30){const d=HTT.j(pfad,'sicherung',app),f=HTT.j(d,`${app}_${HTT.heute()}.json`);await HTT.fs.mkdir(d);await HTT.fs.write(f,daten);
  try{const g=new Date(Date.now()-tage*864e5).toISOString().slice(0,10);for(const n of await HTT.fs.list(d)){const m=String(n).match(/_(\d{4}-\d{2}-\d{2})\.json$/);if(m&&m[1]<g)await HTT.fs.remove(HTT.j(d,n))}}catch(e){}
  await HTT.status(pfad,{app,sicherung:HTT.heute()});return f}};
// Dateizugriff; im eingebetteten Stromlaufplan (DiCo) gibt es keinen
if(window.__TAURI__&&window.__TAURI__.fs&&!/[?&]embed\b/.test(location.search)){const T=window.__TAURI__,F=T.fs;HTT.fs={exists:p=>F.exists(p),read:p=>F.readTextFile(p),write:(p,d)=>F.writeTextFile(p,d),mkdir:p=>F.mkdir(p,{recursive:true}).catch(()=>{}),list:async d=>(await F.readDir(d)).map(e=>e.name),remove:p=>F.remove(p),home:()=>T.path.homeDir()}}
