// Assessment integrity rules in src/learning.js, run from the engine's own source (the last
// definition of each function wins, as in the browser). Found by the V6.5 education review:
// revealing every answer and writing one reasoning paragraph per question used to master a
// lesson with zero graded answers, and revision showed the practice reference before practice.
import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../src/learning.js',import.meta.url),'utf8');
const last=name=>{const all=[...src.matchAll(new RegExp(`^function ${name}\\(.*$`,'gm'))];assert.ok(all.length,'engine function '+name);return all.at(-1)[0];};
const names=['quizKey','needed','gradedCorrect','assessmentPassed','stageList','stageQuestion','norm','revealedEarlier','traceQuestion','revisionBank'];
const engine=state=>vm.runInNewContext("const activityKey=(id,cat)=>`${id}:${cat}`;\n"+names.map(last).join('\n')+`\n({${names.join(',')}})`,{state});
const data=JSON.parse(readFileSync(new URL('../src/curriculum.json',import.meta.url)));
const lesson=data.lessons.find(l=>l.questions.length===5);

test('self-assessed reasoning stands in for at most one question',()=>{
 const e=engine({done:{}}),need=e.needed(lesson);assert.equal(need,4);
 const reasoned=n=>Object.fromEntries([...Array(n)].map((_,i)=>[e.quizKey(i,3),{status:'accepted'}]));
 const all=[0,1,2,3,4];
 assert.equal(e.assessmentPassed(lesson,{correct:all,records:reasoned(5)}),false,'five reasoning reviews, zero graded answers');
 assert.equal(e.assessmentPassed(lesson,{correct:all.slice(0,4),records:reasoned(2)}),false,'two of four via reasoning');
 assert.equal(e.assessmentPassed(lesson,{correct:all.slice(0,4),records:reasoned(1)}),true,'one of four via reasoning is allowed');
 assert.equal(e.assessmentPassed(lesson,{correct:all.slice(0,4),records:{}}),true,'four graded answers');
 assert.equal(e.assessmentPassed(lesson,{legacy:true,correct:[]}),true,'legacy self-assessed records are kept as before');
});

test('an answer revealed at an earlier stage cannot be credited at a later one',()=>{
 const e=engine({done:{}}),q={q:'p',a:['7'],corrective:{q:'c',a:['7']},recovery:{q:'r',a:['9']}};
 const r=(rec)=>({records:rec});
 assert.equal(e.revealedEarlier(r({}),0,q,1,q.corrective),false,'nothing revealed');
 assert.equal(e.revealedEarlier(r({[e.quizKey(0,0)]:{revealed:true}}),0,q,1,q.corrective),true,'primary revealed, corrective has the same answer');
 assert.equal(e.revealedEarlier(r({[e.quizKey(0,0)]:{revealed:true}}),0,q,2,q.recovery),false,'recovery has a different answer');
 assert.equal(e.revealedEarlier(r({[e.quizKey(0,1)]:{revealed:true}}),0,{...q,recovery:{q:'r',a:['7 ']}},2,{q:'r',a:['7 ']}),true,'normalised match on a later stage');
 // The submit path must consult it; otherwise the helper is dead code.
 assert.match(last('submitQuiz'),/independent=[^;]*revealedEarlier\(r,pos,primary,stage,q\)/);
});

test('revision traces the lesson example until practice is complete, then the practice reference',()=>{
 const before=engine({done:{}}),after=engine({done:{[lesson.id+':practice']:{date:'2026-12-01'}}});
 const t0=before.traceQuestion(lesson),t1=after.traceQuestion(lesson);
 assert.equal(t0.code,lesson.example);assert.notEqual(t0.code,lesson.practice.solution);assert.equal(JSON.stringify(t0.a),JSON.stringify([lesson.output]));
 assert.equal(t1.code,lesson.practice.solution);
 // Same bank position either way, and no corrective built from the practice program.
 const r={targets:[1]},b0=before.revisionBank(lesson,r),b1=after.revisionBank(lesson,r);
 assert.equal(b0.length,b1.length);assert.equal(b0[1].code,lesson.example);assert.equal(b0[1].corrective,undefined);
 assert.ok(!JSON.stringify(b0).includes(lesson.practice.solution),'practice reference absent from the bank');
});

