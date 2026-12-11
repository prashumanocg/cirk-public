// Account synchronization. Every request names the account this page was rendered for;
// the server refuses any other account (403) and the page locks instead of merging.
// A 409 means another device saved first: fetch its copy and merge three ways.

/*MERGE-BEGIN*/
// Three-way merge of two progress states against the last state both sides agreed on.
// base is null when unknown (an old recovery copy): then nothing counts as deleted.
// Learning progress only moves forward: numbers take the larger value, flags and index
// sets are unioned, except first-attempt flags, which keep the stricter value. Code,
// notes and lab files never merge line by line: the local text stays and the other
// text goes into ui.conflicts so the student can swap or download it.
const mergePlain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function mergeEqual(a,b){if(a===b)return true;if(Array.isArray(a))return Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>mergeEqual(x,b[i]));if(mergePlain(a)&&mergePlain(b)){const k=Object.keys(a);return k.length===Object.keys(b).length&&k.every(x=>Object.hasOwn(b,x)&&mergeEqual(a[x],b[x]));}return false;}
function mergeValue(b,l,r,p,ctx){
 if(mergeEqual(l,r))return l;
 if(b!==undefined&&mergeEqual(b,l))return r;
 if(b!==undefined&&mergeEqual(b,r))return l;
 if(p.length===2&&p[0]==='ui'&&p[1]==='conflicts'&&Array.isArray(l)&&Array.isArray(r)){const out=[...l];for(const c of r)if(!out.some(x=>mergeEqual(x,c)))out.push(c);return out;}
 if(mergePlain(l)&&mergePlain(r)){const o={},bb=mergePlain(b)?b:undefined;
  for(const k of new Set([...Object.keys(l),...Object.keys(r)])){if(k==='__proto__')continue;const inL=Object.hasOwn(l,k),inR=Object.hasOwn(r,k),inB=bb!==undefined&&Object.hasOwn(bb,k);
   if(inL&&inR){o[k]=mergeValue(inB?bb[k]:undefined,l[k],r[k],[...p,k],ctx);continue;}
   const only=inL?l[k]:r[k];
   if(inB&&mergeEqual(bb[k],only))continue; // deleted on one side, untouched on the other
   o[k]=only;}
  // A draft's verification fields describe one particular code text. When the two sides hold
  // different code, keep the fields of the side whose code survived; only run counters merge.
  // The reference-solution flag belongs to the activity, not to one code text: either side keeps it.
  if(p.length===2&&p[0]==='drafts'&&typeof l.code==='string'&&typeof r.code==='string'&&l.code!==r.code){const side=o.code===r.code&&o.code!==l.code?r:l,out=o.runs===undefined?{...side}:{...side,runs:o.runs},seen=[l.assisted,r.assisted].filter(x=>typeof x==='string').sort()[0];if(seen)out.assisted=seen;return out;}
  return o;}
 if(Array.isArray(l)&&Array.isArray(r)&&[...l,...r].every(x=>x===null||typeof x!=='object')){const B=new Set(Array.isArray(b)?b:[]);return [...new Set([...l,...r])].filter(x=>!(B.has(x)&&(!l.includes(x)||!r.includes(x))));}
 if(typeof l==='number'&&typeof r==='number')return Math.max(l,r);
 if(typeof l==='boolean'&&typeof r==='boolean')return p.at(-2)==='first'?l&&r:l||r;
 if(typeof l==='string'&&typeof r==='string'){
  if(p.length===3&&p[0]==='done'&&p[2]==='date')return l<r?l:r;
  if(p.length===3&&p[0]==='done'&&p[2]==='mode')return !l.startsWith('browser-verified')&&r.startsWith('browser-verified')?r:l;
  const text=p.length===3&&((p[0]==='drafts'&&p[2]==='code')||(p[0]==='ui'&&(p[1]==='notes'||p[1]==='lab')));
  if(text&&r.trim())ctx.found.push({key:p[0]==='drafts'?p[1]:p[1]==='lab'?'lab:'+p[2]:p[2],kind:p[1]==='notes'?'note':'draft',value:r,at:ctx.at,source:ctx.source});
 }
 return l;
}
function mergeStates(base,local,remote,{source='another device',at=new Date().toISOString()}={}){
 const ctx={found:[],source,at},state=mergeValue(base??undefined,local,remote,[],ctx);let added=0;
 if(ctx.found.length){state.ui={...state.ui};const list=[...(Array.isArray(state.ui.conflicts)?state.ui.conflicts:[])];for(const c of ctx.found)if(!list.some(x=>x.key===c.key&&x.kind===c.kind&&x.value===c.value)){list.push(c);added++;}state.ui.conflicts=list;}
 return {state,added};
}
/*MERGE-END*/

