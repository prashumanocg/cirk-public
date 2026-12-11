// End to end on this machine: real request handler, real migrations on PostgreSQL
// (PGlite), real Clang/LLD/WASI compiler in the browser worker. Supabase Auth and
// PostgREST are replaced by tests/e2e/emulator.mjs (see its fidelity notes); Google's
// sign-in page is replaced by the test choosing who signs in.
import test from 'node:test';import assert from 'node:assert/strict';
import {launch} from './launch.mjs';import {startApp} from '../e2e/server.mjs';
const A='alpha.student2026@vitstudent.ac.in',B='beta.student2026@vitstudent.ac.in';
let browser,app;
test.before(async()=>{browser=await launch();app=await startApp();});test.after(async()=>{await browser?.close();await app?.close();});
async function open(who){const context=await browser.newContext({viewport:{width:1280,height:900}});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.type()==='prompt'?d.accept(page.promptAnswer||''):d.accept());if(who)await app.signIn(page,{email:who});return {context,page,errors};}
const progress=async email=>(await app.emulator.db.query(`select p.revision,p.epoch,p.state from public.student_progress p join auth.users u on u.id=p.user_id where lower(u.email)=lower($1)`,[email])).rows[0];
async function until(fn,what,ms=20000){const end=Date.now()+ms;while(Date.now()<end){if(await fn())return;await new Promise(r=>setTimeout(r,150));}throw Error('timed out: '+what);}
const lessonState=page=>page.evaluate(()=>{const l=byId[view.id],p=currentProgress();return {step:p.step,section:currentSection(l,p).id,read:readSet(l).length,mastered:!!p.mastered,done:Object.keys(state.done)}});
async function runTests(page){await page.locator('[data-action="compiler-tests"]').first().click();await page.waitForFunction(()=>!activeCompiler&&/tests passed|Compilation failed|Linking failed|Timed out/.test(document.querySelector('.compiler-report')?.textContent||''),null,{timeout:180000});return page.locator('.compiler-report').first().innerText();}

test('learner journey: reading, assessment and a programming task certified only by the browser compiler',async()=>{
 const {page,errors,context}=await open(A);
 assert.equal(new URL(page.url()).pathname,'/app');
 await page.evaluate(()=>openLesson(LESSONS[0].id));
 // Reading: each section completes only after 3.5 s of visible time and reaching its end.
 for(let i=0;i<20&&(await lessonState(page)).step===0;i++){const before=(await lessonState(page)).read;await page.waitForTimeout(1000);assert.equal((await lessonState(page)).read,before,'not read before 3.5 s');
  await page.locator('#reading-boundary').scrollIntoViewIfNeeded();await until(async()=>(await lessonState(page)).read>before,'reading credit',8000);await page.locator('[data-action="section-next"]').click();}
 assert.equal((await lessonState(page)).step,1,'all reading done moves to the assessment');
 // Assessment through the real form; the first answer is wrong on purpose.
 let first=true;
 for(let i=0;i<30&&(await lessonState(page)).step===1;i++){
  const q=await page.evaluate(()=>{const {r,bank}=assessmentContext(),pos=Math.min(r.variant||0,bank.length-1),q=stageQuestion(bank[pos],stageOf(r,bank[pos]));return {a:q.a[0],choices:q.choices||null}});
  const check=page.getByRole('button',{name:'Check answer'});
  if(!(await check.isVisible())){const next=page.getByRole('button',{name:'Next question'});if(!(await next.isVisible()))break;await next.click();continue;}
  const answer=first&&q.choices?q.choices.find(c=>c!==q.a):q.a;
  if(q.choices)await page.locator(`#answer-form input[value="${answer}"]`).check();else await page.locator('#answer-form input[type=text], #answer-form textarea').first().fill(answer);
  await check.click();await page.waitForTimeout(100);
  // A wrong first answer is recovered through a fresh question, not by retrying the same one.
  if(first){first=false;await page.getByRole('button',{name:'Try a fresh question'}).click();}}
 assert.ok(await page.evaluate(()=>currentProgress().quiz),'assessment passed');
 await page.locator('[data-action="section-next"]').click();
 assert.equal((await lessonState(page)).step,2,'guided programming unlocked');
 const firsts=await page.evaluate(()=>currentProgress().first);assert.ok(Object.values(firsts).includes(false),'the wrong first attempt is recorded');
 // Guided task. Starter code fails; an edit during compilation discards the result; a compile error is categorised.
 const task=await page.evaluate(()=>({solution:byId[view.id].task.solution,starter:document.querySelector('#editor').value}));
 assert.match(await runTests(page),/0 \/ 1 tests passed/);
 await page.locator('#editor').fill(task.solution.replace('printf("Ready\\n");','printf("Ready\\n")'));assert.match(await runTests(page),/Compilation failed/);
 assert.match(await page.locator('.diag-hint').innerText(),/semicolon/);
 await page.locator('#editor').fill(task.solution);await page.locator('[data-action="compiler-tests"]').first().click();await page.locator('#editor').fill(task.solution+'\n/* changed while compiling */\n');
 await page.waitForTimeout(6000);
 assert.ok(!(await lessonState(page)).done.includes('L01:task'),'a result for older source never certifies the current source');
 await page.locator('#editor').fill(task.solution);assert.match(await runTests(page),/1 \/ 1 tests passed/);
 await until(async()=>(await lessonState(page)).done.includes('L01:task'),'automatic credit after the 3.5 s coding window');
 const st=await lessonState(page);assert.ok(st.mastered,'quiz + browser-verified task = mastery');
 await until(async()=>(await progress(A))?.state.done?.['L01:task']?.mode==='browser-verified tests','server save');
 const saved=await progress(A);
 assert.equal(saved.state.done['L01:lesson'].mode,'concept assessment + required coding');
 assert.deepEqual(saved.state.drafts['L01:task'].runs,{wrong:1,compile:1,pass:1,diag:{'missing-semicolon':1}});
 assert.ok(saved.state.xp>0);
 assert.ok(!JSON.stringify(saved.state).includes('changed while compiling')||saved.state.drafts['L01:task'].code===task.solution);
 assert.deepEqual(errors,[]);await context.close();
});