test('the reference solution appears after completion, or on request after a real attempt',()=>{
 const editor=last('editorView');
 assert.match(editor,/\$\{done\|\|d\.assisted\?`<details class="details reference-solution"/);
 assert.match(editor,/:referenceOffer\(l,cat,t,d\)\}/,'otherwise only the offer is shown');
 assert.doesNotMatch(editor,/\$\{d\.attempted\?`<details class="details reference-solution">/);
 const e=vm.runInNewContext("let COMPILER_READY=true;\n"+['meaningful','starterFor','capability','autoRequired','failedRuns','solutionUnlocked'].map(last).join('\n')+'\n({solutionUnlocked,starterFor})');
 const l={id:'L01'},t={solution:'#include <stdio.h>\nint main(void){return 0;}\n',browserMode:'browser'},own='#include <stdio.h>\nint main(void){puts("mine");return 0;}\n';
 const d=(code,runs,extra={})=>({code,runs,...extra});
 assert.equal(e.solutionUnlocked(l,'task',t,d(own,{})),false,'no run yet');
 assert.equal(e.solutionUnlocked(l,'task',t,d(own,{wrong:2})),false,'two unsuccessful runs are not enough');
 assert.equal(e.solutionUnlocked(l,'task',t,d(own,{wrong:2,compile:1})),true,'three unsuccessful runs');
 assert.equal(e.solutionUnlocked(l,'task',t,d(own,{pass:5})),false,'passing runs do not count');
 assert.equal(e.solutionUnlocked(l,'task',t,d(e.starterFor(l,'task',t),{wrong:9})),false,'the untouched starter is not an attempt');
 const manual={...t,browserMode:'native'};
 assert.equal(e.solutionUnlocked(l,'task',manual,d(own,{},{attempted:true})),false,'manual task: result not checked yet');
 assert.equal(e.solutionUnlocked(l,'task',manual,d(own,{},{attempted:true,compared:true})),true,'manual task: after checking the reported result');
 // The request handler re-checks the gate and asks before marking the activity.
 assert.match(src,/data-action="reference-request"\]'\);if\(!b\|\|b\.disabled\)return;[^\n]*if\(d\.assisted\|\|!solutionUnlocked\(l,cat,t,d\)\)return;if\(!confirm\(/);
});

// A wrapper block such as {const base=award;award=function...}: braces balanced, no braces in its strings.
const wrapperBlock=start=>{const i=src.indexOf(start);assert.ok(i>=0,start);let depth=0,j=i;for(;j<src.length;j++){if(src[j]==='{')depth++;else if(src[j]==='}'&&--depth===0)break;}return src.slice(i,j+1);};

test('a completion after opening the reference earns no XP, no daily credit and no duplicate',()=>{
 const calls=[],ctx=vm.createContext({state:{done:{},drafts:{'L01:practice':{code:'x',assisted:'2026-12-06'}},days:{},xp:0,lesson:{L03:{coding:true,mastered:false}}},lessonMaintenance:false,byId:{L03:{id:'L03'}},CATS:['lesson','practice','debug','revision'],today:()=>'2026-12-07',save(){},tryMastery:l=>calls.push(l.id)});
 vm.runInContext(last('xpFor')+'\n'+last('award')+'\n'+wrapperBlock('{const base=award;award=function'),ctx);
 assert.equal(ctx.award('L01:practice','practice','browser-verified tests'),true);
 assert.match(ctx.state.done['L01:practice'].mode,/^assisted · browser-verified tests$/);
 assert.equal(ctx.state.xp,0,'no XP');assert.deepEqual(Object.keys(ctx.state.days),[],'no daily credit');
 assert.equal(ctx.award('L01:practice','practice','browser-verified tests'),false,'no duplicate completion');
 assert.equal(ctx.award('L02:practice','practice','browser-verified tests'),true);assert.equal(ctx.state.xp,20,'independent work keeps its XP');
 assert.deepEqual([...ctx.state.days['2026-12-07'].practice],['L02:practice']);
 ctx.award('L03:practice','practice','browser-verified tests');assert.deepEqual(calls,['L03'],'independent practice re-checks the lesson for mastery');
 // A dated repeat has its own draft: help on that draft marks that completion.
 ctx.state.drafts['L02:practice:2026-12-07']={code:'x',assisted:'2026-12-07'};const xp=ctx.state.xp;
 assert.equal(ctx.award('L02:practice:2026-12-07','practice','browser-verified tests'),true);assert.match(ctx.state.done['L02:practice:2026-12-07'].mode,/^assisted/);assert.equal(ctx.state.xp,xp);
 // XP is recomputed from completions at load; completions with help add nothing.
 assert.match(src,/base\.xp=Object\.entries\(base\.done\)\.reduce\(\(n,\[k,v\]\)=>n\+\(\/\^assisted\/\.test\(v\.mode\)\?0:xpFor/);
});

test('a lesson task done with help is not independent evidence for mastery; the lesson practice done alone is',()=>{
 const run=done=>vm.runInNewContext(last('assistedDone')+'\n'+last('independentCoding')+'\n({independentCoding})',{state:{done}});
 const own={date:'2026-12-07',mode:'browser-verified tests'},help={date:'2026-12-07',mode:'assisted · browser-verified tests'};
 const l={id:'L01'},l2={id:'L02',task2:{}};
 assert.equal(run({'L01:task':own}).independentCoding(l),true);
 assert.equal(run({}).independentCoding(l),true,'older progress without task records is not blocked');
 assert.equal(run({'L01:task':help}).independentCoding(l),false);
 assert.equal(run({'L01:task':help,'L01:practice':help}).independentCoding(l),false);
 assert.equal(run({'L01:task':help,'L01:practice':own}).independentCoding(l),true,'a way to mastery remains');
 assert.equal(run({'L02:task':own,'L02:task2':help}).independentCoding(l2),false);
 // The mastery check stops short of mastery, but the lesson still completes.
 const notes=[],ctx=vm.createContext({state:{done:{'L01:task':help}},notify:m=>notes.push(m),save(){},assessmentPassed:()=>true,lessonScore:()=>100,tryMastery:(l,p)=>{p.mastered=true}});
 vm.runInContext(last('assistedDone')+'\n'+last('independentCoding')+'\n'+wrapperBlock('{const base=tryMastery;tryMastery=function'),ctx);
 const p={coding:true,mastered:false};ctx.tryMastery(l,p);
 assert.equal(p.mastered,false);assert.equal(p.completed,true);assert.match(notes[0],/completed with help/i);
 ctx.state.done['L01:practice']=own;ctx.tryMastery(l,p);assert.equal(p.mastered,true);
});

test('a follow-up whose answer was already revealed is not offered as a fresh chance',()=>{
 const e=vm.runInNewContext(['quizKey','recordFor','stageList','stageQuestion','norm','revealedEarlier','freshStages'].map(last).join('\n')+'\n({freshStages,quizKey})');
 const q={q:'p',a:['7'],corrective:{q:'c',a:['7']},recovery:{q:'r',a:['9']}};
 const r={records:{[e.quizKey(0,0)]:{revealed:true,attempts:0,status:'revealed'}}};
 assert.equal(JSON.stringify(e.freshStages(r,0,q)),'[2]','corrective shares the revealed answer; recovery does not');
});

// Whole multi-line function (cleanProgress spans several lines and ends at a lone "}").
const block=name=>{const i=src.lastIndexOf(`\nfunction ${name}(`);assert.ok(i>=0,'engine function '+name);return src.slice(i+1,src.indexOf('\n}\n',i)+2);};
const four=data.lessons.find(l=>l.questions.length===4);
const recovery=(day='2026-12-07')=>vm.runInNewContext(`const today=()=>'${day}';\n`+['quizKey','needed','gradedCorrect','stageList','stageQuestion','norm','revealedEarlier','freshStages','setStage','seenToday','helpedQuestions','assessmentReach','usedUp','recheckable','resetQuestions','restartAssessment','recheckAssessment','reviewNoteOk'].map(last).join('\n')+'\n({assessmentReach,usedUp,recheckable,restartAssessment,recheckAssessment,helpedQuestions,reviewNoteOk,needed,gradedCorrect,quizKey,freshStages})');
// Every graded form of question i answered wrongly or revealed.
const spend=(e,r,i,q)=>{for(const s of [0,...(q.corrective?[1]:[]),...(q.recovery?[2]:[])])r.records[e.quizKey(i,s)]={attempts:1,last:'x',status:'revealed',revealed:true};r.first[i]=false;};

test('V6.4 mastery earned through several reasoning reviews still loads',()=>{
 const names=['freshLesson','quizKey','needed','gradedCorrect','assessmentPassed','lessonScore','sanitizeQuizRecords','validDate','cleanRecovery'];
 const e=vm.runInNewContext(names.map(last).join('\n')+'\n'+block('cleanProgress')+'\n({cleanProgress})');
 const records={[`2:reason`]:{status:'accepted',attempts:1,last:'r'},[`3:reason`]:{status:'accepted',attempts:1,last:'r'}};
 const stored={step:2,started:true,completed:true,mastered:true,quiz:true,coding:true,correct:[0,1,2,3],first:{0:true,1:true,2:false,3:false},taskPasses:four.task2?[0,1]:[0],records};
 const p=e.cleanProgress(stored,four);
 assert.equal(p.mastered,true);assert.equal(p.quiz,true);
 // New credit is still capped: the same record without stored mastery does not pass.
 assert.equal(e.cleanProgress({...stored,mastered:false},four).quiz,false);
 // Recovery fields survive loading; malformed ones are dropped.
 const q=e.cleanProgress({correct:[0],seen:{1:'2026-12-07',2:'bad',9:'2026-12-07',x:'2026-12-07'},assisted:[1,1,7,-1,'2']},four);
 assert.deepEqual({...q.seen},{1:'2026-12-07'});assert.deepEqual([...q.assisted],[1]);
 assert.equal(Object.hasOwn(e.cleanProgress({correct:[]},four),'seen'),false,'absent unless used');
});

test('a learner who uses up every graded form starts a new attempt the same day',()=>{
 const e=recovery(),bank=four.questions,need=e.needed(four);assert.equal(need,4);
 const r={correct:[0,1],first:{0:true,1:true},records:{}};
 assert.equal(e.assessmentReach(r,bank),4,'two open questions: still reachable');
 spend(e,r,2,bank[2]);
 assert.equal(e.assessmentReach(r,bank),4,'one used-up question can still be covered by a reasoning review');
 spend(e,r,3,bank[3]);
 assert.equal(e.assessmentReach(r,bank),3,'two used-up questions: the pass mark is out of reach');
 assert.deepEqual([...e.usedUp(r,bank)],[2,3]);
 assert.deepEqual([...e.restartAssessment(r,bank)],[2,3],'no waiting period');
 assert.deepEqual([...r.correct],[0,1],'graded answers stay credited');
 assert.deepEqual({...r.seen},{2:'2026-12-07',3:'2026-12-07'},'the reviewed answers are recorded as seen today');
 assert.equal(r.variant,2);assert.equal(r.recoveryStage,0);
 for(const i of [2,3]){assert.equal(Object.hasOwn(r.first,i),false);assert.ok(e.freshStages(r,i,bank[i]).length>=1,'question '+i+' can be answered again');}
 assert.equal(e.assessmentReach(r,bank),2,'answers seen today cannot reach the pass mark today');
 // Answered again today (help credit, see the next test): not graded credit, and no recheck until a later day.
 r.assisted=[2,3];
 assert.equal(e.gradedCorrect(r),2);assert.deepEqual([...e.helpedQuestions(r)],[2,3]);assert.deepEqual([...e.recheckable(r)],[]);
 assert.deepEqual([...e.usedUp(r,bank)],[],'nothing left to restart today');
 const next=recovery('2026-12-08');
 assert.deepEqual([...next.recheckable(r)],[2,3]);assert.equal(next.assessmentReach(r,bank),2,'a recheck comes first');
 next.recheckAssessment(r);
 assert.equal(r.assisted,undefined);assert.deepEqual({...r.seen},{2:'2026-12-07',3:'2026-12-07'},'the seen date stays');
 assert.equal(next.assessmentReach(r,bank),4,'on a later day the pass mark is reachable with graded answers');
});

test('a restart resets only used-up questions and keeps reasoning credit and unused forms',()=>{
 const e=recovery(),bank=four.questions;
 const r={correct:[0,1],first:{0:true,1:true,2:false},records:{[e.quizKey(1,3)]:{status:'accepted'},[e.quizKey(2,0)]:{attempts:1,last:'x',status:'wrong'}}};
 spend(e,r,3,bank[3]);
 const keep=JSON.stringify(r.records[e.quizKey(2,0)]);
 e.restartAssessment(r,bank);
 assert.deepEqual([...r.correct],[0,1],'a reasoning-credited question stays credited');assert.equal(r.records[e.quizKey(1,3)].status,'accepted');
 if(bank[2].corrective){assert.equal(JSON.stringify(r.records[e.quizKey(2,0)]),keep,'a question with a fresh form left keeps its history');assert.equal(r.first[2],false);assert.equal(r.seen[2],undefined);}
 assert.equal(r.seen[3],'2026-12-07');
});

test('a correct answer to a question reviewed today earns help credit, not graded credit',()=>{
 const ctx=vm.createContext({today:()=>'2026-12-07',view:{retake:null},save(){},document:{addEventListener(){}},creditQuiz(l,p,r,rev,need,pos){r.correct.push(pos)},quizView:()=>'',recoveryPanel:()=>''});
 vm.runInContext(last('seenToday')+'\n'+wrapperBlock('{const credit=creditQuiz,view62=quizView;'),ctx);
 const r={correct:[],seen:{1:'2026-12-07',2:'2026-12-06'}};
 for(const pos of [0,1,2])ctx.creditQuiz({},{},r,false,4,pos,{});
 assert.deepEqual([...r.correct],[0,2],'never seen, or seen on an earlier day: graded');
 assert.deepEqual([...r.assisted],[1],'seen today: help credit only');
});

test('the new attempt needs a short written review, and there is no next-day gate',()=>{
 const e=recovery();
 for(const x of ['','  ','because','it is the answer','x x x x'])assert.equal(e.reviewNoteOk(x),false,JSON.stringify(x));
 assert.equal(e.reviewNoteOk('The inner loop runs i times, so the total is six.'),true);
 assert.match(last('restartQuiz'),/data-review-note[^\n]*reviewNoteOk/);
 assert.doesNotMatch(src,/function restartOpen|function noteSpent|exhausted=today\(\)/);
 assert.match(src,/\[data-action="quiz-restart"\],\[data-action="quiz-recheck"\]/);
 const i=src.lastIndexOf('function recoveryPanel(');assert.match(src.slice(i,src.indexOf("return out.join('')}",i)),/'quiz-restart'[\s\S]*'quiz-skip'/);
});
