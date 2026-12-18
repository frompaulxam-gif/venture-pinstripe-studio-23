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
 const r=await fetch('media/'+id+'.bin',{signal:AbortSignal.timeout(60000)});
 if(!r.ok)throw Error('Load');
 return openBytes(await r.arrayBuffer(),id)
}
async function seal(row){
 const iv=crypto.getRandomValues(new Uint8Array(12)), data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc('vote')},key,enc(JSON.stringify(row)));
 let s=String.fromCharCode(...iv);const u=new Uint8Array(data);for(let pos=0;pos<u.length;pos+=16384)s+=String.fromCharCode(...u.subarray(pos,pos+16384));return btoa(s)
}
async function readRemote(){
 for(let n=0;n<2;n++){
  const control=new AbortController(),timer=setTimeout(()=>control.abort(),6500);
  try{
   const r=await fetch(endpoint,{cache:'no-store',signal:control.signal});
   if(!r.ok)throw Error('Read');
   return await r.json()
  }catch(e){if(n===1)throw e}
  finally{clearTimeout(timer)}
  await new Promise(done=>setTimeout(done,700*(n+1)))
 }
}
function validVotes(s,order){return typeof s==='string'&&s.length===order.length&&/^[KFX-]+$/.test(s)}
async function read(){
 let db;
 if(local)db=JSON.parse(localStorage.getItem(storage+':submissions')||'{"submissions":[]}');
 else db=await readRemote();
 if(!Array.isArray(db?.submissions))throw Error('Invalid');
 const rows=await Promise.all(db.submissions.map(async v=>local?v:JSON.parse(decode(await openBytes(Uint8Array.from(atob(v),x=>x.charCodeAt(0)),'vote')))));
 // Only widen a verified legacy row in memory. Writes happen on actual edits only.
 for(const row of rows){
  if(!Array.isArray(row?.ids))throw Error('Invalid IDs');
  if(row.ids.join()!==QC.priorIds.join())continue;
  if(typeof row.answers!=='string'||!validVotes(row.answers,QC.priorIds))throw Error('Invalid prior votes');
  if(validVotes(row.votes,QC.priorIds))row.votes=row.votes.padEnd(ids.length,'-');
  row.answers=row.answers.padEnd(ids.length,'-');row.ids=ids
 }
 if(!rows.every(r=>typeof r?.name==='string'&&r?.ids?.join()==ids.join()&&validVotes(r.answers,ids)&&typeof r?.notes==='object'&&r.notes&&Object.values(r.notes).every(v=>typeof v==='string')&&typeof r.overall==='string'&&typeof r.ts==='string'))throw Error('Invalid row');
 return {db,rows}
}

