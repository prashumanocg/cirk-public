// Account synchronization in the real engine: two devices, resets, recovery copies,
// account mismatch, sign-out choices, run counters and issue-report payloads.
// The fake account server checks every saved state with the real server validator.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {launch,openApp} from './launch.mjs';import {validateProgress} from '../../server/security.mjs';
const ids=JSON.parse(readFileSync(new URL('../../src/ids.json',import.meta.url)));
const ID='00000000-0000-4000-8000-00000000000a',OTHER='00000000-0000-4000-8000-00000000000b',PREFIX=`cstudio.account.${ID}.pending`;
let browser;test.before(async()=>{browser=await launch();});test.after(()=>browser?.close());

function server({state=null,revision=0,epoch=0}={}){
 const srv={state,revision,epoch,owner:ID,accept:ID,posts:0,signouts:0,reports:[],down:false,invalid:0};
 const json=(r,status,v)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(v)});
 srv.handle=async route=>{const req=route.request(),url=new URL(req.url());
  if(url.pathname==='/auth/signout'){srv.signouts++;return json(route,200,{});}
  if(srv.down)return json(route,503,{error:'offline'});
  if(req.headers()['x-cstudio-owner']!==srv.accept)return json(route,403,{error:'This page belongs to another account.'});
  if(url.pathname==='/api/student/session')return json(route,200,{id:srv.accept});
  if(url.pathname==='/api/student/progress'&&req.method()==='GET')return json(route,200,{owner:srv.owner,state:srv.state,revision:srv.revision,epoch:srv.epoch});
  if(url.pathname==='/api/student/progress'){const b=req.postDataJSON();if(!validateProgress(b.state,ids)){srv.invalid++;return json(route,400,{error:'Invalid progress.'});}
   if(b.revision!==srv.revision)return json(route,409,{error:'Progress changed on another device.',conflict:true});
   srv.state=b.state;srv.revision++;srv.posts++;return json(route,200,{ok:true,revision:srv.revision,epoch:srv.epoch});}
  if(url.pathname==='/api/student/report'){srv.reports.push(req.postDataJSON());return json(route,200,{ok:true});}
  return json(route,404,{error:'not found'});};
 return srv;
}
async function device(srv,{init}={}){
 const context=await browser.newContext();if(init)await context.addInitScript(`if(location.pathname==='/app'){${init}}`);
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/student/**',srv.handle);await page.route('**/auth/signout',srv.handle);
 await page.route(u=>u.pathname==='/',r=>r.fulfill({status:200,contentType:'text/html',body:'<p>signed out</p>'}));
 await openApp(page,{id:ID,email:'synthetic@vitstudent.ac.in',admin:false,state:srv.state,revision:srv.revision,epoch:srv.epoch,announcements:[]});
 return {page,errors,context};
}
async function until(fn,what){for(let i=0;i<100;i++){if(await fn())return;await new Promise(r=>setTimeout(r,100));}throw Error('timed out waiting for '+what);}
const keys=page=>page.evaluate(p=>Object.keys(localStorage).filter(k=>k.startsWith(p)).map(k=>({k,...JSON.parse(localStorage.getItem(k))})),PREFIX);

test('two devices: progress combines, conflicting notes keep both versions, devices converge',async()=>{
 const srv=server();const A=await device(srv),B=await device(srv);
 await A.page.evaluate(async()=>{const k=LESSONS[0].id+':core';state.ui.notes[k]='note from A';state.ui.bookmarks[k]=true;save();await hostFlush();});
 assert.equal(srv.revision,1);
 await B.page.evaluate(async()=>{state.ui.notes[LESSONS[0].id+':core']='note from B';state.ui.bookmarks[LESSONS[1].id+':core']=true;save();await hostFlush();});
 await until(()=>srv.revision===2,'B to merge and save');
 const k0=ids.lessons[0]+':core',k1=ids.lessons[1]+':core';
 assert.equal(srv.state.ui.notes[k0],'note from B','the device that saved last keeps its own text');
 assert.deepEqual(srv.state.ui.bookmarks,{[k0]:true,[k1]:true});
 assert.deepEqual(srv.state.ui.conflicts.map(c=>[c.kind,c.key,c.value]),[['note',k0,'note from A']],'the other text is kept');
 // A saves again: it adopts B's note (A's own note is unchanged since its last save) and keeps one alternative.
 await A.page.evaluate(async()=>{state.ui.bookmarks[LESSONS[2].id+':core']=true;save();await hostFlush();});
 await until(()=>srv.revision===3,'A to merge and save');
 assert.equal(srv.state.ui.notes[k0],'note from B');assert.equal(srv.state.ui.conflicts.length,1);
 assert.equal(await A.page.evaluate(()=>state.ui.notes[LESSONS[0].id+':core']),'note from B');
 assert.equal(srv.invalid,0);assert.deepEqual([...A.errors,...B.errors],[]);
 await A.context.close();await B.context.close();
});