const HOST_DEBOUNCE=2000,HOST_MAXWAIT=10000;
let hostTimer=null,hostBusy=false,hostBlocked=false,hostClosed=false,hostRevision=HOST?.revision||0,hostEpoch=HOST?.epoch||0,hostLast='',hostPendingConflict=null,hostFailures=0,hostGeneration=0,hostMerges=0,hostDirtySince=0,hostAbsorbed=[];
const journalPrefix=`cstudio.account.${HOST.id}.pending`,journalKey=journalPrefix+'.'+crypto.randomUUID();
let hostRequest=null;
function journals(){const out=[];try{for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key!==journalPrefix&&!key.startsWith(journalPrefix+'.'))continue;try{const x=JSON.parse(localStorage.getItem(key));if(x?.owner===HOST.id&&x.state)out.push({key,...x});}catch{}}}catch{}return out;}
// Unsynced copies from earlier sessions at the same reset epoch merge in automatically.
// Copies from before a reset, or from V6.4 (no epoch), stay for the student to review.
function hostInitial(){const server=HOST.state?cleanState(HOST.state):defaultState();hostLast=JSON.stringify(server);let current=server;
 for(const j of journals()){if(j.reason||j.epoch!==hostEpoch){hostPendingConflict=true;continue;}
  try{current=cleanState(mergeStates(j.revision===hostRevision?JSON.parse(hostLast):null,cleanState(j.state),current,{source:'saved account copy'}).state);hostAbsorbed.push(j.key);}catch{hostPendingConflict=true;}}
 return current;}
