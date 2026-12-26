/* Gemeinsame Teile von Elektroplan und Badplaner (Dateien, Fenster, Grundriss-Unterlage) */
const inv=(c,a)=>TAU.core.invoke(c,a);
const $=s=>document.querySelector(s);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const J=(...a)=>a.filter(x=>x!=null&&x!=='').map((x,i,arr)=>{x=String(x);if(i)x=x.replace(/^[\\/]+/,'');if(i<arr.length-1)x=x.replace(/[\\/]+$/,'');return x}).join('\\');
const heute=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
const uid=()=>Math.random().toString(36).slice(2,10);
const clone=o=>JSON.parse(JSON.stringify(o));
const datDE=d=>{if(!d)return '';const m=String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);return m?`${m[3]}.${m[2]}.${m[1]}`:d};
const zahl=v=>{const n=parseFloat(String(v==null?'':v).replace(',','.'));return isFinite(n)?n:0};
const f1=(n,d=1)=>(Math.round(n*Math.pow(10,d))/Math.pow(10,d)).toLocaleString('de-DE');
function modal(html){$('#mbox').innerHTML=html;$('#modal').style.display='flex'}
function modalZu(){$('#modal').style.display='none'}
function flaeche(r){const p=r.pts;let a=0;for(let i=0;i<p.length;i++){const [x1,y1]=p[i],[x2,y2]=p[(i+1)%p.length];a+=x1*y2-x2*y1}return Math.abs(a/2)}
function innen(r,x,y){const p=r.pts;let c=false;for(let i=0,j=p.length-1;i<p.length;j=i++){const [xi,yi]=p[i],[xj,yj]=p[j];if(((yi>y)!==(yj>y))&&(x<(xj-xi)*(y-yi)/(yj-yi)+xi))c=!c}return c}
async function kernPfad(){
 try{if(window.parent!==window&&window.parent.cfg&&window.parent.cfg.settings)return window.parent.cfg.settings.kernPfad||''}catch(e){}
 if(!TAU)return '';
 try{const h=await TAU.path.homeDir();const c=JSON.parse(await inv('read_text',{path:J(h,'.htt','einstellungen.json')}));return c.kernPfad||''}catch(e){return ''}}
async function lies(p){try{return JSON.parse(await inv('read_text',{path:p}))}catch(e){return null}}
async function kernLaden(){K.pfad=await kernPfad();if(!K.pfad||!TAU)return;
 const [f,ku,pr]=await Promise.all(['firma.json','kunden.json','projekte.json'].map(n=>lies(J(K.pfad,n))));
 K.firma=(f&&f.daten)||null;const E=x=>((x&&x.eintraege)||[]).filter(e=>!e.geloescht);K.kunden=E(ku);K.projekte=E(pr)}
function speichernBald(){clearTimeout(SPT);SPT=setTimeout(speichern,600)}
async function sperre(fn){if(!K.pfad||!TAU)return fn();const d=J(K.pfad,'_lock'),lk=J(d,'kern.lock');
 for(let i=0;i<30;i++){let frei=true;try{if(await inv('path_exists',{path:lk})){const t=+(await inv('read_text',{path:lk}))||0;if(Date.now()-t<15000)frei=false}}catch(e){}if(frei)break;await new Promise(r=>setTimeout(r,100))}
 try{await inv('make_dir',{path:d});await inv('write_text',{path:lk,data:String(Date.now())})}catch(e){}
 try{return await fn()}finally{try{await inv('write_text',{path:lk,data:'0'})}catch(e){}}}
async function planSichern(){if(!P)return;if(!D.liste.includes(P)){P.nr=naechsteNr();D.liste.push(P)}P.geaendert=new Date().toISOString();await speichern()}
const MEHR=I=>`<details class="mehr" onclick="event.stopPropagation()"><summary title="Weitere Aktionen">⋯</summary><div class="mmenu">${I.filter(Boolean).map(([t,on,c])=>`<button class="${c||''}" onclick="${on}">${t}</button>`).join('')}</div></details>`;
const LEER=(ic,t,txt,btn)=>`<div class="leer"><div class="li">${ic}</div><b>${t}</b><div>${txt}</div>${btn?`<div style="margin-top:14px">${btn}</div>`:''}</div>`;
function svPunkt(e){const sv=$('#sv'),b=sv.getBoundingClientRect();return [VW.x+(e.clientX-b.left)/VW.s,VW.y+(e.clientY-b.top)/VW.s]}
function bildSkalieren(url,max=3600){return new Promise((res,rej)=>{const im=new Image();im.onload=()=>{const s=Math.min(1,max/Math.max(im.naturalWidth||im.width,im.naturalHeight||im.height));const w=Math.round((im.naturalWidth||im.width||1600)*s),h=Math.round((im.naturalHeight||im.height||1000)*s);
  const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,w,h);x.drawImage(im,0,0,w,h);res({url:c.toDataURL('image/png'),w,h})};im.onerror=()=>rej(new Error('Bild nicht lesbar'));im.src=url})}
async function dxfZuBild(txt){const d=dxfLesen(txt);const {S,T}=dxfSegmente(d);if(!S.length)throw new Error('In der DXF-Datei wurden keine Linien gefunden');
 let x0=1e12,y0=1e12,x1=-1e12,y1=-1e12;S.forEach(s=>s.forEach(([x,y])=>{x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y)}));
 const rand=50,bw=x1-x0+2*rand,bh=y1-y0+2*rand,pxcm=Math.min(3,3600/Math.max(bw,bh));const c=document.createElement('canvas');c.width=Math.round(bw*pxcm);c.height=Math.round(bh*pxcm);
 const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.strokeStyle='#333';g.lineWidth=Math.max(1,pxcm*0.8);g.beginPath();S.forEach(([[ax,ay],[bx,by]])=>{g.moveTo((ax-x0+rand)*pxcm,(ay-y0+rand)*pxcm);g.lineTo((bx-x0+rand)*pxcm,(by-y0+rand)*pxcm)});g.stroke();
 g.fillStyle='#555';g.font=`${Math.round(14*pxcm)}px Arial`;T.forEach(t=>g.fillText(t.t,(t.p[0]-x0+rand)*pxcm,(t.p[1]-y0+rand)*pxcm));
 return {url:c.toDataURL('image/png'),w:c.width,h:c.height,cmpx:1/pxcm}}
async function desk(name){try{const d=await TAU.path.desktopDir();return await TAU.path.join(d,name)}catch(e){return name}}