test('a reset on another device is never undone; this device keeps a recovery copy',async()=>{
 const srv=server();const A=await device(srv);
 await A.page.evaluate(async()=>{const id=LESSONS[0].id;state.done[id+':lesson']={date:today(),mode:'assessed'};state.ui.manual[id]=true;save();await hostFlush();});
 assert.ok(srv.state.done[ids.lessons[0]+':lesson']);
 Object.assign(srv,{state:null,revision:srv.revision+1,epoch:1}); // another device ran "Delete study data"
 await A.page.evaluate(async()=>{state.ui.bookmarks[LESSONS[3].id+':core']=true;save();await hostFlush();});
 await until(async()=>(await keys(A.page)).some(x=>x.reason==='reset'),'recovery copy');
 assert.deepEqual(await A.page.evaluate(()=>Object.keys(state.done)),[],'device adopted the reset');
 const copy=(await keys(A.page)).find(x=>x.reason==='reset');assert.ok(copy.state.done[ids.lessons[0]+':lesson'],'earlier progress kept locally');
 await A.page.evaluate(async()=>{state.ui.bookmarks[LESSONS[4].id+':core']=true;save();await hostFlush();});
 await until(()=>srv.state,'save after reset');
 assert.deepEqual(srv.state.done,{},'reset progress not resurrected');assert.equal(srv.state.ui.manual[ids.lessons[0]],undefined);
 assert.deepEqual(A.errors,[]);await A.context.close();
});

test('unsynced copies from an earlier visit merge at sign-in; V6.4 copies wait for review',async()=>{
 const srv=server({state:null,revision:0});const k=ids.lessons[5]+':core';
 const copy=b=>({version:10,lesson:{},done:{},drafts:{},mistakes:{},days:{},prefs:{},reviews:{},maintenance:{},ui:{bookmarks:{[b]:true}}});
 const init=`localStorage.setItem(${JSON.stringify(PREFIX+'.earlier')},${JSON.stringify(JSON.stringify({owner:ID,revision:0,epoch:0,state:copy(k),at:'2026-12-06T10:00:00Z'}))});`+
  `localStorage.setItem(${JSON.stringify(PREFIX+'.v64')},${JSON.stringify(JSON.stringify({owner:ID,revision:0,state:copy(ids.lessons[6]+':core'),at:'2026-12-01T10:00:00Z'}))});`+
  `localStorage.setItem('cstudio.account.${OTHER}.pending.x',${JSON.stringify(JSON.stringify({owner:OTHER,revision:0,epoch:0,state:copy(ids.lessons[7]+':core')}))});`;
 const A=await device(srv,{init});
 await until(()=>srv.revision===1,'absorbed copy to sync');
 assert.deepEqual(srv.state.ui.bookmarks,{[k]:true},'only this account\'s current-epoch copy merged');
 const left=(await keys(A.page)).map(x=>x.k).sort();
 assert.deepEqual(left.filter(x=>!x.startsWith(PREFIX+'.')||x.endsWith('.v64')||x.endsWith('.earlier')),[PREFIX+'.v64'],'merged copy removed, V6.4 copy kept');
 assert.match(await A.page.evaluate(()=>storageIssue),/recovery copy/);
 assert.deepEqual(A.errors,[]);await A.context.close();
});

test('a different signed-in account locks the page and keeps unsynced work for its owner',async()=>{
 const srv=server();const A=await device(srv);srv.accept=OTHER;
 await A.page.evaluate(async()=>{state.ui.bookmarks[LESSONS[0].id+':core']=true;save();await hostFlush();}).catch(()=>{});
 await until(()=>new URL(A.page.url()).pathname==='/','lock and leave');
 assert.equal(srv.posts,0);
 const j=(await keys(A.page)).find(x=>x.owner===ID);assert.ok(j?.state.ui.bookmarks[ids.lessons[0]+':core'],'journal kept for the original account');
 await A.context.close();
});

test('sign-out with unsynced work asks; remove and keep both do what they say',async()=>{
 // An older copy from before a reset is also on this browser; the choice covers it too.
 const older=`localStorage.setItem(${JSON.stringify(PREFIX+'.older')},${JSON.stringify(JSON.stringify({owner:ID,revision:0,epoch:0,reason:'reset',state:{version:10,lesson:{},done:{},drafts:{},mistakes:{},days:{},prefs:{},reviews:{},maintenance:{},ui:{}}}))});`;
 for(const choice of ['Remove from this browser and sign out','Keep on this browser (my own device) and sign out']){
  const srv=server();const A=await device(srv,{init:older});srv.down=true;A.page.on('dialog',d=>d.accept());
  await A.page.evaluate(()=>{state.ui.bookmarks[LESSONS[0].id+':core']=true;save();document.querySelector('[data-action="host-signout"]').click();});
  await A.page.getByRole('button',{name:choice}).click();
  await until(()=>new URL(A.page.url()).pathname==='/',choice);
  assert.equal(srv.signouts,1);
  const left=await keys(A.page);
  if(choice.startsWith('Remove'))assert.deepEqual(left,[],'nothing left on a shared browser');
  else{assert.ok(left.some(x=>x.state.ui.bookmarks?.[ids.lessons[0]+':core']),'copy kept for this device');assert.ok(left.some(x=>x.k===PREFIX+'.older'));}
  await A.context.close();
 }
 // Fully synced: no question, nothing left behind.
 const srv=server();const A=await device(srv);
 await A.page.evaluate(async()=>{state.ui.bookmarks[LESSONS[0].id+':core']=true;save();await hostFlush();document.querySelector('[data-action="host-signout"]').click();});
 await until(()=>new URL(A.page.url()).pathname==='/','synced sign-out');assert.deepEqual(await keys(A.page),[]);await A.context.close();
});