function hostStatus(text){for(const el of document.querySelectorAll('[data-sync-status],#host-sync-status'))el.textContent=text;}
function journal(snapshot=state){try{localStorage.setItem(journalKey,JSON.stringify({owner:HOST.id,revision:hostRevision,epoch:hostEpoch,state:snapshot,at:new Date().toISOString()}));return true;}catch{hostStatus('Recovery storage full — export a backup.');return false;}}
// A separate copy that later saves never overwrite (used when another device reset study data).
function keepRecovery(snapshot,reason){try{localStorage.setItem(journalPrefix+'.'+crypto.randomUUID(),JSON.stringify({owner:HOST.id,revision:hostRevision,epoch:hostEpoch,reason,state:snapshot,at:new Date().toISOString()}));return true;}catch{return false;}}
function unsynced(){return hostBusy||hostBlocked||JSON.stringify(state)!==hostLast;}
function hostPersist(){if(hostClosed)return;if(JSON.stringify(state)===hostLast)return;journal();if(hostBlocked){hostStatus('Not synced — recovery copy available');return;}if(hostBusy)return;const now=Date.now();hostDirtySince||=now;clearTimeout(hostTimer);hostTimer=setTimeout(hostFlush,now-hostDirtySince>=HOST_MAXWAIT?0:HOST_DEBOUNCE);}
async function hostFetch(path,data,signal){const r=await fetch('/api/student/'+path,{method:data===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-CStudio-Owner':HOST.id},...(data===undefined?{}:{body:JSON.stringify(data)}),signal,cache:'no-store'});const j=await r.json().catch(()=>({}));if(!r.ok){const e=Error(j.error||'Request failed');e.status=r.status;e.reason=j.reason;throw e;}return j;}
function adoptState(next,remote,last){state=next;hostRevision=remote.revision;hostEpoch=remote.epoch||0;hostLast=last;recheckPartialEvidence();render();}
// Returns after state has been replaced by the merge (or by the reset copy from the server).
async function hostReconcile(signal){
 const remote=await hostFetch('progress',undefined,signal);
 if(remote.owner!==HOST.id){const e=Error('Account changed');e.status=403;throw e;}
 let theirs;try{theirs=remote.state?cleanState(remote.state):defaultState();}catch(x){x.manual=true;throw x;}const theirsRaw=JSON.stringify(theirs);
 if((remote.epoch||0)!==hostEpoch){
  // Study data was reset on another device. Merging would bring the deleted progress back.
  const kept=keepRecovery(JSON.parse(JSON.stringify(state)),'reset');adoptState(theirs,remote,theirsRaw);try{localStorage.removeItem(journalKey)}catch{}
  notify(kept?'Study data was reset on another device. This device\'s earlier progress is kept as a recovery copy in Settings.':'Study data was reset on another device. Recovery storage is full, so the earlier progress on this device could not be kept.');return;}
 let next,added;try{const m=mergeStates(JSON.parse(hostLast||'null'),state,theirs);next=cleanState(m.state);added=m.added;}catch(x){x.manual=true;throw x;}
 adoptState(next,remote,theirsRaw);
 if(added)notify('Code or notes were changed on two devices. This device\'s version is kept; the other is in Settings → Recovery copies.');
}
async function hostFlush(){if(hostClosed||hostBusy||hostBlocked)return;clearTimeout(hostTimer);hostDirtySince=0;const snapshot=JSON.stringify(state);if(snapshot===hostLast)return;hostBusy=true;const gen=hostGeneration;hostRequest=new AbortController();hostStatus('Saving…');let next=0;
 try{const reply=await hostFetch('progress',{revision:hostRevision,state:JSON.parse(snapshot)},hostRequest.signal);if(hostClosed||gen!==hostGeneration)return;hostRevision=reply.revision;if(Number.isInteger(reply.epoch))hostEpoch=reply.epoch;hostLast=snapshot;hostFailures=0;hostMerges=0;
  for(const k of hostAbsorbed.splice(0))try{localStorage.removeItem(k)}catch{}
  const latest=JSON.stringify(state);try{if(latest===snapshot)localStorage.removeItem(journalKey);else journal();}catch{}
  hostStatus(latest===snapshot?'Saved':'Saving…');if(latest!==snapshot)next=HOST_DEBOUNCE;}
 catch(e){if(hostClosed||gen!==hostGeneration)return;
  if(e.status===409&&++hostMerges<=3){journal();try{await hostReconcile(hostRequest.signal);if(hostClosed||gen!==hostGeneration)return;hostStatus('Merged changes from another device');next=50;}catch(m){e=m;}}
  if(hostClosed||gen!==hostGeneration||next)return;
  if([401,403].includes(e.status)){if(JSON.stringify(state)!==hostLast)journal();lockHost(e.reason);}
  else if(e.status===409||e.manual){hostBlocked=true;journal();hostStatus('Not synced — review recovery copies');notify('Progress could not be merged automatically. Your edits are kept; open Settings → Recovery copies.');}
  else if(e.status===429){hostStatus('Saving paused for a minute — too many saves');next=60000;}
  else{hostStatus('Not synced — recovery copy retained');if(++hostFailures<=6)next=Math.min(60000,1000*2**hostFailures);}}
 finally{hostBusy=false;hostRequest=null;if(next&&!hostClosed&&!hostBlocked)hostTimer=setTimeout(hostFlush,next);}}
function lockHost(reason){if(hostClosed)return;hostClosed=true;hostGeneration++;clearTimeout(hostTimer);hostRequest?.abort();stopCompiler(true);discardWorker();document.body.replaceChildren();const a=document.createElement('a');a.href='/';a.textContent='Session ended. Sign in again.';document.body.append(a);location.replace(/^[a-z]{1,20}$/.test(reason||'')?'/?error='+reason:'/');}
async function checkHost(){if(hostClosed)return;try{const j=await hostFetch('session');if(j.id!==HOST.id){if(JSON.stringify(state)!==hostLast)journal();lockHost();return;}if(!hostBlocked){hostFailures=0;hostFlush();}}catch(e){if([401,403].includes(e.status)){if(JSON.stringify(state)!==hostLast)journal();lockHost(e.reason);}else hostStatus('Not synced — offline');}}
window.addEventListener('focus',checkHost);window.addEventListener('pagehide',()=>{if(!hostClosed&&JSON.stringify(state)!==hostLast)journal();document.documentElement.classList.add('host-suspended');});window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();else document.documentElement.classList.remove('host-suspended');});window.addEventListener('online',()=>{hostFailures=0;checkHost();});
// Another tab signed out. If that tab removed this account's copies, do not write a new one.
window.addEventListener('storage',e=>{if(e.key!=='cstudio.account-change'||e.newValue===null)return;let m={};try{m=JSON.parse(e.newValue)||{}}catch{}if(!(m.remove&&m.id===HOST.id)&&JSON.stringify(state)!==hostLast)journal();lockHost();});document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkHost();});
function hostAccount(){return `<div class="host-account"><details><summary>${esc(HOST.email)}</summary><div class="account-menu"><p id="host-sync-status" role="status">${hostBlocked?'Not synced · recovery available':'Account progress'}</p>${HOST.admin?'<a href="/admin">Admin Dashboard</a>':''}<a href="/privacy">Privacy and data</a><a href="/terms">Terms</a>${button('Help & ideas','host-help','','small')}${button('Account settings','nav','data-id="settings"','small')}${button('Sign out','host-signout','','small')}</div></details></div>`;}
function hostSettings(){const n=ui().conflicts?.length||0;return `<section class="card"><div class="eyebrow">Account</div><h2>${esc(HOST.email)}</h2><p data-sync-status role="status">${hostBlocked?'Not synced — recovery available':'Private account progress'}</p><p>Progress, drafts, notes and bookmarks sync to this account. Compilation is local. When the same code or note changes on two devices, both versions are kept.</p>${n?`<p class="notice">${n} alternative version${n>1?'s':''} from another device ${n>1?'are':'is'} waiting in Recovery copies.</p>`:''}<div class="row">${button('Sessions','host-sessions','','small')}${button('Help & ideas','host-help','','small')}${button('Retry synchronization','host-retry','','small')}${button('Recovery copies','host-conflict','','small')}</div><div class="row">${button('Sign out','host-signout','','small')}${button('Delete study data','host-clear','','danger small')}${button('Delete account','host-delete','','danger small')}</div><p><a href="/privacy">Privacy notice</a> · <a href="/terms">Terms</a></p></section>`;}
const hostRenderTop=renderTop;renderTop=function(){hostRenderTop();$('topbar').insertAdjacentHTML('beforeend',hostAccount());};
const hostSettingsBase=settingsView;settingsView=function(){return hostSettingsBase().replace('Local application','Account & preferences').replace('Your data stays in your browser. No accounts or tracking.','Manage your account, preferences and progress.').replace('<div class="settings-grid">','<div class="settings-grid">'+hostSettings());};
const hostLessonView=lessonViewV6;lessonViewV6=function(){return hostLessonView().replace('<span class="spacer"></span>','<span class="spacer"></span>'+button('Report an issue','host-help','','small ghost'));};
const hostLearnView=learnViewV6;learnViewV6=function(){return HOST.announcements.map(a=>`<div class="notice">${esc(a)}</div>`).join('')+hostLearnView();};
const hostOriginalSave=save;save=function(){hostPersist()};
// Same accessibility pattern as studyDialog: named by its heading, focus returns to the opener on close.
function accountDialog(title){document.querySelector('#account-dialog')?.remove();const opener=document.activeElement;const d=document.createElement('dialog');d.id='account-dialog';d.className='utility-dialog';d.setAttribute('aria-labelledby','account-dialog-title');const h=document.createElement('h2');h.id='account-dialog-title';h.textContent=title;const close=document.createElement('button');close.textContent='Close';close.onclick=()=>d.close();const content=document.createElement('div');d.append(h,content,close);d.addEventListener('close',()=>{d.remove();if(opener?.isConnected)opener.focus();});document.body.append(d);d.showModal();return {d,content};}
function plain(tag,text){const el=document.createElement(tag);el.textContent=text;return el;}
function cmd(text,fn){const b=plain('button',text);b.onclick=async()=>{try{await fn()}catch(e){notify(e.message)}};return b;}
function conflictTarget(c){if(!CONFLICT_KEY.test(c.key))return null;if(c.kind==='note')return {get:()=>ui().notes[c.key]??'',set:v=>{ui().notes[c.key]=v}};if(c.key.startsWith('lab:')){const k=c.key.slice(4);return {get:()=>ui().lab[k]??'',set:v=>{ui().lab[k]=v}};}const d=Object.hasOwn(state.drafts,c.key)?state.drafts[c.key]:null;return d?{get:()=>d.code,set:v=>{d.code=v}}:null;}
function recoveryDialog(){const {content,d}=accountDialog('Recovery copies');
 const conflicts=ui().conflicts||[];content.append(plain('h3','Versions from another device'));
 if(!conflicts.length)content.append(plain('p','None. When code or a note changes on two devices, the other version appears here.'));
 for(const c of [...conflicts]){const target=conflictTarget(c);const row=plain('div',`${c.kind==='note'?'Note':'Code'} · ${c.key} · from ${c.source||'another device'} · ${c.at||''}`);
  row.append(cmd('Download',()=>download(`Cirk-${c.key.replace(/[^\w.-]+/g,'-')}.txt`,c.value)));
  if(target)row.append(cmd('Use this version',()=>{const cur=target.get();target.set(c.value);c.value=cur;c.source='replaced version';c.at=new Date().toISOString();save();render();d.close();notify('Swapped. The version you replaced is kept in Recovery copies.');}));
  row.append(cmd('Discard',()=>{if(!confirm('Discard this alternative version? It cannot be recovered.'))return;const list=ui().conflicts;list.splice(list.indexOf(c),1);save();row.remove();}));content.append(row);}
 content.append(plain('h3','Unsynced copies stored in this browser'));
 const records=journals().filter(x=>x.key!==journalKey);
 if(!records.length)content.append(plain('p','None.'));
 for(const x of records){const row=plain('div',`${x.reason==='reset'?'Progress from before a reset':'Unsynced progress'} · revision ${x.revision} · ${x.at||'previous session'}`);
  row.append(cmd('Export',()=>download('Cirk-recovery-'+today()+'.json',JSON.stringify(x.state,null,2),'application/json')),
   cmd('Merge into my progress',()=>{if(!confirm('Merge this copy into your current progress? Conflicting code and notes keep your current version; the copy\'s text is kept as an alternative.'))return;state=cleanState(mergeStates(null,state,cleanState(x.state),{source:'recovery copy'}).state);recheckPartialEvidence();localStorage.removeItem(x.key);hostBlocked=false;save();render();d.close();}),
   cmd('Discard this copy',()=>{if(confirm('Discard this recovery copy? It cannot be recovered.')){localStorage.removeItem(x.key);row.remove();}}));content.append(row);}
 if(records.length)content.append(cmd('Remove all copies from this browser',()=>{if(!confirm('Remove every recovery copy for this account from this browser? Export anything you need first.'))return;for(const x of journals())if(x.key!==journalKey)localStorage.removeItem(x.key);d.close();}));
 if(hostBlocked)content.append(cmd('Resume synchronization with this version',()=>{if(confirm('Resume synchronization with the version on screen? Recovery copies stay available.')){hostBlocked=false;hostPendingConflict=null;hostFailures=0;hostMerges=0;d.close();hostPersist();}}));}