// Per-field outbox in the original draft. Keep raw votes as well as effective
// note-aware scores. Only the encrypted row ever leaves the browser.
function studioSync(){
 const storageKey=QC.key, fields=['name','overall',...ids.flatMap(i=>['v'+i,'t'+i])];
 const fresh=()=>crypto.randomUUID(), eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const present=x=>typeof x==='string'&&x.trim().length>0;
 const value=(field,source)=>source?.[field]??(field[0]==='v'?'-':'');
 const hasValue=(f,x)=>present(x)&&!(f[0]==='v'&&x==='-');
 const copy=x=>JSON.parse(JSON.stringify(x));
 const display=n=>n.trim()||'Anonymous',normal=n=>display(n).toLowerCase();
 const empty=()=>({answers:{},notes:{},name:'',overall:''});
 function get(){
  const v=JSON.parse(localStorage.getItem(storageKey)||'null');
  if(v&&(!v.answers||!v.notes||typeof v.overall!=='string'||typeof v.name!=='string'))throw Error('Invalid local draft');
  return v
 }
 function pack(x){
  const f={name:x.name,overall:x.overall};
  for(const id of ids){f['v'+id]=x.answers[id]||'-';f['t'+id]=x.notes[id]||''}
  return f
 }
 function assign(x,f,val){
  if(f==='name'||f==='overall')x[f]=val;
  else if(f[0]==='v')x.answers[f.slice(1)]=val;
  else x.notes[f.slice(1)]=val
 }
 function fromRow(r){
  if(!r)return {};
  const votes=validVotes(r.votes,ids)?r.votes:r.answers;
  const f={name:r.name==='Anonymous'?'':r.name,overall:r.overall};
  ids.forEach((id,i)=>{f['v'+id]=votes[i];f['t'+id]=r.notes[id]||''});
  return f
 }
 function migrate(doc){
  if(doc._sync?.version===2)return doc;
  const values=pack(doc),outbox={};
  for(const f of fields)if(hasValue(f,values[f]))outbox[f]={from:value(f),to:values[f],id:fresh(),legacy:true};
  doc._sync={version:2,base:{},outbox,conflicts:{},rid:fresh(),attached:false};
  return doc
 }
 let memoryOnly=false,invalid=false,doc;
 try{doc=migrate(get()||empty())}catch(e){invalid=true;doc=migrate(empty())}
 let scheduled,running=false,again=false,backoff=1000,phase='checking',refresh=()=>{},verified=false;
 const meta=()=>doc._sync;
 const dirty=()=>Object.keys(meta().outbox).length>0;
 const conflict=()=>Object.keys(meta().conflicts).length>0;
 const nonempty=()=>{const vals=pack(doc);return fields.some(f=>f!=='name'&&hasValue(f,vals[f]))};
 function persist(){
  if(invalid)return;
  try{const value=JSON.stringify(doc);if(localStorage.getItem(storageKey)!==value)localStorage.setItem(storageKey,value);memoryOnly=false}catch{memoryOnly=true}
 }
 function latest(){
  if(memoryOnly||invalid)return;
  let x;try{x=get()}catch{invalid=true;return}
  if(x&&!eq(doc,x)){doc=migrate(x);verified=false}
 }
 function tell(status=phase){
  phase=status;
  let text=phase,help='';
  if(invalid){text='Device error';help='The saved draft could not be read. This tab will not overwrite it. Copy your answers.'}
  else if(conflict()){text='Check edits';help='Two versions differ. Both are kept. Choose which to use below.'}
  else if(phase==='Offline'||phase==='Retrying'){
   help=dirty()?'Changes are on this device. Sync will retry automatically.':'Could not check the latest answers. Retrying automatically.'
  }else if(phase==='waiting'){text='On device';help='Your name will sync with your first answer.'}
  else if(dirty()){text='Saving…';help='Saved on this device. Syncing changes…'}
  else if(verified&&meta().attached){text='Saved';help='Saved and verified in Results.'}
  else if(phase==='checking'){text='Checking…';help='Checking for saved answers…'}
  else{text='Autosave on';help='Your answers save automatically.'}
  if(memoryOnly&&!invalid){
   if(dirty())text='Keep open';
   help=dirty()?'Device storage is unavailable. Keep this tab open while sync retries.':'Device storage is unavailable. '+help
  }
  refresh({doc:copy(doc),text,help,warning:conflict()||invalid||memoryOnly||['Retrying','Offline'].includes(text),phase})
 }
 function schedule(ms=0){
  clearTimeout(scheduled);
  if(invalid)return;
  scheduled=setTimeout(run,ms)
 }
 function edit(f,val,resolve=false){
  if(!fields.includes(f))return;
  latest();
  const m=meta(),previous=value(f,pack(doc));
  if(!resolve&&previous===val)return;
  m.outbox[f]={from:m.outbox[f]?.from??value(f,m.base),seen:m.outbox[f]?.seen??m.stamps?.[f]??'',to:val,id:fresh()};
  delete m.conflicts[f];assign(doc,f,val);verified=false;
  persist();tell('pending');schedule(f[0]==='v'?35:500)
 }
 function choose(f,ours){
  const alt=meta().conflicts[f];if(!alt)return;
  latest();if(!eq(alt,meta().conflicts[f])){tell();return}
  if(ours)edit(f,alt.local,true);
  else {delete meta().conflicts[f];persist();tell();schedule()}
 }
 function target(rows,m,values){
  const r=rows.find(x=>x.rid===m.rid);
  if(r)return r;
  const name=m.attached?value('name',m.base):values.name;
  return rows.find(x=>normal(x.name)===normal(name))
 }
 function merge(row,sent){
  const m=meta(),remote=fromRow(row);
  if(!row&&m.attached)throw Error('Missing row');
  if(row?.rid)m.rid=row.rid;
  for(const f of fields){
   const now=value(f,remote),pending=m.outbox[f];
   if(pending){
    if(pending.to===now||(f==='name'&&normal(pending.to)===normal(now))){
     delete m.outbox[f]
    }else if(sent&&sent[f]&&now===sent[f].to){
     pending.from=now;pending.seen=row?.stamps?.[f]||''
    }else if(now!==pending.from||((row?.stamps?.[f]||'')!==(pending.seen||''))){
     m.conflicts[f]={local:pending.to,remote:now};
     delete m.outbox[f]
    }
   }
   if(m.conflicts[f]){
    if(m.conflicts[f].local===now)delete m.conflicts[f];
    else m.conflicts[f].remote=now
   }
   if(!m.outbox[f])assign(doc,f,now)
  }
  m.attached=!!row;m.base=remote;m.stamps=row?.stamps||{};
 }
 function rowFor(remote,values,m){
  const votes=ids.map(i=>values['v'+i]).join('');
  const notes=Object.fromEntries(ids.filter(i=>values['t'+i]).map(i=>[i,values['t'+i]]));
  const answers=ids.map((i,n)=>present(notes[i])&&votes[n]!=='X'?'F':votes[n]).join('');
  const stamps={...remote?.stamps};
  for(const [f,x] of Object.entries(m.outbox))stamps[f]=x.id;
  return {...remote,stamps,name:display(values.name),ts:new Date().toISOString(),answers,votes,notes,ids,overall:values.overall,rid:m.rid,rev:fresh()}
 }
 async function sync(){
  const {db,rows}=await readBoard();
  latest();if(invalid)return;
  const m=meta(),row=target(rows,m,pack(doc));
  merge(row);verified=!!row&&!dirty();
  if(row||dirty()||conflict())persist();
  tell('idle');
  if(!dirty())return;
  if(!row&&!nonempty()){
   // A name without a vote or note does not create a phantom submission.
   if(Object.keys(m.outbox).every(f=>f==='name')){
    tell('waiting');return
   }
   throw Error('Verify')
  }
  const values=pack(doc),sent=copy(m.outbox),next=rowFor(row,values,m);
  if(rows.some(x=>x!==row&&normal(x.name)===normal(next.name))){
   m.conflicts.name={local:next.name,remote:row?.name||'Anonymous'};
   delete m.outbox.name;assign(doc,'name',value('name',m.base));persist();tell();schedule();return
  }
  const cipher=local?next:await seal(next),index=rows.indexOf(row);
  const body={...db,submissions:[...db.submissions]};
  if(index>=0){
   body.history=[body.submissions[index],...(db.history||[])];
   body.submissions.splice(index,1)
  }
  body.submissions.unshift(cipher);
  if(!eq(db,(await readBoard()).db))throw Error('Concurrent update');
  latest();
  if(invalid||!eq(sent,meta().outbox)){again=true;return}
  if(local)localStorage.setItem(storage+':submissions',JSON.stringify(body));
  else {
   const payload=JSON.stringify(body);
   const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:payload,signal:AbortSignal.timeout(16000),keepalive:payload.length<58000});
   if(!res.ok)throw Error('Write')
  }
  const ack=await readBoard(),confirmed=ack.rows.find(x=>x.rev===next.rev);
  if(!eq(confirmed,next)||!db.submissions.every((x,i)=>i===index||ack.db.submissions.some(v=>eq(v,x)))||
    !(body.history||[]).every(x=>(ack.db.history||[]).some(y=>eq(x,y))))throw Error('Verification');
  latest();
  if(!invalid){
   merge(confirmed,sent);verified=!dirty();persist();tell('idle');
   if(dirty())again=true
  }
 }
 async function run(){
  if(invalid)return;
  if(running){again=true;return}
  if(!navigator.onLine){tell('Offline');return}
  running=true;again=false;
  try{
   if(navigator.locks)await navigator.locks.request(storageKey+':sync',sync);else await sync();
   backoff=1000
  }catch{
   verified=false;tell(navigator.onLine?'Retrying':'Offline');
   schedule(backoff+Math.round(Math.random()*250));backoff=Math.min(30000,backoff*2)
  }finally{running=false;if(again)schedule(100)}
 }
 function wake(){latest();tell('checking');schedule()}
 addEventListener('storage',e=>{if(e.key===storageKey){latest();tell('checking');schedule(120)}});
 addEventListener('online',wake);
 addEventListener('offline',()=>tell('Offline'));
 addEventListener('pageshow',e=>{if(e.persisted)wake()});
 addEventListener('visibilitychange',()=>{if(document.hidden){if(dirty())run()}else wake()});
 addEventListener('pagehide',()=>{if(dirty())run()});
 return {attach(fn){refresh=fn;tell();schedule()},edit,choose,retry:wake}
}
const readBoard=read;

