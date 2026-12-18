'use strict';
const h=new URLSearchParams(location.hash.slice(1)), k=h.get('k')||'', hash='#k='+k;
const local=['localhost','127.0.0.1'].includes(location.hostname),storage='paulqc:venture-navy-181226-complete-v1:preview';
const enc=x=>new TextEncoder().encode(x),decode=b=>new TextDecoder().decode(b);
let key,endpoint,QC,ids;
const jumpTo=id=>'index.html'+hash+(id?'&at='+id:'');
const viewFile=id=>'photo.html'+hash+'&file='+id;
const errorScreen=(s,retry=false)=>{document.body.classList.remove('pending');document.body.innerHTML='<main style="padding:8vh 0;max-width:540px"><h1>Navy pinstripe</h1><p style="margin:20px 0">'+s+'</p>'+(retry?'<button id="try">Try again</button>':'')+'</main>';if(retry)document.getElementById('try').onclick=()=>location.reload()};
async function openBytes(b,id){
 return crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(0,12),additionalData:enc(id)},key,b.slice(12))
}
async function file(id){
 const r=await fetch('media/'+id+'.bin'+(['04','04p','index'].includes(id)?'?v=studio2':''));if(!r.ok)throw Error('Load');
 return openBytes(await r.arrayBuffer(),id)
}
async function seal(row){
 const iv=crypto.getRandomValues(new Uint8Array(12)), data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc('vote')},key,enc(JSON.stringify(row)));
 let s=String.fromCharCode(...iv);const u=new Uint8Array(data);for(let pos=0;pos<u.length;pos+=16384)s+=String.fromCharCode(...u.subarray(pos,pos+16384));return btoa(s)
}
async function readRemote(){
 for(let n=0;n<3;n++){
  const control=new AbortController(),timer=setTimeout(()=>control.abort(),14000);
  try{
   const r=await fetch(endpoint,{cache:'no-store',signal:control.signal});
   if(!r.ok)throw Error('Read');
   return await r.json()
  }catch(e){if(n===2)throw e}
  finally{clearTimeout(timer)}
  await new Promise(done=>setTimeout(done,700*(n+1)))
 }
}
async function read(){
 let db;
 if(local)db=JSON.parse(localStorage.getItem(storage+':submissions')||'{"submissions":[]}');
 else db=await readRemote();
 if(!Array.isArray(db?.submissions))throw Error('Invalid');
 const rows=await Promise.all(db.submissions.map(async v=>local?v:JSON.parse(decode(await openBytes(Uint8Array.from(atob(v),x=>x.charCodeAt(0)),'vote')))));
 if(!rows.every(r=>typeof r?.name==='string'&&r?.ids?.join()==ids.join()&&/^[KFX-]{31}$/.test(r.answers)&&typeof r?.notes==='object'&&r.notes&&Object.values(r.notes).every(v=>typeof v==='string')&&typeof r.overall==='string'&&typeof r.ts==='string'))throw Error('Invalid row');
 return {db,rows}
}
function matches(a,b){
 return a&&b&&a.name===b.name&&a.answers===b.answers&&a.overall===b.overall&&ids.every(id=>(a.notes[id]||'')===(b.notes[id]||''))
}
const readBoard=read;
async function save(row,expected){
 const {db,rows}=await read(),lower=x=>x.name.trim().toLowerCase();
 const prev=JSON.stringify(db),prior=rows.find(r=>lower(r)===lower(row));
 if(JSON.stringify(prior)!==JSON.stringify(expected))throw Error('Changed');
 const priorRows=db.submissions.filter((_,i)=>lower(rows[i])===lower(row));
 if(priorRows.length)db.history=[...priorRows,...(db.history||[])];
 db.submissions=db.submissions.filter((_,i)=>lower(rows[i])!==lower(row));
 db.submissions.unshift(local?row:await seal(row));
 if(local)localStorage.setItem(storage+':submissions',JSON.stringify(db));
 else{
  const control=new AbortController(),timer=setTimeout(()=>control.abort(),20000);
  try{if(JSON.stringify(await readRemote())!==prev)throw Error('Changed');await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(db),signal:control.signal})}
  catch{ /* Check for a recorded submission before reporting failure. */ }
  finally{clearTimeout(timer)}
 }
 const again=await read();
 if(!(db.history||[]).every(b=>(again.db.history||[]).includes(b)))throw Error('Previous answers missing');
 if(!rows.filter(x=>lower(x)!==lower(row)).every(v=>again.rows.some(x=>JSON.stringify(x)===JSON.stringify(v)))||!again.rows.some(r=>JSON.stringify(r)===JSON.stringify(row)))throw Error('Verify')
}