test('a merge read that returns another account locks instead of merging',async()=>{
 const srv=server();const A=await device(srv);
 Object.assign(srv,{revision:5,owner:OTHER,state:{version:10,lesson:{},done:{},drafts:{},mistakes:{},days:{},prefs:{},reviews:{},maintenance:{},ui:{notes:{[ids.lessons[0]+':core']:'someone else'}}}});
 await A.page.evaluate(async()=>{state.ui.bookmarks[LESSONS[0].id+':core']=true;save();await hostFlush();}).catch(()=>{});
 await until(()=>new URL(A.page.url()).pathname==='/','lock');
 assert.equal(srv.posts,0);assert.ok(!JSON.stringify(await keys(A.page)).includes('someone else'),'other account data never stored');
 await A.context.close();
});

test('run outcomes are counted per activity without code, and survive cleanState and the server schema',async()=>{
 const srv=server();const A=await device(srv);
 const r=await A.page.evaluate(()=>{const k=LESSONS[0].id+':task';state.drafts[k]={code:'int main(void){}',input:'',output:'',attempted:false,compared:false,review:false,method:'trace',reason:'',milestones:[],caseReports:{}};
  const send=(result,graded=true,cases=[{}])=>runReports.set(k,{signature:'s',result,cases,graded});
  send({kind:'compile',diagnostics:"main.c:2:3: warning: unused variable 'x'\nmain.c:3:3: error: use of undeclared identifier 'y'\n"});
  send({kind:'link',diagnostics:'wasm-ld: error: undefined symbol: main'});
  send({kind:'results',samples:[{pass:true,status:0,error:''}]});send({kind:'results',samples:[{pass:false,status:0,error:''}]});
  send({kind:'results',samples:[{pass:false,status:1,error:'memory access out of bounds'}]});send({kind:'timeout',error:'slow'});
  send({kind:'results',samples:[{pass:true,status:0,error:''}]},false);send({kind:'cancelled'});
  return {runs:state.drafts[k].runs,clean:cleanState(JSON.parse(JSON.stringify(state))),hint:reportHtml({kind:'compile',diagnostics:"a.c:1:1: error: call to undeclared function 'printf'"},[],true)};});
 assert.deepEqual(r.runs,{compile:1,link:1,pass:1,wrong:1,runtime:1,timeout:1,diag:{undeclared:1,'missing-main':1}});
 assert.deepEqual(r.clean.drafts[ids.lessons[0]+':task'].runs,r.runs);
 assert.equal(validateProgress(r.clean,ids),true);
 assert.match(r.hint,/What this usually means:.*declared before it is called/);
 assert.deepEqual(A.errors,[]);await A.context.close();
});

test('issue reports send a category, a valid content id and only coarse context',async()=>{
 const srv=server();const A=await device(srv);
 await A.page.evaluate(()=>openLesson(LESSONS[0].id));
 await A.page.evaluate(()=>document.querySelector('[data-action="host-help"]').click());
 await A.page.getByRole('combobox').selectOption('Compiler problem');
 await A.page.getByLabel('Feedback message').fill('Expected output looks wrong');
 await A.page.getByRole('button',{name:'Send feedback'}).click();
 await until(()=>srv.reports.length===1,'report');
 const [b]=srv.reports;
 assert.equal(b.category,'Compiler problem');assert.match(b.content,/^(general|[A-Z0-9]{2,5}(:[a-zA-Z0-9-]{1,60})?)$/);assert.equal(b.details,'Expected output looks wrong');
 assert.deepEqual(Object.keys(b.context).sort(),['app','browser','compiler','sync','viewport']);
 for(const v of Object.values(b.context))assert.match(v,/^[\w .,:;\/()+-]{0,80}$/);
 assert.ok(!JSON.stringify(b).includes('int main'),'no code in reports');
 await A.context.close();
});

test('account dialogs are named by their heading and give focus back when closed',async()=>{
 const srv=server();const A=await device(srv);
 await A.page.evaluate(()=>openLesson(LESSONS[0].id));
 const help=A.page.getByRole('button',{name:'Report an issue'});await help.focus();await A.page.keyboard.press('Enter');
 await A.page.getByRole('dialog',{name:'Help & ideas'}).waitFor();
 await A.page.keyboard.press('Escape');
 await until(async()=>(await A.page.locator('#account-dialog').count())===0,'dialog removed on close');
 assert.equal(await A.page.evaluate(()=>document.activeElement?.textContent),'Report an issue','focus returns to the button that opened it');
 assert.deepEqual(A.errors,[]);await A.context.close();
});