test('administrator: both factors, real aggregates, suspension ends the student session',async()=>{
 const student=await open(A);
 const {page,errors,context}=await open('operator@vitstudent.ac.in');
 await page.goto(app.origin+'/admin');assert.match(await page.content(),/administrator password/);
 await page.locator('#password').fill('wrong password');await page.locator('#unlock').click();await page.waitForTimeout(300);
 assert.doesNotMatch(await page.content(),/Learning insights/);
 await page.locator('#password').fill(app.adminPassword);await page.locator('#unlock').click();
 await page.waitForSelector('#overview .metric');
 const metric=async name=>page.locator('#overview .metric',{hasText:name}).locator('strong').innerText();
 assert.equal(await metric('Registered'),'2','admin + student A (operator counted as a VIT Google account)');
 assert.equal(await metric('Active today (UTC)'),'1');assert.equal(await metric('Assessed lessons'),'1');
 // Student A's saved runs include a missing-semicolon error (journey test), but one student is
 // below the five-student threshold (005, and 006 for lessons), so nothing is shown per category or lesson.
 assert.equal((await page.locator('#diagnostics').innerText()).trim(),'No error category has five students yet.','single-student compiler error category is not shown');
 assert.equal((await page.locator('#learning').innerText()).trim(),'No lesson has five students yet.','single-student lesson counts are not shown');
 assert.match(await page.locator('#activities').innerText(),/five learners/,'small groups are not shown per activity');
 assert.doesNotMatch(await page.content(),/printf\("Ready/,'no student code on the admin page');
 // Suspend A from the dashboard.
 await page.locator('#students tr',{hasText:A}).getByRole('button',{name:'Suspend'}).click();
 await page.locator('#students tr',{hasText:A}).getByRole('button',{name:/Confirm suspend/}).click();
 await until(async()=>(await page.locator('#students tr',{hasText:A}).innerText()).includes('Suspended'),'suspended');
 await student.page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await until(async()=>new URL(student.page.url()).pathname==='/'&&/This account is suspended/.test(await student.page.content()),'student locked out with the reason');
 assert.equal(new URL(student.page.url()).search,'','the reason is not kept in the address');
 assert.match(await student.page.content(),/suspended/i);
 await app.signIn(student.page,{email:A});assert.match(await student.page.content(),/This account is suspended/,'signing in again is refused');assert.equal(new URL(student.page.url()).pathname,'/');
 await page.locator('#students tr',{hasText:A}).getByRole('button',{name:'Restore'}).click();
 await page.locator('#students tr',{hasText:A}).getByRole('button',{name:/Confirm restore/}).click();
 await until(async()=>(await page.locator('#students tr',{hasText:A}).innerText()).includes('Active'),'restored');
 // After the restore a reload shows no stale suspension message, and signing in again works.
 await student.page.reload();assert.doesNotMatch(await student.page.content(),/suspended/i,'no stale message after reload');
 await app.signIn(student.page,{email:A});assert.equal(new URL(student.page.url()).pathname,'/app','restored student gets back in');
 // The export is aggregate and suppresses small counts.
 const exp=await page.request.get(app.origin+'/api/admin/export');const body=await exp.json();
 assert.equal(body.students,'<5');assert.ok(!JSON.stringify(body).includes(A));
 const events=await page.locator('#events').innerText();for(const a of ['admin_unlock_failed','admin_unlock','suspend','restore'])assert.match(events,new RegExp('\\t'+a+'\\t'),'audit log: '+a);
 assert.deepEqual(errors,[]);await context.close();await student.context.close();
});

test('only exact @vitstudent.ac.in Google accounts get in',async()=>{
 for(const email of ['someone@gmail.com','x@mail.vitstudent.ac.in','x@vitstudent.ac.in.evil.test']){
  const {page,context}=await open(email);
  assert.equal(new URL(page.url()).pathname,'/',email);assert.match(await page.content(),/VIT mail required\./);
  assert.equal(await app.emulator.userId(email),undefined,'no account created for '+email);await context.close();}
});

test('shared browser: sign-out, the next student, and the back button',async()=>{
 const {page,context,errors}=await open(A);
 await page.evaluate(async()=>{state.ui.notes[LESSONS[1].id+':core']='private note of A';save();await hostFlush();});
 await page.evaluate(()=>document.querySelector('[data-action="host-signout"]').click());
 await until(()=>new URL(page.url()).pathname==='/','signed out');
 assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('cstudio.account.')).length),0,'nothing of A left in this browser');
 await page.goBack();await page.waitForLoadState('load');
 assert.doesNotMatch(await page.content(),/private note of A|alpha\.student2026/,'back button does not reveal A');
 await app.signIn(page,{email:B});assert.equal(new URL(page.url()).pathname,'/app');
 assert.equal(await page.evaluate(()=>HOST.email),B);
 assert.equal(await page.evaluate(()=>JSON.stringify(state).includes('private note of A')),false);
 assert.deepEqual(errors,[]);await context.close();
});