const blobs=new Map();
async function blob(id){
 if(!Object.hasOwn(QC.assets,id))throw Error('Unknown photo');
 if(!blobs.has(id))blobs.set(id,(async()=>{
  for(let n=0;n<3;n++){
   try{return URL.createObjectURL(new Blob([await file(id)],{type:QC.assets[id].type}))}
   catch(e){if(n===2)throw e;await new Promise(done=>setTimeout(done,700*(n+1)))}
  }
 })().catch(e=>{blobs.delete(id);throw e}));
 return blobs.get(id)
}
async function place(img,id){
 img.dataset.file=id;img.removeAttribute('src');img.closest('figure').className='loading';
 const wrapper=img.closest('a'),card=img.closest('article');
 wrapper.href=viewFile(id);
 try{
  const src=await blob(id);
  if(!img.isConnected||img.dataset.file!==id)return;
  img.src=src;await img.decode();
  if(!img.isConnected||img.dataset.file!==id)return;
  img.closest('figure').className='';wrapper.href=src;
  const dl=card.querySelector('[data-save]');
  if(dl&&dl.dataset.save===id){dl.href=src;dl.download=QC.assets[id].name}
 }catch(e){if(img.isConnected&&img.dataset.file===id)img.closest('figure').className='failed'}
}
const io=new IntersectionObserver(items=>{for(let t of items)if(t.isIntersecting){
 io.unobserve(t.target);if(!t.target.hasAttribute('src'))place(t.target,t.target.dataset.file)
}},{rootMargin:'550px 0px'});
function paint(){io.disconnect();for(let img of document.querySelectorAll('img[data-file]'))io.observe(img)}
function wireLinks(){
 for(const a of document.querySelectorAll('a[href="results.html"]'))a.href='results.html'+hash;
 for(const a of document.querySelectorAll('a[href^="index.html"]')){
  if(!a.hash.startsWith('#k='))a.href=jumpTo(a.hash.slice(1))
 }
 for(const a of document.querySelectorAll('a[href^="../References/"]'))a.href=viewFile(QC.refs[a.href.includes('Script')?0:a.href.includes('Neck')?1:2]);
}
async function photo(){
 const id=h.get('file'),a=QC.assets[id];if(!a)throw Error();
 document.getElementById('back').href=jumpTo('');
 document.getElementById('filename').textContent=a.name+' · '+a.w+' × '+a.h;
 const src=await blob(id),img=document.querySelector('#full'),dl=document.querySelector('#download');
 img.src=src;img.alt=a.name;await img.decode();img.hidden=false;document.querySelector('#loading').hidden=true;
 dl.href=src;dl.download=a.name;dl.hidden=false;
 document.getElementById('zoom').href=src
}
async function run(){
 if(!/^[a-f0-9]{64}$/.test(k))return errorScreen('Open the full review link from Apple Notes to see the photos and votes.');
 try{
  key=await crypto.subtle.importKey('raw',Uint8Array.from(k.match(/../g),v=>parseInt(v,16)),'AES-GCM',false,['encrypt','decrypt']);
  QC=JSON.parse(decode(await file('index')));endpoint=QC.store;ids=QC.ids;
  if(document.querySelector('#full'))return await photo();
  const out=document.querySelector('#out');
  if(out){out.textContent='Loading answers…';results()}else review();
  wireLinks();document.getElementById('splash').remove();document.body.classList.remove('pending');
  if(!out&&h.get('at'))requestAnimationFrame(()=>document.getElementById(h.get('at'))?.scrollIntoView({block:'start'}))
 }catch(e){errorScreen('Couldn’t open this review. Check the full link and your connection.',true)}
}
function review(){
'use strict';
const {data:V,ids,old,groups,key}=QC,$=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const words={K:'Keep',F:'Flag',X:'Kill','-':'Unrated'};
const anchor=(url,label,atr='')=>'<a href="'+esc(url)+'" '+atr+'>'+esc(label)+'</a>';
const link=(url,label)=>anchor(viewFile(url),label,'target="_blank" rel="noopener"');
const read=k=>{try{return JSON.parse(localStorage.getItem(k)||'null')}catch{return null}};
const state={answers:{},notes:{},name:'',overall:'',...read(key)};
let imported=0,mode='pairs',open=new Set(),lastView='',problem=false;
function score(id){let x=state.answers[id]||'-';return (state.notes[id]||'').trim()&&x!=='X'?'F':x}
function encode(){return ids.map(score).join('')}
if(!read(key)){
 for(const d of old){let ob=read(d.key);
  if(!ob)continue;
  for(let z of d.ids){let answer=ob.answers?.[z]||'-',note=ob.notes?.[z]||'';
   if(answer!=='-'||note.trim()){state.answers[z]=answer;state.notes[z]=note;imported++}
  }
 }
 if(imported){$('#carry').hidden=false;$('#carry').textContent='Carried over '+imported+' answers from the earlier drafts in this browser. Earlier reviews stay separate.'}
}
const seed=new URLSearchParams(location.hash.slice(1));
const v=seed.get('r');
// Distinguish this browser's draft from an identical, verified shared response.
const badge=$('#progress'),notice=$('#carry'),sender=$('#send'),hint=$('#draft-status');
const compactNotes=()=>ids.filter(id=>state.notes[id]?.trim());
let savedLocal=read(key), shared=null, checked=false, sending=false, conflict=false;
const current=()=>({name:state.name.trim()||'Anonymous',answers:encode(),ids,notes:{...state.notes},overall:state.overall});
const hasContent=()=>/[KFX]/.test(encode())||!!state.overall.trim()||compactNotes().length>0;
const confirmed=()=>shared&&matches(shared,current());
const draftOnDevice=x=>x&&((x.overall||'').trim()||ids.some(k=>/[KFX]/.test(x.answers?.[k]||'')||x.notes?.[k]?.trim()));
const restoreFromLink=!!(v&&[29,ids.length].includes(v.length)&&/^[KFX-]+$/.test(v)&&/[KFX]/.test(v)&&!draftOnDevice(savedLocal));
if(restoreFromLink)ids.slice(0,v.length).forEach((id,i)=>state.answers[id]=v[i]);
function showStatus(){
 const content=hasContent(),verified=confirmed(),n=ids.filter(k=>score(k)!=='-').length;
 let lab='',line='';
 if(sending){lab='Sending…';line='Checking delivery…'}
 else if(verified){lab='Sent';line='Answers received. You can check them in Results.'}
 else if(conflict){lab='Check draft';line='Another tab has newer edits. Copy these answers before reloading.'}
 else if(problem){lab='Unsaved';line='This browser cannot save your changes. Copy answers to keep them.'}
 else if(content&&!checked){lab='Checking…';line='Checking for an earlier submission…'}
 else if(content&&checked==='offline'){lab='Check results';line='Couldn’t check delivery. Your draft is on this device. Check Results or copy your answers.'}
 else if(content){lab='Not sent';line='Saved on this device. Send answers to share your edits.'}
 else {lab='Your notes';line='Choose a shot or add a note before sending.'}
 badge.textContent=n+' / '+ids.length+' · '+lab;
 badge.classList.toggle('unconfirmed',!!content&&!verified&&!sending);
 sender.disabled=sending||!content||!!verified||conflict;
 sender.textContent=sending?'Sending…':verified?'Sent':'Send answers';
 hint.textContent=line;
 notice.hidden=!content||!!verified||sending;
 if(!notice.hidden)notice.innerHTML='<span>'+esc(line)+'</span><a href="#feedback">Check answers</a>';
}
function showNotes(){
 const list=compactNotes(),section=$('#shot-notes');
 section.hidden=!list.length;
 section.innerHTML=list.map(id=>'<li><a href="#'+id+'">'+id+' · '+esc(V[id].label)+'</a><span>'+esc(state.notes[id])+'</span></li>').join('');
 showStatus()
}
function persist(){
 if(JSON.stringify(read(key))!==JSON.stringify(savedLocal)){
  conflict=true;showStatus();return
 }
 try{localStorage.setItem(key,JSON.stringify(state));savedLocal=JSON.parse(JSON.stringify(state));problem=false}
 catch{problem=true}
}
function checkSibling(){
 if(JSON.stringify(read(key))!==JSON.stringify(savedLocal)){conflict=true;showStatus()}
}
window.addEventListener('storage',e=>{if(e.key===key)checkSibling()});
async function reconcile(){
 if(!hasContent()){checked=true;return}
 const snapshot=current();
 try{
  const {rows}=await readBoard();
  if(!sending&&matches(snapshot,current()))shared=rows.find(r=>r.name.trim().toLowerCase()===snapshot.name.toLowerCase())||null;
  checked=true
 }catch{checked='offline'}
 showStatus()
}

function progress(){
 const code=encode(),n=s=>code.split(s).length-1,left=n('-');
 $('#progress').textContent=(ids.length-left)+' / '+ids.length+'  ·  Send';
 $('#summary').innerHTML='<div class="tally">'+Object.keys(words).map(k=>'<span><b>'+n(k)+'</b> '+words[k]+'</span>').join('')+'</div>';
 showNotes();
 $('#next').textContent=left?'Next unrated':'Review answers';
 for(let d of all('.more')){let pending=[...d.querySelectorAll('article')].filter(x=>score(x.id)==='-').length;d.querySelector('summary span').textContent=pending?' · '+pending+' unrated':' · Reviewed'}
}
function url(){try{history.replaceState(null,'',hash+'&r='+encode()+(mode==='pairs'?'':'&view='+mode)+(lastView?'&at='+lastView:''))}catch{}}
function store(){
 persist();progress();$('#copy-fallback').hidden=true;$('#status').textContent='';url()
}
function files(v){
 let choices=[link(v.image,v.label)];
 if(v.master)choices.push(link(v.master,'Master'));
 if(v.raw)choices.push(link(v.raw,v.rawID||'Raw'));
 if(v.detail)choices.push(link(v.detail,v.detailName));
 choices.push(link(v.source,v.before||'Source'));
 return '<div><span>'+anchor('#'+v.id,v.id)+'</span>'+choices.join('')+'</div>'
}
$('#filelist').innerHTML=groups.map(([slug,title])=>'<h3 class="filegroup">'+anchor('#'+slug,title)+'</h3>'+ids.filter(id=>V[id].group===slug).map(id=>files(V[id])).join('')).join('')+'<div>'+link(QC.refs[0],'Script')+link(QC.refs[1],'Neck')+link(QC.refs[2],'Sample label')+'</div><div>'+anchor('results.html','Saved answers')+'</div>';
const short={A09:'OpenAI',A10:'OpenAI',A11:'Antigravity',A12:'Antigravity',A13:'Antigravity + OpenAI',A14:'Antigravity + OpenAI',A15:'Google Flow',A16:'Google Flow',A17:'Flow · Baggy jeans',A18:'Flow · Baggy jeans'};
function tile(id){
 const v=V[id],s=score(id),title=v.engine+' · '+v.pair+' · '+v.label+' · '+id;
 let links=anchor(viewFile(v.image),'Download','data-save="'+v.image+'" target="_blank" rel="noopener"')+(v.master?link(v.master,'Master'):'')+(v.raw?link(v.raw,v.rawID||'Raw render'):'')+link(v.source,v.before||'Source')+(v.detail?link(v.detail,v.detailName):'');
 let content='<article class="variant" id="'+id+'">'+(mode==='pairs'||mode==='set'?'':'<h3>'+short[id]+'</h3>')+'<figure style="--ratio:'+v.w+' / '+v.h+'"><a class="photo" href="'+viewFile(v.image)+'" target="_blank" rel="noopener"><img data-file="'+v.image+'" width="'+v.w+'" height="'+v.h+'" loading="'+(mode!=='pairs'||id==='A09'||id==='A10'||id==='A17'||id==='A18'?'eager':'lazy')+'" decoding="async" alt="'+esc(title)+'"></a></figure>';
 content+='<div class="label"><strong>'+id+' · '+v.label+'</strong><span>'+v.w+' × '+v.h+'</span><button class="during" data-before="'+id+'" aria-pressed="false">'+(v.before?'Show '+v.before:'Show source')+'</button></div>';
 content+='<div class="controls" role="group" aria-label="'+id+' verdict">'+['K','F','X'].map(value=>'<button data-verdict="'+value+'" aria-pressed="'+(s===value)+'">'+words[value]+'</button>').join('')+'</div><textarea rows="1" data-note="'+id+'" class="'+(state.notes[id]?.trim()?'has-note':'')+'" placeholder="Notes" aria-label="Notes for '+id+'">'+esc(state.notes[id])+'</textarea><div class="source">'+links+'</div></article>';
 return content
}
const row=([name,seq],i)=>'<div class="pair"'+(seq==='A17 A18'?' id="baggy"':'')+'>'+(i===0?'':'<h3>'+esc(name)+'</h3>')+'<div class="views">'+seq.split(' ').map(tile).join('')+'</div></div>';
function section([slug,title,subtitle,main,extra]){
 let out='<section class="batch" id="'+slug+'"><div class="sectionHead"><h2>'+title+'</h2><p>'+esc(subtitle||main[0][0])+'</p>';
 if(extra.length)out+='<a class="jump" href="#'+slug+'-takes">'+ids.filter(x=>V[x].group===slug&&V[x].extra).length+' other takes</a>';
 out+='</div>'+main.map(row).join('');
 if(extra.length)out+='<details class="more" id="'+slug+'-takes" '+(open.has(slug+'-takes')?'open':'')+'><summary>Other '+title+' takes<span></span></summary>'+extra.map((p,i)=>row(p,i+1)).join('')+'</details>';
 return out+'</section>'
}
function render(){
 document.body.classList.toggle('mode',['fronts','backs'].includes(mode));
 all('.modes a').forEach(a=>a.hash==='#'+mode?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
 const front=mode==='fronts',picks=front?['A09','A11','A13','A15','A17']:['A10','A12','A14','A16','A18'];
 $('#gallery').innerHTML=mode==='set'?'<section id="set" class="batch set-view"><div class="sectionHead"><h2>Studio and flat lays</h2></div>'+row(['Black sunglasses · baggy jeans','A17 A18'],1)+row(['Flat lays · sample label','A03 A04'],2)+'</section>':mode==='pairs'?groups.map(section).join(''):'<section class="only"><div class="subhead"><h2>'+(front?'Fronts':'Backs')+'</h2>'+anchor(front?'#backs':'#fronts',front?'Compare backs':'Compare fronts')+'</div><div class="views">'+picks.map(tile).join('')+'</div></section>';
 all('.more').forEach(d=>d.ontoggle=()=>{if(d.isConnected){if(d.open)open.add(d.id);else open.delete(d.id)}});
 progress();paint()
}
function go(dest){
 $('.files').open=false;
 let targetMode=['fronts','backs','pairs','set'].includes(dest)?dest:dest==='feedback'?mode:'pairs';
 if(mode==='set'&&['A17','A18','A03','A04','baggy'].includes(dest))targetMode='set';
 if(targetMode!==mode){mode=targetMode;render()}
 if(['fronts','backs','pairs','set'].includes(dest)){lastView='';scrollTo(0,0)}
 else{
  let el=document.getElementById(dest);if(!el)return;
  let details=el.closest('.more');if(details){details.open=true;open.add(details.id)}
  lastView=dest;el.scrollIntoView({block:'start'})
 }
 url()
}
document.addEventListener('click',e=>{
 const a=e.target.closest('a[href^="#"]');
 if(a&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey){e.preventDefault();go(a.hash.slice(1));return}
 if(!e.target.closest('.files')||e.target.closest('a'))$('.files').open=false;
 const b=e.target.closest('button');if(!b)return;
 if(b.id==='next'){go(ids.find(id=>score(id)==='-')||'feedback');return}
 const card=b.closest('article');if(!card)return;
 const id=card.id,v=V[id];
 if(b.dataset.before){
  const before=b.getAttribute('aria-pressed')!=='true',p=card.querySelector('.photo'),img=p.querySelector('img');
  b.setAttribute('aria-pressed',String(before));b.textContent=before?'Show '+id:(v.before?'Show '+v.before:'Show source');
  io.unobserve(img);place(img,before?v.source:v.image);img.alt=before?'Reference for '+id:v.engine+' '+id+' '+v.label;
  card.querySelector('.label strong').textContent=before?(v.before||'Source')+' · '+v.label:id+' · '+v.label;
  card.querySelector('.label span').textContent=before?v.size.join(' × '):v.w+' × '+v.h;
  card.querySelectorAll('.controls,textarea').forEach(el=>el.hidden=before);
  card.querySelector('.source').hidden=before;
  return
 }
 if(b.dataset.verdict){const k=b.dataset.verdict;state.answers[id]=state.answers[id]===k?'-':k;update(id)}
});
function update(id){
 let card=document.getElementById(id);
 for(let b of card.querySelectorAll('[data-verdict]'))b.setAttribute('aria-pressed',String(score(id)===b.dataset.verdict));
 card.querySelector('textarea').classList.toggle('has-note',!!state.notes[id]?.trim());
 lastView=(mode==='pairs'||mode==='set')?id:'';store()
}
document.addEventListener('input',e=>{
 let id=e.target.dataset.note;
 if(id){state.notes[id]=e.target.value;update(id)}
 else if(['name','overall'].includes(e.target.id)){state[e.target.id]=e.target.value;lastView='feedback';store()}
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('.files').open){$('.files').open=false;$('.files summary').focus()}});
sender.onclick=async()=>{
 checkSibling();
 if(sender.disabled||!hasContent()||sending||conflict)return;
 const row={...current(),ts:new Date().toISOString()},msg=$('#status');
 sending=true;msg.textContent='';showStatus();
 try{
  const {rows}=await readBoard(),prior=rows.find(r=>r.name.trim().toLowerCase()===row.name.toLowerCase());
  if(!matches(row,current())||conflict){msg.textContent='You made more changes. Check your draft before sending.';return}
  if(prior&&!matches(prior,row)){
   if(!window.confirm('There are already answers under this name. Send this draft as a revision? The earlier version will stay in the review history.'))return
  }
  if(!prior||!matches(prior,row))await save(row,prior);
  checked=true;shared=row;$('#copy-fallback').hidden=true;
  if(!matches(row,current()))msg.textContent='Earlier answers received. Your latest changes are still on this device.'
 }catch{
  checked='offline';msg.textContent='Could not verify delivery. Check Results before trying again or use Copy answers.'
 }finally{sending=false;showStatus()}
};

$('#copy').onclick=async()=>{
 const t=['Venture · Navy Pinstripe',state.name,...ids.map(id=>id+': '+score(id)+' · '+V[id].engine+' · '+V[id].label+(state.notes[id]?' | '+state.notes[id]:'')),'Overall: '+state.overall].join('\n');
 try{await navigator.clipboard.writeText(t);$('#status').textContent='Answers copied.';$('#copy-fallback').hidden=true}
 catch{$('#copy-fallback').hidden=false;$('#copy-fallback').value=t;$('#copy-fallback').select();$('#status').textContent='Select and copy the answers below.'}
};
$('#overall').value=state.overall;$('#name').value=state.name;
if(['fronts','backs','set'].includes(seed.get('view')))mode=seed.get('view');
render();
const at=seed.get('at')||'';
if(at)go(at);
if(restoreFromLink||imported)store();
else if(v)url();
reconcile();
window.addEventListener('hashchange',()=>location.reload());

}
function results(){
'use strict';
const {ids,data,key}=QC;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const label={K:'Keep',F:'Flag',X:'Kill','-':'—'};
const item=id=>'<a href="'+jumpTo(id)+'">'+id+'</a><small>'+esc(data[id].engine)+' · '+esc(data[id].label)+'</small>';
document.querySelector('#links').innerHTML=ids.map(id=>'<div><span>'+id+'</span><a href="'+viewFile(data[id].image)+'" target="_blank">'+esc(data[id].engine)+' · '+esc(data[id].label)+'</a></div>').join('');
function deviceDraft(rows){
 const panel=document.querySelector('#device');panel.hidden=true;
 let d;try{d=JSON.parse(localStorage.getItem(key)||'null')}catch{return}
 if(!d)return;
 const code=ids.map(id=>{let v=d.answers?.[id]||'-';return d.notes?.[id]?.trim()&&v!=='X'?'F':v}).join('');
 const total=code.replace(/-/g,'').length;
 if(!total&&!d.overall?.trim())return;
 const localRow={name:d.name?.trim()||'Anonymous',answers:code,notes:d.notes||{},overall:d.overall||''};
 if(matches(rows?.find(x=>x.name.trim().toLowerCase()===localRow.name.toLowerCase()),localRow))return;
 panel.innerHTML=(rows?'Unsent draft':'Draft on this device')+' · '+total+' of '+ids.length+' rated. <a href="'+jumpTo('feedback')+'">Check notes and send</a>';
 panel.hidden=false
}
async function load(){
 const out=document.querySelector('#out');
 try{
 const subs=(await read()).rows.sort((a,b)=>new Date(b.ts)-new Date(a.ts));
 deviceDraft(subs);
 if(!subs.length){out.innerHTML='<p>No shared answers yet. <a href="'+jumpTo('feedback')+'">Review photos</a></p>';return}
 let counts=Object.fromEntries(ids.map(id=>[id,{K:0,F:0,X:0}]));
 let people=subs.map(m=>{
 let totals={K:0,F:0,X:0};
 const rows=ids.map(id=>{
 let index=m.ids.indexOf(id),v=index>=0?m.answers[index]:'-',note=m.notes?.[id]||'';
 if(note.trim()&&v!=='X')v='F';
 if(v==='K'||v==='F'||v==='X'){totals[v]++;counts[id][v]++}
 return '<tr><td>'+item(id)+'</td><td>'+esc(label[v]||'—')+'</td><td class="result-note">'+esc(note)+'</td></tr>'
 }).join('');
 return '<section class="person"><h2>'+esc(m.name)+'</h2><p class="muted">'+esc(new Date(m.ts).toLocaleString('en-GB'))+'</p><div class="tally"><span>'+totals.K+' Keep</span><span>'+totals.F+' Flag</span><span>'+totals.X+' Kill</span></div>'+(m.overall?'<p class="result-note">'+esc(m.overall)+'</p>':'')+'<table><thead><tr><th>Shot</th><th>Verdict</th><th>Notes</th></tr></thead><tbody>'+rows+'</tbody></table></section>'
 }).join('');
 out.innerHTML='<p class="muted">Submitted reviews</p>'+people+(subs.length>1?'<h2>Totals</h2><table><thead><tr><th>Shot</th><th>Keep</th><th>Flag</th><th>Kill</th></tr></thead><tbody>'+ids.map(id=>'<tr><td>'+item(id)+'</td><td>'+counts[id].K+'</td><td>'+counts[id].F+'</td><td>'+counts[id].X+'</td></tr>').join('')+'</tbody></table>':'')
 }catch{deviceDraft(null);out.textContent='Could not load answers. Tap Refresh to retry.'}
}
document.querySelector('#refresh').onclick=load;load();window.addEventListener('storage',load);

}
run();
