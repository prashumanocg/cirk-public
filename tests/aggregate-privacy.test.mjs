// Aggregate privacy (migration 006 and the /api/admin/data check): every per-lesson, per-question,
// per-activity and compiler-error row needs five distinct students, a single small group cannot be
// recovered by subtraction, and nothing below five reaches the browser. Synthetic data only.
import test from 'node:test';import assert from 'node:assert/strict';
import {createDb,seed,asService,rpc,emptyState} from './db/harness.mjs';
import {createHandler} from '../server/backend.mjs';import {hashPassword,suppressAggregates} from '../server/security.mjs';

const id=(n,p='2')=>`${p}0000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
async function student(db,n){const uid=id(n),sid=id(n,'3'),email=`k${n}.student2026@vitstudent.ac.in`;
 await db.query(`insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),$3)`,[uid,email,{provider:'google',providers:['google']}]);
 await db.query(`insert into auth.identities(user_id,provider,provider_id,identity_data) values($1,'google',$2,$3)`,[uid,'g-'+uid,{email,email_verified:true,sub:'g-'+uid}]);
 await db.query(`insert into auth.sessions(id,user_id) values($1,$2)`,[sid,uid]);return {uid,sid};}
const lessonEntry={started:true,mastered:true,first:{0:false,1:true},records:{'0':{revealed:true},'0:alt':{revealed:true}}};
const draft=()=>({code:'',runs:{pass:1,wrong:2,compile:3,diag:{undeclared:2,syntax:1}}});
// One student's progress: the given lessons mastered, and the given activities drafted and done.
const state=(lessons=['L01'],activities=['L01:task'])=>({...emptyState(),lesson:Object.fromEntries(lessons.map(l=>[l,lessonEntry])),
 drafts:Object.fromEntries(activities.map(a=>[a,draft()])),done:Object.fromEntries(activities.map(a=>[a,{date:'2026-12-01',mode:'browser-verified tests'}]))});
async function dbWith(states,opts){const db=await createDb(opts);await seed(db);let n=0;
 for(const s of states){const {uid,sid}=await student(db,++n);const r=await asService(db,tx=>rpc(tx,'save_progress_server',{uid,sid,expected_revision:0,new_state:s}));assert.equal(r.ok,true);}
 return db;}
const aggregates=async db=>({learning:await asService(db,tx=>rpc(tx,'admin_learning')),questions:await asService(db,tx=>rpc(tx,'admin_question_stats')),
 activities:await asService(db,tx=>rpc(tx,'admin_activity_stats')),diagnostics:await asService(db,tx=>rpc(tx,'admin_diagnostic_stats'))});

for(const k of [1,2,3,4,5,6]){
 test(`${k} student(s): rows appear only from five distinct students, with exact counts`,async()=>{
  const db=await dbWith(Array.from({length:k},()=>state()));const a=await aggregates(db);
  if(k<5){
   assert.deepEqual(a,{learning:[],questions:[],activities:[],diagnostics:{}},'nothing per lesson, question, activity or category');
   assert.doesNotMatch(JSON.stringify(a),/L01|undeclared|syntax/,'no key of a small group, not even with a null value');
  }else{
   assert.deepEqual(a.learning,[{lesson:'L01',students:k,studied:k,mastered:k,manual_only:0,first_incorrect:k}]);
   assert.deepEqual(a.questions,[{lesson:'L01',question:0,n:k,firstWrong:k,revealed:k},{lesson:'L01',question:1,n:k,firstWrong:0,revealed:0}],'a reveal counts once per student');
   assert.deepEqual(a.activities,[{activity:'L01:task',learners:k,completed:k,pass_runs:k,wrong_runs:2*k,compile_errors:3*k,link_errors:0,runtime_errors:0,timeouts:0}]);
   assert.deepEqual(a.diagnostics,{undeclared:{total:2*k,students:k},syntax:{total:k,students:k}});
  }
  // Individual student management is unchanged: the admin still sees every student and their own counts.
  const students=(await asService(db,tx=>rpc(tx,'admin_students'))).filter(s=>s.email.startsWith('k'));
  assert.equal(students.length,k);for(const s of students){assert.equal(s.assessed,1);}
  await db.close();
 });
}

test('students with several activities and records still count once each',async()=>{
 // Four students, each with two activities, two first answers and two reveal records for Q0: still four, so nothing shows.
 const db=await dbWith(Array.from({length:4},()=>state(['L01'],['L01:task','L01:practice'])));
 assert.deepEqual(await aggregates(db),{learning:[],questions:[],activities:[],diagnostics:{}});await db.close();
});

test('a single small lesson cannot be recovered from the per-student totals',async()=>{
 // L03: 7 students, L01: 6, L02: 2. Assessed totals per student minus published lessons would give L02 exactly,
 // so the published lesson with the fewest students (L01) is withheld as well.
 const states=[...Array.from({length:2},()=>state(['L01','L02','L03'])),...Array.from({length:4},()=>state(['L01','L03'])),state(['L03'])];
 const db=await dbWith(states);const {learning}=await aggregates(db);
 assert.deepEqual(learning.map(l=>[l.lesson,l.students]),[['L03',7]]);
 const total=(await asService(db,tx=>rpc(tx,'admin_students'))).reduce((n,s)=>n+s.assessed,0);
 assert.equal(total-learning.reduce((n,l)=>n+l.mastered,0),8,'the difference mixes L01 (6) and L02 (2): no small group on its own');
 await db.close();
 // Two small lessons: their difference is already a mix of groups, so nothing extra is withheld.
 const db2=await dbWith([...states,state(['L04'])]);
 assert.deepEqual((await aggregates(db2)).learning.map(l=>l.lesson),['L01','L03']);await db2.close();
});

test('a single small activity or compiler-error category is protected the same way',async()=>{
 const states=[...Array.from({length:6},()=>state(['L01'],['L01:task','L02:task'])),state(['L01'],['L01:task','L03:task']),state(['L01'],['L01:task'])];
 const db=await dbWith(states);const a=await aggregates(db);
 assert.deepEqual(a.activities.map(x=>[x.activity,x.learners]),[['L01:task',8]],'L03:task (1 learner) hidden, and L02:task (6) withheld with it');
 await db.close();
 // A category reached by one student: the smallest published category is withheld too.
 const one={...state(),drafts:{'L01:task':{code:'',runs:{compile:1,diag:{'missing-main':1}}}}};
 const db2=await dbWith([...Array.from({length:5},()=>state()),{...state(),drafts:{'L01:task':{code:'',runs:{diag:{undeclared:1,syntax:1}}}}},one]);
 assert.deepEqual(Object.keys((await aggregates(db2)).diagnostics).sort(),['undeclared'],'missing-main (1) hidden, syntax (6) withheld, undeclared (6) shown');
 await db2.close();
});

test('the lesson first-try error count adds nothing beyond the published question rows',async()=>{
 // Six students answer Q0 wrong first; only three reach Q1, all wrong. Q1 is hidden, so the lesson total is Q0's alone.
 const late={...lessonEntry,first:{0:false,1:false}};
 const db=await dbWith([...Array.from({length:3},()=>({...state(),lesson:{L01:late}})),...Array.from({length:3},()=>({...state(),lesson:{L01:{...lessonEntry,first:{0:false}}}}))]);
 const a=await aggregates(db);
 assert.deepEqual(a.questions.map(q=>[q.question,q.n,q.firstWrong]),[[0,6,6]]);
 assert.equal(a.learning[0].first_incorrect,6,'not 9: the three wrong answers to Q1 stay hidden');
 await db.close();
});

test('the server drops any aggregate row below five even if the database returned it',()=>{
 const out=suppressAggregates({learning:[{lesson:'L01',students:4,mastered:1},{lesson:'L02',students:5},{lesson:'L03'}],questions:[{n:4},{n:'5'},{n:5}],
  activities:[{learners:1},{learners:5.5},{learners:7}],diagnostics:{syntax:{total:3,students:4},other:{total:9,students:5},undeclared:12}});
 assert.deepEqual(out,{learning:[{lesson:'L02',students:5}],questions:[{n:5}],activities:[{learners:7}],diagnostics:{other:9}},'missing or malformed counts fail closed');
 assert.deepEqual(suppressAggregates({}),{learning:[],questions:[],activities:[],diagnostics:{}});
});

// The real handler over the real SQL: what the admin page receives.
async function adminData(db,path='/api/admin/data'){
 const admin=id(900),sid=id(900,'3'),origin='https://example.test';
 const env={APP_ORIGIN:origin,SUPABASE_URL:'https://supabase.example.test',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',SUPABASE_SECRET_KEY:'sb_secret_fixture',ADMIN_USER_ID:admin,ADMIN_EMAIL:'admin@vitstudent.ac.in',ADMIN_SESSION_SECRET:'fixture-only-'.repeat(4),ADMIN_PASSWORD_HASH:await hashPassword('fixture-admin-password')};
 const token='test.'+Buffer.from(JSON.stringify({sub:admin,session_id:sid,exp:Math.floor(Date.now()/1000)+3600,amr:[{method:'oauth'}]})).toString('base64url')+'.a';
 const user={id:admin,email:'admin@vitstudent.ac.in',email_confirmed_at:'2026-01-01',app_metadata:{provider:'google'},identities:[{provider:'google',identity_data:{email:'admin@vitstudent.ac.in',email_verified:true}}]};
 const response=(v,status=200)=>new Response(JSON.stringify(v),{status});
 const transport=async(url,opts)=>{const u=new URL(url);if(u.pathname==='/auth/v1/user')return response(user);const name=u.pathname.split('/rpc/')[1];
  if(name==='student_eligible'||name==='admin_rate_slot')return response(true);if(name==='admin_log')return response(null);
  if(name?.startsWith('admin_'))return response(await asService(db,tx=>rpc(tx,name)));return response([]);};
 const handler=createHandler({env,transport});
 const req=async(path,{method='GET',body,cookie=''}={})=>{const values={};let out;const res={statusCode:0,setHeader(k,v){values[k]=v},getHeader(k){return values[k]},end(v){out=v}};
  await handler({url:path,method,headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json',cookie:'__Host-cs-access='+token+'; '+cookie},body},res);return {status:res.statusCode,headers:values,body:out};};
 const unlock=await req('/api/admin/unlock',{method:'POST',body:{password:'fixture-admin-password'}});assert.equal(unlock.status,200);
 const cookie=unlock.headers['Set-Cookie'].find(x=>x.startsWith('__Host-cs-admin=')).split(';')[0];
 const r=await req(path,{cookie});assert.equal(r.status,200);return {raw:String(r.body),data:JSON.parse(r.body)};
}

for(const k of [1,4,5]){
 test(`/api/admin/data with ${k} student(s) sends no small-group value to the browser`,async()=>{
  const db=await dbWith(Array.from({length:k},()=>state()));const {raw,data}=await adminData(db);
  if(k<5){
   assert.deepEqual([data.learning,data.questions,data.activities,data.diagnostics],[[],[],[],{}]);
   assert.doesNotMatch(raw,/"lesson"|"activity"|"firstWrong"|undeclared|syntax/,'no aggregate key anywhere in the response');
  }else{
   assert.equal(data.learning[0].students,5);assert.equal(data.questions.length,2);assert.equal(data.activities[0].learners,5);
   assert.deepEqual(data.diagnostics,{undeclared:10,syntax:5},'the page gets plain totals, as before');
  }
  assert.equal(data.students.filter(s=>s.email.startsWith('k')).length,k,'individual student management kept');
  await db.close();
 });
}

test('/api/admin/data stays below-five-free even over a database that does not suppress (before 006)',async()=>{
 // 005 returned per-lesson rows for any number of students; the server check alone must stop them.
 const db=await dbWith(Array.from({length:2},()=>state()),{upTo:5});
 assert.equal((await asService(db,tx=>rpc(tx,'admin_learning'))).length,1,'precondition: the old SQL returns a 2-student lesson row');
 const {raw,data}=await adminData(db);
 assert.deepEqual([data.learning,data.questions,data.activities,data.diagnostics],[[],[],[],{}]);
 assert.doesNotMatch(raw,/"lesson"|"studied"/);
 await db.close();
});

test('/api/admin/export hides a total that fewer than five students contribute to, however large',async()=>{
 // One student with six programming exercises used to export programming: 6.
 const many=['L01','L02','L03','L04','L05','L06'].map(l=>l+':practice');
 const db=await dbWith([state(['L01'],many),...Array.from({length:4},()=>state(['L01'],[]))]);
 const {data}=await adminData(db,'/api/admin/export');
 assert.equal(data.programming,'<5','six completions, one student');
 assert.equal(data.students,9,'five plus the four seeded accounts');assert.equal(data.assessedLessonCompletions,5,'five students each mastered L01');
 await db.close();
});