test('delete study data on one device is not undone by another device of the same student',async()=>{
 const one=await open(B),two=await open(B);
 await one.page.evaluate(async()=>{state.ui.bookmarks[LESSONS[2].id+':core']=true;state.done[LESSONS[2].id+':lesson']={date:today(),mode:'manual'};save();await hostFlush();});
 await two.page.reload();assert.ok(await two.page.evaluate(()=>!!state.ui.bookmarks[LESSONS[2].id+':core']));
 two.page.promptAnswer='DELETE STUDY DATA';
 await two.page.evaluate(()=>{const b=document.createElement('button');b.dataset.action='host-clear';document.body.append(b);b.click();});
 await until(async()=>(await progress(B)).epoch===1,'reset applied');
 await one.page.evaluate(async()=>{state.ui.bookmarks[LESSONS[3].id+':core']=true;save();await hostFlush();});
 await until(async()=>one.page.evaluate(()=>Object.keys(localStorage).some(k=>/pending/.test(k)&&localStorage.getItem(k).includes('"reason":"reset"'))),'recovery copy on device one');
 const saved=await progress(B);assert.equal(saved.state?.done?.['L03:lesson'],undefined,'deleted progress not resurrected');
 assert.deepEqual([...one.errors,...two.errors],[]);await one.context.close();await two.context.close();
});