// Names and comments can themselves contain pasted links. Copy only human-readable review fields.
function plainReview(s){
 let value=String(s??'').replace(/[\u200B-\u200D\uFEFF]/g,'');
 for(const secret of [k,endpoint,QC.key])if(secret)value=value.split(secret).join('[removed]');
 return value.replace(/(?:[a-z][\w+.-]{1,25}:\/\/|(?:applenotes|mailto|data|blob):|www\.|\b(?:[\w-]+\.)+[a-z]{2,}\/)[^\s<>]+/gi,'[link removed]')
 .replace(/(?:#|\?|&)(?:k|key|token|access_token|auth|secret)[^\s]*/gi,'[removed]')
 .replace(/\b(?:bearer\s+|(?:api[ _-]?key|pass(?:word|code)|private[ _-]?key|key|token|secret|auth(?:orization)?|access[ _-]?token)\s*[:=]\s*)[^\s]+/gi,'[removed]')
 .replace(/[a-zA-Z0-9_+\/-]{28,}(?:[.=][a-zA-Z0-9_+\/.-]*)*/g,'[removed]');
}
const copyLabels={K:'Keep',F:'Flag',X:'Kill','-':'Unrated'};
function ballotText(doc,origin){
 const server=typeof doc.answers==='string',arr=doc.ids||ids;
 const totals={K:0,F:0,X:0,'-':0},rows=[],unrated=[];
 for(const id of ids){
  const item=QC.data[id],comment=doc.notes?.[id]||'';
  const raw=(server?(doc.votes||doc.answers)[arr.indexOf(id)]:doc.answers[id])||'-';
  let verdict=server?doc.answers[arr.indexOf(id)]:raw;
  if(comment.trim()&&verdict!=='X')verdict='F';
  totals[verdict]++;
  if(verdict==='-'&&!comment.trim()){unrated.push(id);continue}
  let line=[id+' '+item.label,item.engine,item.pair,copyLabels[verdict]].join(' · ');
  if(raw!==verdict&&raw!=='-')line+=' (vote '+copyLabels[raw]+')';
  if(comment.trim())line+='\n  '+comment.trim().replace(/\n/g,'\n  ');
  rows.push(line)
 }
 const lines=[[origin,doc.name?.trim(),server?new Date(doc.ts).toISOString():null].filter(Boolean).join(' · '),
  (ids.length-unrated.length)+' of '+ids.length+' rated · '+Object.keys(totals).map(v=>totals[v]+' '+copyLabels[v]).join(' · '),...rows];
 if(doc.overall?.trim())lines.push('Overall · '+doc.overall.trim());
 if(unrated.length)lines.push('Unrated · '+unrated.join(', '));
 for(const [f,pair] of Object.entries(doc._sync?.conflicts||{})){
  const field=f==='name'?'Name':f==='overall'?'Overall':f.slice(1)+(f[0]==='v'?' vote':' note');
  const fmt=v=>f[0]==='v'?copyLabels[v]:(v||'(empty)');
  lines.push(field+' · unresolved','  Saved · '+fmt(pair.remote),'  This device · '+fmt(pair.local))
 }
 return lines.join('\n')
}
function pendingDraft(doc){
 return doc&&[doc._sync?.outbox,doc._sync?.conflicts].some(v=>Object.keys(v||{}).length>0)
}
function enableCopy(content){
 const modal=document.querySelector('#copy-sheet'),field=modal.querySelector('textarea'),toast=document.querySelector('#copy-message');
 let timer,focusReturn;
 const choose=()=>{field.focus();field.select();try{field.setSelectionRange(0,field.value.length)}catch{}};
 const announce=msg=>{clearTimeout(timer);toast.textContent=msg;toast.hidden=false;timer=setTimeout(()=>{toast.hidden=true},2800)};
 modal.querySelector('[data-select]').onclick=choose;
 modal.querySelector('[data-close]').onclick=()=>modal.close();
 modal.onclose=()=>{field.value='';focusReturn?.focus({preventScroll:true})};
 for(const button of document.querySelectorAll('[data-copy]'))button.onclick=async()=>{
  const blocks=content();
  if(!blocks.length){announce('No answers available to copy yet.');return}
  const text=plainReview(['Venture · Navy Pinstripe · ⭐[23]','Studio and flat lays · 18 December 2026 · New front flat lays A19–A21',...blocks].join('\n\n'));
  try{await navigator.clipboard.writeText(text);announce('Answers copied.')}
  catch{
   focusReturn=button;toast.hidden=true;field.value=text;
   if(!modal.open)modal.showModal();
   choose()
  }
 }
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
function paint(){io.disconnect();for(let img of document.querySelectorAll('img[data-file]')){if(img.closest('#flats'))place(img,img.dataset.file);else io.observe(img)}}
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
  const [core,round]=await Promise.all([file('index'),file('flats')]);
  QC=JSON.parse(decode(core));
  const flats=JSON.parse(decode(round));
  QC.priorIds=QC.ids;QC.flatIds=flats.ids;ids=QC.ids=[...QC.priorIds,...QC.flatIds];
  if(new Set(ids).size!==ids.length)throw Error('Duplicate shot');
  QC.groups=[...flats.groups,...QC.groups];Object.assign(QC.data,flats.data);Object.assign(QC.assets,flats.assets);
  endpoint=QC.store;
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
const state={answers:{},notes:{},name:'',overall:''};
let mode='pairs',open=new Set(),lastView='',saveLabel='Checking…';
const seed=new URLSearchParams(location.hash.slice(1));
function score(id){let x=state.answers[id]||'-';return (state.notes[id]||'').trim()&&x!=='X'?'F':x}
function encode(){return ids.map(score).join('')}
const sync=studioSync();
function showNotes(){
 const list=ids.filter(id=>state.notes[id]?.trim()),section=$('#shot-notes');
 section.hidden=!list.length;
 section.innerHTML=list.map(id=>'<li><a href="#'+id+'">'+id+' · '+esc(V[id].label)+'</a><span>'+esc(state.notes[id])+'</span></li>').join('')
}
function writeField(field,val){
 $('#copy-message').hidden=true;
 sync.edit(field,val);url()
}
function drawSync({doc,text,help,warning}){
 Object.assign(state,doc);
 for(const id of ids){
  const card=document.getElementById(id);if(!card)continue;
  const val=state.notes[id]||'',t=card.querySelector('textarea');
  if(t.value!==val)t.value=val;
  t.classList.toggle('has-note',!!val.trim());
  for(const b of card.querySelectorAll('[data-verdict]'))b.setAttribute('aria-pressed',String(score(id)===b.dataset.verdict))
 }
 for(const f of ['name','overall'])if($('#'+f).value!==state[f])$('#'+f).value=state[f];
 progress();saveLabel=text;
 $('#progress').textContent=tallyText()+text;
 $('#progress').classList.toggle('unconfirmed',warning);
 $('#draft-status').textContent=help;
 const box=$('#carry');box.hidden=!warning;
 if(warning)box.innerHTML='<span>'+esc(help)+'</span><a href="#feedback">Your notes</a>';
 const conflicts=Object.entries(doc._sync?.conflicts||{}),panel=$('#conflicts');
 panel.hidden=!conflicts.length;
 const label=f=>f==='name'?'Reviewer name':f==='overall'?'Overall notes':f.slice(1)+(f[0]==='t'?' note':' vote');
 const fmt=(f,v)=>f[0]==='v'?words[v]:v||'(empty)';
 panel.innerHTML=conflicts.map(([f,x])=>'<fieldset><legend>'+esc(label(f))+'</legend><p>Saved · '+esc(fmt(f,x.remote))+'</p><p>This device · '+esc(fmt(f,x.local))+'</p><button data-pick="'+esc(f)+'">Keep saved</button> <button data-pick="'+esc(f)+'" data-local="yes">Use this device</button></fieldset>').join('');
}
function tallyText(){const scope=mode==='flats'?QC.flatIds:ids;return scope.filter(id=>score(id)!=='-').length+' / '+scope.length+' · '}
function progress(){
 const code=encode(),n=s=>code.split(s).length-1,left=n('-');
 $('#progress').textContent=tallyText()+saveLabel;
 $('#summary').innerHTML='<p class=muted>All 34 shots</p><div class="tally">'+Object.keys(words).map(k=>'<span><b>'+n(k)+'</b> '+words[k]+'</span>').join('')+'</div>';
 showNotes();
 $('#next').textContent=(mode==='flats'?QC.flatIds.some(id=>score(id)==='-'):left)?'Next unrated':'Review answers';
 for(let d of all('.more')){let pending=[...d.querySelectorAll('article')].filter(x=>score(x.id)==='-').length;d.querySelector('summary span').textContent=pending?' · '+pending+' unrated':' · Reviewed'}
}
function url(){try{history.replaceState(null,'',hash+(mode==='pairs'?'':'&view='+mode)+(lastView?'&at='+lastView:''))}catch{}}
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
 let content='<article class="variant" id="'+id+'">'+(mode==='pairs'||mode==='set'||mode==='flats'?'':'<h3>'+short[id]+'</h3>')+'<figure style="--ratio:'+v.w+' / '+v.h+'"><a class="photo" href="'+viewFile(v.image)+'" target="_blank" rel="noopener"><img data-file="'+v.image+'" width="'+v.w+'" height="'+v.h+'" loading="'+(mode!=='pairs'||id==='A09'||id==='A10'||id==='A17'||id==='A18'?'eager':'lazy')+'" decoding="async" alt="'+esc(title)+'"></a></figure>';
 content+='<div class="label"><strong>'+id+' · '+v.label+'</strong><span>'+v.w+' × '+v.h+'</span><button class="during" data-before="'+id+'" aria-pressed="false">'+(v.before?'Show '+v.before:'Show source')+'</button></div>';
 if(v.description)content+='<p class="arrange">'+esc(v.description)+'</p>';
 content+='<div class="controls" role="group" aria-label="'+id+' verdict">'+['K','F','X'].map(value=>'<button data-verdict="'+value+'" aria-pressed="'+(s===value)+'">'+words[value]+'</button>').join('')+'</div><textarea rows="1" data-note="'+id+'" class="'+(state.notes[id]?.trim()?'has-note':'')+'" placeholder="Notes" aria-label="Notes for '+id+'">'+esc(state.notes[id])+'</textarea><div class="source">'+links+'</div></article>';
 return content
}
const row=([name,seq],i)=>'<div class="pair"'+(seq==='A17 A18'?' id="baggy"':'')+'>'+(i===0?'':'<h3>'+esc(name)+'</h3>')+'<div class="views">'+seq.split(' ').map(tile).join('')+'</div></div>';
function section([slug,title,subtitle,main,extra]){
 if(slug==='flats')return '<section class="batch" id="flats"><div class="sectionHead"><h2>Front flat lays</h2><p>ImageGen · Sample label</p><div class="flat-jumps">'+QC.flatIds.map(id=>anchor('#'+id,id)).join('')+'</div></div><div class="views">'+QC.flatIds.map(tile).join('')+'</div></section>';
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
 $('#gallery').innerHTML=mode==='flats'?section(groups[0]):mode==='set'?'<section id="set" class="batch set-view"><div class="sectionHead"><h2>Studio and flat lays</h2></div>'+row(['Black sunglasses · baggy jeans','A17 A18'],1)+row(['Flat lays · sample label','A03 A04'],2)+'</section>':mode==='pairs'?groups.map(section).join(''):'<section class="only"><div class="subhead"><h2>'+(front?'Fronts':'Backs')+'</h2>'+anchor(front?'#backs':'#fronts',front?'Compare backs':'Compare fronts')+'</div><div class="views">'+picks.map(tile).join('')+'</div></section>';
 all('.more').forEach(d=>d.ontoggle=()=>{if(d.isConnected){if(d.open)open.add(d.id);else open.delete(d.id)}});
 progress();paint()
}
function go(dest){
 $('.files').open=false;
 let targetMode=['fronts','backs','pairs','set','flats'].includes(dest)?dest:dest==='feedback'?mode:'pairs';
 if(mode==='set'&&['A17','A18','A03','A04','baggy'].includes(dest))targetMode='set';
 if(mode==='flats'&&QC.flatIds.includes(dest))targetMode='flats';
 if(targetMode!==mode){mode=targetMode;render()}
 if(['fronts','backs','pairs','set','flats'].includes(dest)){lastView='';scrollTo(0,0)}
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
 if(b.dataset.pick){sync.choose(b.dataset.pick,b.dataset.local==='yes');return}
 if(b.id==='next'){go((mode==='flats'?QC.flatIds:ids).find(id=>score(id)==='-')||'feedback');return}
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
 if(b.dataset.verdict){const k=b.dataset.verdict;lastView=mode==='pairs'||mode==='set'||mode==='flats'?id:'';writeField('v'+id,state.answers[id]===k?'-':k)}
});
document.addEventListener('input',e=>{
 const id=e.target.dataset.note;
 if(id){lastView=mode==='pairs'||mode==='set'||mode==='flats'?id:'';writeField('t'+id,e.target.value)}
 else if(['name','overall'].includes(e.target.id)){lastView='feedback';writeField(e.target.id,e.target.value)}
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('.files').open){$('.files').open=false;$('.files summary').focus()}});
enableCopy(()=>[ballotText(state,pendingDraft(state)?'This device · unsynced changes':'Your review')]);
$('#overall').value=state.overall;$('#name').value=state.name;
if(['fronts','backs','set','flats'].includes(seed.get('view')))mode=seed.get('view');
render();
const at=seed.get('at')||'';
if(at)go(at);
sync.attach(drawSync);
if(seed.has('r'))url();
window.addEventListener('hashchange',()=>location.reload());
}
function results(){
'use strict';
const {ids,data,key}=QC;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const label={K:'Keep',F:'Flag',X:'Kill','-':'—'};
const item=id=>'<a href="'+jumpTo(id)+'">'+id+'</a><small>'+esc(data[id].engine)+' · '+esc(data[id].label)+'</small>';
document.querySelector('#links').innerHTML=ids.map(id=>'<div><span>'+id+'</span><a href="'+viewFile(data[id].image)+'" target="_blank">'+esc(data[id].engine)+' · '+esc(data[id].label)+'</a></div>').join('');
// Derive groups from the encrypted catalogue and the displayed saved votes only.
function keptShots(row){
 const chosen=new Set(ids.filter(id=>row.answers[row.ids.indexOf(id)]==='K'&&!row.notes[id]?.trim()));
 if(!chosen.size)return '';
 const pairs=QC.groups.flatMap(g=>[...g[3],...g[4]]).map(p=>p[1].split(' ')).filter(p=>p.length===2&&p.every(i=>chosen.has(i)));
 const display=[...pairs.flat(),...[...chosen].filter(i=>!pairs.some(p=>p.includes(i)))];
 const tile=id=>{
  const x=data[id],file=x.image,txt=id+' · '+x.label;
  return '<div class="kept-file"><a class="kept-img" href="'+viewFile(file)+'" target="_blank" rel="noopener"><img data-kept="'+file+'" alt="'+esc(txt)+'"></a><h3>'+esc(txt)+'</h3><p>'+esc(x.pair)+'</p><div><a href="'+viewFile(file)+'" target="_blank" rel="noopener">Full size</a>'+(x.master?'<a href="'+viewFile(x.master)+'" target="_blank" rel="noopener">Master</a>':'')+'</div></div>'
 };
 return '<section class="kept"><h3>Kept shots</h3><div class="kept-grid">'+display.map(tile).join('')+'</div></section>'
}
function previewKept(){
 for(const image of document.querySelectorAll('[data-kept]'))blob(image.dataset.kept).then(src=>{if(image.isConnected)image.src=src}).catch(()=>{image.alt+=' · Tap for full size'})
}
let displayed=[],currentDraft=null,loadSeq=0;
enableCopy(()=>[
 ...displayed.map(row=>ballotText(row,'Saved review')),
 ...(pendingDraft(currentDraft)?[ballotText(currentDraft,'This device · unsynced changes')]:[])
]);

async function load(){
 const seq=++loadSeq;
 const out=document.querySelector('#out');
 try{
 const subs=(await read()).rows.sort((a,b)=>new Date(b.ts)-new Date(a.ts));

 if(seq!==loadSeq)return;displayed=subs;
 if(!subs.length){out.innerHTML='<p>No shared answers yet. <a href="'+jumpTo('feedback')+'">Review photos</a></p>';return}
 let counts=Object.fromEntries(ids.map(id=>[id,{K:0,F:0,X:0}]));
 let people=subs.map(m=>{
 let totals={K:0,F:0,X:0};
 const rows=[...QC.flatIds,...QC.priorIds].map(id=>{
 let index=m.ids.indexOf(id),v=index>=0?m.answers[index]:'-',note=m.notes?.[id]||'';
 if(note.trim()&&v!=='X')v='F';
 if(v==='K'||v==='F'||v==='X'){totals[v]++;counts[id][v]++}
 return '<tr><td>'+item(id)+'</td><td>'+esc(label[v]||'—')+'</td><td class="result-note">'+esc(note)+'</td></tr>'
 }).join('');
 return '<section class="person"><h2>'+esc(m.name)+'</h2><p class="muted">'+esc(new Date(m.ts).toLocaleString('en-GB'))+'</p><div class="tally"><span>'+totals.K+' Keep</span><span>'+totals.F+' Flag</span><span>'+totals.X+' Kill</span></div>'+keptShots(m)+(m.overall?'<p class="result-note">'+esc(m.overall)+'</p>':'')+'<table><thead><tr><th>Shot</th><th>Verdict</th><th>Notes</th></tr></thead><tbody>'+rows+'</tbody></table></section>'
 }).join('');
 out.innerHTML='<p class="muted">Submitted reviews</p>'+people+(subs.length>1?'<h2>Totals</h2><table><thead><tr><th>Shot</th><th>Keep</th><th>Flag</th><th>Kill</th></tr></thead><tbody>'+ids.map(id=>'<tr><td>'+item(id)+'</td><td>'+counts[id].K+'</td><td>'+counts[id].F+'</td><td>'+counts[id].X+'</td></tr>').join('')+'</tbody></table>':'')
 previewKept();
 }catch{if(seq!==loadSeq)return;displayed=[];out.textContent='Could not load answers. Tap Refresh to retry.'}
}
document.querySelector('#refresh').onclick=load;
const sync=studioSync();
sync.attach(({doc,text,help,warning,phase})=>{
 currentDraft=doc;
 const panel=document.querySelector('#device');
 panel.hidden=!warning&&text!=='Saving…';
 if(!panel.hidden)panel.innerHTML=esc(help)+' <a href="'+jumpTo('feedback')+'">Your notes</a>';
 if(phase==='idle'&&text==='Saved')load()
});
load();

}
run();
