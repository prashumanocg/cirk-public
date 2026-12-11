// Recovery path for a struggling learner, driven through the real quiz UI. With self-assessed
// reasoning capped at one question, a 4-question lesson (pass mark 4/4) with two questions whose
// every graded form was revealed can no longer be passed in that attempt. The learner must be told
// so, review those questions in writing, and start a new attempt the same day. Answers they were
// shown that day earn help credit only; answered again on a later day, they count for mastery.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {launch,openApp} from './launch.mjs';import {validateProgress} from '../../server/security.mjs';
const ids=JSON.parse(readFileSync(new URL('../../src/ids.json',import.meta.url)));
const data=JSON.parse(readFileSync(new URL('../../src/curriculum.json',import.meta.url)));
const lesson=data.lessons.find(l=>l.questions.length===4);

test('a learner who uses up two questions reviews them, retries the same day, and earns graded credit on a later day',async t=>{
 const browser=await launch();t.after(()=>browser.close());const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/student/**',r=>r.fulfill({status:503,contentType:'application/json',body:'{"error":"offline in this test"}'}));
 await openApp(page,{id:'00000000-0000-4000-8000-00000000000b',email:'learner@vitstudent.ac.in',admin:false,state:null,revision:0,epoch:0,announcements:[]});
 await page.evaluate(id=>{openLesson(id);openSection('concept-check');},lesson.id);
 const spent=page.locator('.assessment-spent'),qnav=i=>page.locator(`.question-nav [data-id="${i}"]`),lp=()=>page.evaluate(id=>JSON.parse(JSON.stringify(state.lesson[id])),lesson.id);
 const answer=async i=>{await qnav(i).click();const q=lesson.questions[i];
  if(q.choices?.length)await page.locator('#answer-form input[name="answer"]').nth(q.choices.indexOf(q.a[0])).check();
  else await page.locator('#answer').fill(String(q.a[0]));
  await page.locator('#answer-form button[type="submit"]').click();};
 // Reveal the answer of every graded form of questions 0 and 1, as the UI offers them.
 for(const i of [0,1]){
  await qnav(i).click();
  for(let k=0;k<4;k++){
   await page.locator('[data-action="quiz-reveal"]').click();
   const fresh=page.locator('[data-action="quiz-corrective"]');if(!await fresh.count())break;await fresh.click();
  }
  assert.equal(await page.locator('[data-action="quiz-reason"]').count(),1,'only the reasoning review is left for question '+(i+1));
 }
 await assert.doesNotReject(spent.waitFor());
 assert.match(await spent.innerText(),/can no longer reach the pass mark[\s\S]*start a new attempt now/);
 assert.equal(await page.locator('[data-review-note]').count(),2,'one written review per used-up question');
 for(const i of [0,1])assert.ok((await spent.innerText()).includes(String(lesson.questions[i].a[0])),'the keyed answer of question '+(i+1)+' is shown');
 const restart=page.locator('[data-action="quiz-restart"]');
 const before=JSON.stringify((await lp()).records);
 await restart.click();assert.equal(await spent.count(),1,'no new attempt without the written review');
 await page.locator('#review-note-0').fill('ok');await page.locator('#review-note-1').fill('The value changes only after the statement has run.');
 await restart.click();assert.equal(await spent.count(),1,'every note needs a real sentence');
 assert.equal(JSON.stringify((await lp()).records),before,'nothing was reset');
 await page.locator('#review-note-0').fill('This choice follows the rule the lesson states for it.');
 await restart.click();
 await spent.waitFor({state:'detached'});
 const today=await page.evaluate(()=>today());
 let p=await lp();
 assert.deepEqual(p.seen,{0:today,1:today});assert.deepEqual(p.correct,[]);assert.equal(p.exhausted,undefined);
 assert.deepEqual(Object.entries(p.records).filter(([k,v])=>/^[01](:|$)/.test(k)&&(v.attempts||v.status||v.revealed)),[]);
 // Same day: all four answered correctly. Questions 0 and 1 earn help credit; 2 and 3 are graded.
 for(let i=0;i<4;i++)await answer(i);
 p=await lp();
 assert.deepEqual([...p.correct].sort(),[2,3]);assert.deepEqual([...p.assisted].sort(),[0,1]);assert.equal(p.quiz,false,'answers seen today do not pass the assessment');
 const helped=page.locator('.assessment-helped');await helped.waitFor();
 assert.match(await helped.innerText(),/Completed with help[\s\S]*later day/);assert.equal(await helped.locator('[data-action="quiz-skip"]').count(),1,'the learner can move on to the programming task');
 assert.equal(await page.evaluate(id=>[state.xp,!!state.done[id+':lesson']],lesson.id).then(x=>x.join()),'0,false');
 // A later day: the review dates are in the past, and the questions can be answered for graded credit.
 await page.evaluate(id=>{for(const i of Object.keys(state.lesson[id].seen))state.lesson[id].seen[i]='2026-01-01';render();},lesson.id);
 await page.locator('[data-action="quiz-recheck"]').click();
 assert.equal(await helped.count(),0);
 for(const i of [0,1])await answer(i);
 const done=await page.evaluate(id=>({p:JSON.parse(JSON.stringify(state.lesson[id])),state:JSON.parse(JSON.stringify(state))}),lesson.id);
 assert.equal(done.p.quiz,true,'graded answers on a later day pass the assessment');assert.deepEqual([...done.p.correct].sort(),[0,1,2,3]);assert.equal(done.p.assisted,undefined);
 assert.equal(validateProgress(done.state,ids),true,'the server accepts the resulting state');
 assert.deepEqual(errors,[]);
});

test('mastery a V6.4 learner earned through several reasoning reviews survives loading',async t=>{
 const browser=await launch();t.after(()=>browser.close());const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/student/**',r=>r.fulfill({status:503,contentType:'application/json',body:'{"error":"offline in this test"}'}));
 const reason={status:'accepted',attempts:1,last:'my own example and why it works '.repeat(3)};
 const prog={step:2,started:true,completed:true,mastered:true,quiz:true,coding:true,attempts:4,variant:3,score:100,correct:[0,1,2,3],first:{0:false,1:false,2:false,3:false},taskPasses:lesson.task2?[0,1]:[0],records:{'0:reason':reason,'1:reason':reason,'2:reason':reason,'3:reason':reason}};
 const st={version:10,lesson:{[lesson.id]:prog},done:{[lesson.id+':lesson']:{date:'2026-11-01',mode:'concepts including self-assessed recovery + required coding'}},drafts:{},mistakes:{},days:{},prefs:{},ui:{},reviews:{},maintenance:{},xp:40,last:lesson.id,route:'learn'};
 await openApp(page,{id:'00000000-0000-4000-8000-00000000000c',email:'v64@vitstudent.ac.in',admin:false,state:st,revision:3,epoch:0,announcements:[]});
 const got=await page.evaluate(id=>({p:state.lesson[id],issue:storageIssue,blocked:typeof hostBlocked!=='undefined'&&hostBlocked}),lesson.id);
 assert.equal(got.blocked,false);assert.equal(got.issue,'');assert.equal(got.p.mastered,true);assert.equal(got.p.quiz,true);
 assert.deepEqual(errors,[]);
});