async function sessionsDialog(){const {content}=accountDialog('Application sessions');const j=await hostFetch('sessions');for(const s of j.sessions){const row=plain('p',`${s.id===j.current?'Current session':'Other session'} · ${s.created||'unknown date'} · ${s.revoked?'Revoked':'Available'}`);if(!s.revoked&&s.id!==j.current)row.append(cmd('Revoke',async()=>{if(confirm('Revoke this application session?')){await hostFetch('revoke',{session:s.id});row.textContent='Revoked';}}));content.append(row);}content.append(cmd('Revoke all other sessions',async()=>{if(confirm('Revoke every other application session?')){await hostFetch('revoke-others',{});notify('Other application sessions revoked.');content.closest('dialog').close();}}));}
// Coarse technical context, shown to the student before sending. No code, notes or full user agent.
function reportContext(){const brand=navigator.userAgentData?.brands?.find(b=>!/not.?a.?brand|chromium/i.test(b.brand))||navigator.userAgentData?.brands?.[0];const ua=navigator.userAgent;const m=/(Firefox|Edg|Chrome|Version)\/(\d+)/.exec(ua);const browser=brand?`${brand.brand} ${brand.version}`:m?`${m[1]==='Version'?'Safari':m[1]==='Edg'?'Edge':m[1]} ${m[2]}`:'unknown';const clean=v=>String(v).replace(/[^\w .,:;\/()+-]/g,'').slice(0,80);return {app:clean(document.querySelector('.versionmark')?.textContent||document.title),browser:clean(browser),viewport:`${innerWidth}x${innerHeight}`,sync:hostBlocked?'blocked':unsynced()?'pending':'saved',compiler:COMPILER_READY?'ready':'unavailable'};}
function helpDialog(){const {content}=accountDialog('Help & ideas');const part=x=>String(x).split(':')[0].replace(/[^a-zA-Z0-9-]/g,'-').slice(0,60);const context=view.kind==='lesson'?`${view.id}:${part(currentSection(byId[view.id],currentProgress()).id)}`:view.kind==='activity'?`${view.id}:${part(view.cat)}`:'general';const label=plain('label','Category ');const select=document.createElement('select');for(const category of ['Something is not working','Incorrect question or answer','Incorrect explanation','Programming exercise problem','Compiler problem','Account or synchronization problem','Feature suggestion','General feedback']){const opt=plain('option',category);opt.value=category;select.append(opt);}label.append(select);const area=document.createElement('textarea');area.maxLength=1300;area.setAttribute('aria-label','Feedback message');area.placeholder='Describe the issue or idea. Do not include private code, credentials or notes.';const tech=reportContext();const send=document.createElement('input');send.type='checkbox';send.checked=true;const techLabel=plain('label',' Include technical details: '+Object.entries(tech).map(([k,v])=>k+'='+v).join('; '));techLabel.prepend(send);content.append(label,plain('p','About: '+context),area,techLabel);const status=plain('p','');status.setAttribute('role','status');content.append(cmd('Send feedback',async()=>{if(!area.value.trim())throw Error('Enter a message.');await hostFetch('report',{category:select.value,content:context,details:area.value.trim(),...(send.checked?{context:tech}:{})});status.textContent='Report sent. Responses appear under My reports.';area.value='';}),status,cmd('My reports',async()=>{const reports=await hostFetch('reports');const box=document.createElement('div');if(!reports.length)box.append(plain('p','No reports yet.'));for(const r of reports){box.append(plain('p',`${r.status} · ${r.category||'General feedback'} · ${r.content} · ${r.description}`));if(r.response)box.append(plain('p','Response: '+r.response));}content.append(box);}));}
// Sign-out on a shared computer: never leave study data behind without an explicit choice.
async function signOut(){await hostFlush().catch(()=>{});const copies=journals().filter(x=>x.key!==journalKey);if(!unsynced()&&!copies.length)return finishSignOut('remove');
 const {content,d}=accountDialog('Before you sign out');
 content.append(plain('p',(unsynced()?'Some changes on this device have not reached your account yet. ':'')+(copies.length?`${copies.length} recovery cop${copies.length>1?'ies are':'y is'} stored in this browser. `:'')+'Anyone who uses this browser profile can read data left here.'));
 if(unsynced())content.append(cmd('Try to sync now',async()=>{hostBlocked=false;hostFailures=0;await hostFlush();d.close();await signOut();}));
 content.append(cmd('Download a copy, remove it here and sign out',async()=>{const all=copies.reduce((s,x)=>{try{return cleanState(mergeStates(null,s,cleanState(x.state),{source:'recovery copy'}).state)}catch{return s}},state);download('Cirk-progress-'+today()+'.json',JSON.stringify(all,null,2),'application/json');await finishSignOut('remove');}));
 content.append(cmd('Remove from this browser and sign out',async()=>{if(confirm('Unsynced changes and recovery copies will be deleted from this browser and cannot be recovered. Continue?'))await finishSignOut('remove');}));
 content.append(cmd('Keep on this browser (my own device) and sign out',()=>finishSignOut('keep')));}
