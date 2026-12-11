// The server validator must accept every state the real client engine produces.
// States come from the actual learning.js running in a browser: a maximal synthetic
// backup for every lesson/activity, randomized garbage through cleanState, and the
// default state. A rejection here would block a real student's sync.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {launch,openApp} from './launch.mjs';import {validateProgress} from '../../server/security.mjs';
const ids=JSON.parse(readFileSync(new URL('../../src/ids.json',import.meta.url)));

test('client-produced states pass the server progress schema',async()=>{
 const browser=await launch();const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/student/**',r=>r.fulfill({status:503,contentType:'application/json',body:'{"error":"offline in this test"}'}));
 await openApp(page,{id:'00000000-0000-4000-8000-00000000000a',email:'synthetic@vitstudent.ac.in',admin:false,state:null,revision:0,epoch:0,announcements:[]});
 const states=await page.evaluate(()=>{
  const out=[defaultState()];const d='2026-11-30';
  const full={version:9,lesson:{},done:{},drafts:{},mistakes:{},days:{},reviews:{},maintenance:{},xp:0,last:LESSONS[3].id,route:'revision',prefs:{large:true,motion:true},ui:{sections:{},read:{},manual:{},bookmarks:{},notes:{},units:{},groups:{},lab:{},current:LESSONS[2].id,sidebar:true,outline:true}};
  for(const l of LESSONS){
   const n=l.questions.length,idx=[...Array(n).keys()],recs={};for(const i of idx)for(const s of ['',':alt',':fresh',':reason'])recs[i+s]={attempts:2,last:'x'.repeat(40),status:s===':reason'?'accepted':'correct',revealed:i%3===0,lastReview:{last:'y',status:'wrong'}};
   const prog={step:3,started:true,completed:true,mastered:true,quiz:true,coding:true,attempts:7,variant:n-1,score:100,correct:idx,first:Object.fromEntries(idx.map(i=>[i,i%2===0])),remedial:false,recoveryStage:2,legacy:false,taskPasses:l.task2?[0,1]:[0],records:recs,exhausted:d,seen:Object.fromEntries(idx.map(i=>[i,d])),assisted:idx};
   full.lesson[l.id]=prog;full.maintenance[l.id+':'+d]={...prog};
   for(const c of ['lesson','task','practice','debug','revision',...(l.task2?['task2']:[])])full.done[l.id+':'+c]={date:d,mode:'browser-verified tests'};
   full.done[l.id+':practice:'+d]={date:d,mode:'browser-verified tests'};
   for(const c of ['task','practice','debug',...(l.task2?['task2']:[])]){const t=l[c];full.drafts[l.id+':'+c]={code:'int main(void){return 0;}\n'.repeat(5),input:'1 2',output:'3',attempted:true,compared:true,review:true,certified:true,method:'local',reason:'because',primaryExit:'0',caseReports:Object.fromEntries((t?.testCases||[]).map((x,i)=>[i,{output:'o',exit:'0',checked:true}])),browserHistory:{toolchain:TOOLCHAIN,revision:3,cases:4,date:d},assisted:d};}
   full.done[l.id+':debug']={date:d,mode:'assisted · browser-verified tests'};
   full.mistakes[l.id]={question:'q',answer:'a',explanation:'e',count:3,resolved:false,date:d,entries:Object.fromEntries([0,1,105,201].map(i=>[i,{question:'q',answer:'a',explanation:'e',count:2,resolved:i>100,date:d}]))};
   full.reviews[l.id+':revision']={correct:[0,1],variant:1,attempts:3,first:{0:true,1:false},remedial:true,recoveryStage:1,records:{'0':{attempts:1,last:'a',status:'correct',revealed:false}},targets:[0,1],exhausted:d,seen:{0:d,1:d},assisted:[1]};
   full.reviews[l.id+':revision:'+d]={...full.reviews[l.id+':revision']};
   full.ui.manual[l.id]=true;full.ui.read[l.id]=lessonSections(l).filter(s=>s.step===0).map(s=>s.id);full.ui.sections[l.id]=lessonSections(l).at(-1).id;full.ui.groups[l.id]={0:true,1:false,2:true,3:false};
   for(const s of lessonSections(l)){full.ui.bookmarks[l.id+':'+s.id]=true;}
   full.ui.notes[l.id+':'+lessonSections(l)[0].id]='<script>alert(1)</script> note '.repeat(20);
   if(l.bundle)for(const f of Object.keys(l.bundle))full.ui.lab[l.id+':'+f]='/* lab */';
  }
  for(const u of UNITS)full.ui.units[u.id]=true;
  for(const p of PROJECTS){full.done[p.id+':project']={date:d,mode:'browser-verified tests'};full.drafts[p.id+':project']={code:'int main(void){}',input:'',output:'',attempted:true,milestones:[...(p.milestones||[]).keys()],caseReports:{1:{output:'x',exit:'0',checked:true}}};}
  full.days[d]={lesson:LESSONS.map(l=>l.id+':lesson'),practice:LESSONS.map(l=>l.id+':practice'),debug:[],revision:[]};
  out.push(cleanState(full));
  out.push(cleanState({...full,version:4}));
  // Randomized garbage must either be rejected by cleanState or come out valid.
  let seed=7;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648;
  const junk=depth=>{const r=rnd();if(depth>3||r<0.2)return [null,true,1.5,-3,'L01','x'.repeat(30),[1,'a'],{}][Math.floor(rnd()*8)];const o={};for(let i=0;i<4;i++)o[[...Object.keys(full),'L01','L02:task','0','2026-01-01','manual','notes','first','records'][Math.floor(rnd()*22)]]=junk(depth+1);return o;};
  for(let i=0;i<30;i++){const x={...structuredClone(full),...junk(0)};x.version=[9,10,5][i%3];try{out.push(cleanState(x));}catch{}}
  return out;
 });
 await browser.close();
 assert.deepEqual(errors,[]);
 assert.ok(states.length>10,`only ${states.length} states produced`);
 const rejected=states.map((s,i)=>[i,validateProgress(s,ids)]).filter(x=>!x[1]).map(x=>x[0]);
 assert.deepEqual(rejected,[],'server rejected client-produced states');
 assert.ok(Buffer.byteLength(JSON.stringify(states[1]))<2800000,'maximal state fits the size limit');
});