test('a stuck learner can open the reference after three unsuccessful runs; the work counts as help, and independent practice still masters the lesson',async()=>{
 const C='gamma.student2026@vitstudent.ac.in';const {context,page,errors}=await open(C);
 await page.waitForFunction(()=>typeof openLesson==='function');
 // The concept assessment is not under test here: record it as passed and go to the task.
 await page.evaluate(()=>{openLesson('L01');const p=currentProgress();p.started=true;p.correct=byId.L01.questions.map((_,i)=>i);p.quiz=true;p.step=2;save();openSection('task-1');render(true);});
 assert.equal(await page.locator('[data-action="reference-request"]').count(),0);
 assert.match(await page.locator('.reference-locked').innerText(),/three unsuccessful runs/);
 assert.equal(await page.locator('.reference-solution').count(),0,'no reference before an attempt');
 const passAll=/(\d+) \/ \1 tests passed/;
 for(const out of ['Start','Ready']){await page.locator('#editor').fill(`#include <stdio.h>\nint main(void){printf("${out}\\n");return 0;}\n`);assert.match(await runTests(page),/0 \/ 1 tests passed/);}
 assert.equal(await page.locator('[data-action="reference-request"]').count(),0,'two unsuccessful runs are not enough');
 await page.locator('#editor').fill('#include <stdio.h>\nint main(void){printf("Start Ready\\n");return 0;}\n');assert.match(await runTests(page),/0 \/ 1 tests passed/);
 await page.locator('[data-action="reference-request"]').click();// open() accepts the confirmation dialog
 await page.locator('.reference-solution[open]').waitFor();
 assert.match(await page.locator('.assisted-note').innerText(),/completed with help/);
 const flag=await page.evaluate(()=>state.drafts['L01:task'].assisted);assert.match(flag,/^\d{4}-\d{2}-\d{2}$/);
 // Copying the reference passes the tests, but the task is completed with help only.
 await page.locator('#editor').fill(await page.evaluate(()=>byId.L01.task.solution));assert.match(await runTests(page),passAll);
 await until(async()=>await page.evaluate(()=>!!state.done['L01:task']),'automatic credit');
 const s1=await page.evaluate(()=>({mode:state.done['L01:task'].mode,xp:state.xp,days:JSON.parse(JSON.stringify(state.days)),mastered:state.lesson.L01.mastered,lesson:!!state.done['L01:lesson']}));
 assert.match(s1.mode,/^assisted · /);assert.equal(s1.xp,0);assert.equal(s1.mastered,false,'no mastery from a task done with help');assert.equal(s1.lesson,false);
 assert.ok(!Object.values(s1.days).some(x=>Object.values(x).flat().includes('L01:task')),'no daily credit');
 assert.match(await page.locator('#draft-evidence-status').innerText(),/Completed with help/);
 await until(async()=>/^assisted · /.test((await progress(C))?.state.done?.['L01:task']?.mode||''),'the server accepts and stores the completion with help');
 await page.locator('[data-action="editor-reset"]').click();
 assert.equal(await page.evaluate(()=>state.drafts['L01:task'].assisted),flag,'a draft reset keeps the flag');
 // The lesson practice, done without help, is fresh programming evidence: the lesson is mastered.
 await page.evaluate(()=>openActivity('L01','practice'));
 await page.locator('#editor').fill(await page.evaluate(()=>byId.L01.practice.solution));assert.match(await runTests(page),passAll);
 await until(async()=>await page.evaluate(()=>!!state.done['L01:practice']),'practice credit');
 const s2=await page.evaluate(()=>({mastered:state.lesson.L01.mastered,lesson:state.done['L01:lesson']?.mode,xp:state.xp,practice:state.done['L01:practice'].mode}));
 assert.equal(s2.practice,'browser-verified tests');assert.equal(s2.mastered,true);assert.ok(s2.lesson);
 assert.equal(s2.xp,60,'lesson 40 + practice 20, nothing for the task done with help');
 assert.deepEqual(errors,[]);await context.close();
});


test('administrator: Suspend and Restore work when the browser blocks native dialogs, and say what happened',async()=>{
 // Chrome's "don't allow this page to create more dialogs", or an embedded browser, makes confirm() return false at once.
 // V6.6.0 then did nothing and printed nothing, which is how the staging Restore clicks were lost.
 const student=await open(B);await student.context.close();
 const context=await browser.newContext({viewport:{width:1280,height:900}});const page=await context.newPage();page.setDefaultTimeout(15000);const errors=[];
 page.on('pageerror',e=>errors.push(e.message));let dialogs=0;page.on('dialog',d=>{dialogs++;d.dismiss();});
 await app.signIn(page,{email:'operator@vitstudent.ac.in'});await page.goto(app.origin+'/admin');
 await page.locator('#password').fill(app.adminPassword);await page.locator('#unlock').click();await page.waitForSelector('#students tr');
 const row=()=>page.locator('#students tr',{hasText:B});
 await row().getByRole('button',{name:'Suspend'}).click();
 await row().getByRole('button',{name:/Confirm suspend/}).click();
 await until(async()=>(await row().innerText()).includes('Suspended'),'suspended without a native dialog');
 assert.match(await page.locator('#message').innerText(),/suspended/i);
 await row().getByRole('button',{name:'Restore'}).click();
 assert.match(await page.locator('#message').innerText(),/Click .*Confirm restore/i,'first click only arms the button and says so');
 assert.ok((await row().innerText()).includes('Suspended'),'one click changes nothing');
 await row().getByRole('button',{name:/Confirm restore/}).click();
 await until(async()=>(await row().innerText()).includes('Active'),'restored without a native dialog');
 assert.match(await page.locator('#message').innerText(),/restored/i);
 assert.equal(dialogs,0,'no native dialog for suspend or restore');
 assert.deepEqual(errors,[]);await context.close();
});