async function finishSignOut(mode){const keep=mode==='keep'&&unsynced();if(keep&&!journal())throw Error('Recovery storage is full. Download a copy instead.');hostGeneration++;hostRequest?.abort();clearTimeout(hostTimer);const r=await fetch('/auth/signout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw Error('Sign-out could not be confirmed. Try again.');hostClosed=true;try{if(mode==='remove'){for(const x of journals())localStorage.removeItem(x.key);}else if(!keep)localStorage.removeItem(journalKey);localStorage.setItem('cstudio.account-change',JSON.stringify({at:Date.now(),id:HOST.id,remove:mode==='remove'}));if(mode==='remove')localStorage.removeItem('cstudio.account-change');}catch{}document.body.replaceChildren();location.replace('/');}
document.addEventListener('click',async e=>{const b=e.target.closest('[data-action^="host-"]');if(!b||hostClosed)return;try{switch(b.dataset.action){case'host-conflict':recoveryDialog();break;case'host-help':helpDialog();break;case'host-sessions':await sessionsDialog();break;case'host-retry':if(hostBlocked)recoveryDialog();else{hostFailures=0;hostMerges=0;await hostFlush();}break;case'host-signout':await signOut();break;case'host-clear':{if(prompt('Export a backup first. Type DELETE STUDY DATA to reset synchronized learning records.')!=='DELETE STUDY DATA')return;await hostFetch('clear-progress',{confirmation:'DELETE STUDY DATA',revision:hostRevision});for(const x of journals())localStorage.removeItem(x.key);hostClosed=true;hostRequest?.abort();location.reload();break;}case'host-delete':{if(prompt('Export a backup first. Type DELETE to remove your account and synchronized progress.')!=='DELETE')return;await hostFetch('delete',{confirmation:'DELETE'});hostClosed=true;hostRequest?.abort();for(const x of journals())localStorage.removeItem(x.key);localStorage.setItem('cstudio.account-change',JSON.stringify({at:Date.now(),id:HOST.id,remove:true}));document.body.replaceChildren();location.replace('/');break;}}}catch(err){notify(err.message);}});
if('serviceWorker'in navigator&&location.protocol==='https:')navigator.serviceWorker.register('/sw.js').catch(()=>{});

window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();const b=document.createElement('button');b.className='small';b.textContent='Install Cirk';b.onclick=async()=>{await e.prompt();b.remove();};document.getElementById('topbar')?.append(b);});
