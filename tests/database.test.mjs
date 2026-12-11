// Real PostgreSQL behaviour of the migrations: grants, RLS, SECURITY DEFINER
// functions, CAS, revocation, suspension, platform controls and admin queries.
// Engine: PGlite (PostgreSQL 18 in WASM) + tests/db/supabase-shim.sql. Not a
// Supabase project: GoTrue/PostgREST behaviour and real JWT validation are out of scope.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {createDb,seed,ids,claims,asUser,asService,as,rpc,fails,emptyState} from './db/harness.mjs';

const db=await createDb();await seed(db);
const A=claims(ids.a,ids.sa),A2=claims(ids.a,ids.sa2),B=claims(ids.b,ids.sb),ADMIN=claims(ids.admin,ids.sadmin);
const save=(uid,sid,rev,state)=>asService(db,tx=>rpc(tx,'save_progress_server',{uid,sid,expected_revision:rev,new_state:state}));
const eligible=c=>asUser(db,c,tx=>rpc(tx,'student_eligible'));
const status=c=>asUser(db,c,tx=>rpc(tx,'student_access_status'));
const userFns=['save_student_progress(bigint,jsonb)','save_progress_server(uuid,uuid,bigint,jsonb)','clear_progress_server(uuid,uuid,bigint)','list_app_sessions(uuid)','revoke_app_session(uuid,uuid)','revoke_other_app_sessions(uuid,uuid)','admin_rate_slot(uuid)','admin_log(uuid,text,text)','admin_set_status(uuid,uuid,boolean)','admin_students()','admin_events()','admin_learning()','admin_controls()','admin_update_controls(uuid,boolean,boolean,boolean,text[])','admin_update_report(uuid,bigint,text,text)','admin_revoke_user_sessions(uuid,uuid)','admin_question_stats()','admin_activity_stats()','admin_diagnostic_stats()','admin_overview()','admin_release()','hook_vit_google(jsonb)'];

test('eligibility requires verified Google identity on the exact domain plus a live OAuth session',async()=>{
 assert.equal(await eligible(A),true);assert.equal(await eligible(A2),true);
 assert.equal(await eligible(B),true,'uppercase domain in stored email is the same domain');
 for(const [u,s] of [[ids.external,ids.sext],[ids.unverified,ids.sunv],[ids.sub,ids.ssub]])assert.equal(await eligible(claims(u,s)),false);
 assert.equal(await eligible({...A,amr:[{method:'password'}]}),false,'non-OAuth session');
 assert.equal(await eligible({...A,session_id:ids.sb}),false,'another user\'s session id');
 assert.equal(await eligible({...A,session_id:'not-a-uuid'}),false);
 assert.equal(await eligible({...A,sub:ids.b}),false,'forged subject with A session');
 assert.equal(await status(claims(ids.external,ids.sext)),'domain');
 await fails(as(db,'anon',null,tx=>rpc(tx,'student_eligible')),/permission denied/);
});

test('API roles cannot execute service-only functions or touch private tables',async()=>{
 for(const role of ['anon','authenticated'])await as(db,role,role==='authenticated'?A:null,async tx=>{
  for(const f of userFns)assert.equal((await tx.query(`select has_function_privilege(current_user,'public.${f}','EXECUTE') v`)).rows[0].v,false,`${role} must not execute ${f}`);
  assert.equal((await tx.query(`select has_schema_privilege(current_user,'private','USAGE') v`)).rows[0].v,false,'private schema must stay unreachable');
  for(const p of ['INSERT','UPDATE','DELETE'])assert.equal((await tx.query(`select has_table_privilege(current_user,'public.student_progress','${p}') v`)).rows[0].v,false);
  assert.equal((await tx.query(`select has_table_privilege(current_user,'public.issue_reports','SELECT') v`)).rows[0].v,false);
  assert.equal((await tx.query(`select has_sequence_privilege(current_user,'public.issue_reports_id_seq','USAGE') v`)).rows[0].v,false);
 });
 await fails(asUser(db,A,tx=>rpc(tx,'save_progress_server',{uid:ids.a,sid:ids.sa,expected_revision:0,new_state:emptyState()})),/permission denied/);
 await fails(asUser(db,A,tx=>tx.query('select * from private.account_status')),/permission denied/);
 await fails(as(db,'anon',null,tx=>rpc(tx,'own_issue_reports')),/permission denied/);
});

test('compare-and-swap saves; rows readable only by their eligible owner',async()=>{
 assert.deepEqual(await save(ids.a,ids.sa,0,emptyState()),{ok:true,revision:1,epoch:0});
 assert.equal((await save(ids.a,ids.sa,0,emptyState())).ok,false,'second revision-zero writer loses');
 assert.equal((await save(ids.a,ids.sa2,1,{...emptyState(),prefs:{large:true}})).revision,2);
 assert.equal((await save(ids.a,ids.sa,1,emptyState())).ok,false,'stale revision rejected');
 await save(ids.b,ids.sb,0,emptyState());
 const seen=await asUser(db,A,tx=>tx.query('select user_id,revision from public.student_progress'));
 assert.deepEqual(seen.rows,[{user_id:ids.a,revision:2}],'A sees only A');
 assert.equal((await asUser(db,A,tx=>tx.query(`select count(*)::int n from public.student_progress where user_id=$1`,[ids.b]))).rows[0].n,0);
 await fails(asUser(db,A,tx=>tx.query(`update public.student_progress set state='{}' where user_id=$1`,[ids.a])),/permission denied/);
 await fails(asUser(db,A,tx=>tx.query(`delete from public.student_progress where user_id=$1`,[ids.b])),/permission denied/);
 await fails(as(db,'anon',null,tx=>tx.query('select * from public.student_progress')),/permission denied/);
 await fails(save(ids.a,ids.sb,2,emptyState()),/Not eligible/,'session belonging to B cannot save for A');
 await fails(save(ids.external,ids.sext,0,emptyState()),/Not eligible/);
});

test('database rejects malformed nested progress shapes',async()=>{
 const bad=[{ui:{manual:['L01']}},{ui:{manual:'L01'}},{ui:{manual:{L01:'yes'}}},{days:{'2026-01-01':'x'}},{lesson:{L01:[]}},{lesson:{L01:{first:[true]}}},{done:{'L01:lesson':true}},{drafts:{'L01:task':{code:'',runs:'many'}}},{version:9},{ui:[]}];
 for(const patch of bad)await fails(save(ids.a,ids.sa,2,{...emptyState(),...patch}),/Invalid state/,JSON.stringify(patch));
 await fails(save(ids.a,ids.sa,2,null),/Invalid state/);
});

test('admin queries survive malformed historical rows written before V6.5',async()=>{
 const legacy={...emptyState(),ui:{manual:['L01'],notes:'x'},lesson:{L01:{mastered:true,first:[false],records:'x'},L02:'broken'},done:'x',drafts:{'L01:task':{runs:[1]}}};
 await db.query(`update public.student_progress set state=$1 where user_id=$2`,[legacy,ids.b]);
 for(const f of ['admin_students','admin_learning','admin_question_stats','admin_activity_stats','admin_diagnostic_stats','admin_overview','admin_release','admin_events','admin_controls'])await asService(db,tx=>rpc(tx,f));
 const students=await asService(db,tx=>rpc(tx,'admin_students'));
 assert.deepEqual(students.map(s=>[s.email,s.verified]).sort(),[['Beta@VITstudent.ac.in',true],['alpha.student2026@vitstudent.ac.in',true],['operator@vitstudent.ac.in',true],['unverified@vitstudent.ac.in',false]],'external and subdomain accounts excluded; unverified flagged');
 const legacyRow=students.find(s=>s.id===ids.b);assert.equal(legacyRow.assessed,1,'object lesson entry counted, string entry skipped');assert.equal(legacyRow.manual,0,'array manual map ignored, not fatal');
 await db.query(`update public.student_progress set state=$1 where user_id=$2`,[emptyState(),ids.b]);
});

test('question, activity and diagnostic aggregates count what the progress shows, and only from five students up',async()=>{
 // Own database so the extra students do not change counts in other tests.
 const d2=await createDb();await seed(d2);
 const save2=(uid,sid,rev,state)=>asService(d2,tx=>rpc(tx,'save_progress_server',{uid,sid,expected_revision:rev,new_state:state}));
 const s={...emptyState(),lesson:{L01:{started:true,first:{0:false,1:true},records:{'0':{revealed:true},'0:alt':{revealed:true},'1':{revealed:false}}}},drafts:{'L01:task':{code:'',runs:{pass:1,wrong:2,compile:3,diag:{undeclared:2,syntax:1,'visit-evil-example':9}}}},done:{'L01:task':{date:'2026-12-01',mode:'browser-verified tests'}}};
 assert.equal((await save2(ids.a,ids.sa,0,s)).ok,true);
 const all=async()=>({q:(await asService(d2,tx=>rpc(tx,'admin_question_stats'))).filter(x=>x.lesson==='L01'),a:(await asService(d2,tx=>rpc(tx,'admin_activity_stats'))).find(x=>x.activity==='L01:task'),d:await asService(d2,tx=>rpc(tx,'admin_diagnostic_stats')),l:(await asService(d2,tx=>rpc(tx,'admin_learning'))).find(x=>x.lesson==='L01')});
 let r=await all();
 assert.deepEqual([r.q,r.a,r.d,r.l],[[],undefined,{},undefined],'one student: nothing per question, activity, category or lesson (006: lesson rows too)');
 const o=await asService(d2,tx=>rpc(tx,'admin_overview'));assert.equal(o.students,4);assert.equal(o.dau,1);assert.equal(o.weekly.length,12);
 // Four more eligible students save the same progress.
 for(let i=1;i<=4;i++){const uid=`00000000-0000-4000-8000-0000000001${String(i).padStart(2,'0')}`,sid=`10000000-0000-4000-8000-0000000001${String(i).padStart(2,'0')}`,email=`s${i}.student2026@vitstudent.ac.in`;
  await d2.query(`insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),$3)`,[uid,email,{provider:'google',providers:['google']}]);
  await d2.query(`insert into auth.identities(user_id,provider,provider_id,identity_data) values($1,'google',$2,$3)`,[uid,'g-'+uid,{email,email_verified:true,sub:'g-'+uid}]);
  await d2.query(`insert into auth.sessions(id,user_id) values($1,$2)`,[sid,uid]);
  assert.equal((await save2(uid,sid,0,s)).ok,true);}
 r=await all();
 assert.deepEqual(r.q,[{lesson:'L01',question:0,n:5,firstWrong:5,revealed:5},{lesson:'L01',question:1,n:5,firstWrong:0,revealed:0}],'reveal counted once per student');
 assert.deepEqual(r.a,{activity:'L01:task',learners:5,completed:5,pass_runs:5,wrong_runs:10,compile_errors:15,link_errors:0,runtime_errors:0,timeouts:0});
 assert.deepEqual(r.d,{undeclared:{total:10,students:5},syntax:{total:5,students:5}},'only known compiler-error categories');
 assert.equal(r.l.first_incorrect,5);
 const st=(await asService(d2,tx=>rpc(tx,'admin_students'))).find(x=>x.id===ids.a);
 assert.match(String(st.registered),/^\d{4}-\d{2}-\d{2}$/);assert.match(String(st.lastActivity),/^\d{4}-\d{2}-\d{2}$/,'dates, not timestamps');
 await d2.close();
});

test('application-session revocation and suspension are enforced at the database',async()=>{
 await asService(db,tx=>rpc(tx,'revoke_app_session',{uid:ids.a,sid:ids.sa}));
 assert.equal(await eligible(A),false);assert.equal(await status(A),'session');assert.equal(await eligible(A2),true,'other session unaffected');
 await fails(save(ids.a,ids.sa,99,emptyState()),/Not eligible/);
 await fails(asService(db,tx=>rpc(tx,'revoke_app_session',{uid:ids.a,sid:ids.sb})),/Unknown session/,'cannot revoke another user\'s session through own uid');
 await asService(db,tx=>rpc(tx,'admin_set_status',{actor_id:ids.admin,target_id:ids.b,blocked:true}));
 assert.equal(await eligible(B),false);assert.equal(await status(B),'suspended');
 assert.equal((await asUser(db,B,tx=>tx.query('select count(*)::int n from public.student_progress'))).rows[0].n,0,'suspended owner loses read access');
 await asService(db,tx=>rpc(tx,'admin_set_status',{actor_id:ids.admin,target_id:ids.b,blocked:false}));
 assert.equal(await eligible(B),true);
 await fails(asService(db,tx=>rpc(tx,'admin_set_status',{actor_id:ids.admin,target_id:ids.admin,blocked:true})),/Cannot suspend/);
 assert.equal(await asService(db,tx=>rpc(tx,'admin_revoke_user_sessions',{actor_id:ids.admin,target_id:ids.b})),1);
 assert.equal(await eligible(B),false);
});

test('maintenance and private beta gate everyone except the operator',async()=>{
 await asService(db,tx=>rpc(tx,'admin_update_controls',{actor_id:ids.admin,maint:true,registration:true,beta:false,emails:[]}));
 assert.equal(await eligible(A2),false);assert.equal(await status(A2),'maintenance');assert.equal(await eligible(ADMIN),true);
 await asService(db,tx=>rpc(tx,'admin_update_controls',{actor_id:ids.admin,maint:false,registration:true,beta:true,emails:['beta@vitstudent.ac.in']}));
 assert.equal(await status(A2),'beta');
 await asService(db,tx=>rpc(tx,'admin_update_controls',{actor_id:ids.admin,maint:false,registration:true,beta:false,emails:[]}));
 assert.equal(await status(A2),'ok');
 await fails(asService(db,tx=>rpc(tx,'admin_update_controls',{actor_id:ids.admin,maint:false,registration:true,beta:true,emails:['x@gmail.com']})),/Invalid controls/);
});

test('signup hook admits only Google identities on the exact domain while registration is open',async()=>{
 const hook=(email,provider='google')=>as(db,'supabase_auth_admin',null,tx=>rpc(tx,'hook_vit_google',{event:{user:{email,app_metadata:{provider}}}}));
 assert.deepEqual(await hook('new.student@vitstudent.ac.in'),{});
 assert.deepEqual(await hook('NEW@VITSTUDENT.AC.IN'),{});
 for(const email of ['x@gmail.com','x@mail.vitstudent.ac.in','x@vitstudent.ac.in.evil.com','x@vitstudentac.in','x@vitstudent.ac.in ',' @vitstudent.ac.in',''])assert.equal((await hook(email)).error.message,'VIT mail required.',email);
 assert.equal((await hook('x@vitstudent.ac.in','email')).error.http_code,403);
 await asService(db,tx=>rpc(tx,'admin_update_controls',{actor_id:ids.admin,maint:false,registration:false,beta:false,emails:[]}));
 assert.equal((await hook('late@vitstudent.ac.in')).error.message,'Registration is currently closed.');
 await asService(db,tx=>rpc(tx,'admin_update_controls',{actor_id:ids.admin,maint:false,registration:true,beta:false,emails:[]}));
 await fails(asUser(db,A2,tx=>rpc(tx,'hook_vit_google',{event:{}})),/permission denied/);
});

test('study-data reset keeps the revision fence and bumps epoch',async()=>{
 const before=(await db.query(`select revision,epoch from public.student_progress where user_id=$1`,[ids.a])).rows[0];
 await fails(asService(db,tx=>rpc(tx,'clear_progress_server',{uid:ids.a,sid:ids.sa,expected_revision:before.revision})),/Not eligible/,'revoked session cannot reset');
 assert.equal(await asService(db,tx=>rpc(tx,'clear_progress_server',{uid:ids.a,sid:ids.sa2,expected_revision:before.revision-1})),false,'stale revision');
 assert.equal(await asService(db,tx=>rpc(tx,'clear_progress_server',{uid:ids.a,sid:ids.sa2,expected_revision:before.revision})),true);
 const after=(await db.query(`select revision,epoch,state from public.student_progress where user_id=$1`,[ids.a])).rows[0];
 assert.equal(after.revision,before.revision+1);assert.equal(after.epoch,before.epoch+1);assert.deepEqual(after.state.lesson,{});
 assert.equal((await save(ids.a,ids.sa2,0,{...emptyState(),done:{'L01:lesson':{date:'2026-12-01',mode:'x'}}})).ok,false,'stale revision-zero writer cannot resurrect');
 assert.equal((await save(ids.a,ids.sa2,before.revision,emptyState())).ok,false,'pre-reset revision cannot resurrect');
});

test('issue reports: own access only, validation, rate limit and admin response',async()=>{
 const submit=(c,cat='Compiler problem',content='L01:task',details='Output differs',ctx='')=>asUser(db,c,tx=>rpc(tx,'submit_issue_report',{category:cat,content,details,context:ctx}));
 const id=await submit(A2);assert.ok(Number(id)>0);
 await fails(submit(A2,'Spam'),/check constraint|Invalid/);
 await fails(submit(A2,'Compiler problem','L01',' '),/Invalid report/);
 await fails(submit(A2,'Compiler problem','L01','x','y'.repeat(601)),/Invalid report/);
 // Direct PostgREST calls get the same content and context rules the server applies.
 await fails(submit(A2,'Compiler problem','<img src=x onerror=alert(1)>'),/Invalid report/);
 await fails(submit(A2,'Compiler problem','L01','x','app=1\n<script>'),/Invalid report/);
 await fails(asUser(db,A2,tx=>rpc(tx,'report_student_issue',{content:'L01',details:''})),/permission denied/,'V6.3 report RPC closed to students');
 assert.equal((await asUser(db,claims(ids.admin,ids.sadmin),tx=>rpc(tx,'own_issue_reports'))).length,0,'another student sees none of A\'s reports');
 await asService(db,tx=>rpc(tx,'admin_update_report',{actor_id:ids.admin,report_id:id,new_status:'resolved',new_response:'Fixed expected output.'}));
 const mine=await asUser(db,A2,tx=>rpc(tx,'own_issue_reports'));
 assert.equal(mine[0].response,'Fixed expected output.');assert.equal(mine[0].status,'resolved');
 for(let i=0;i<9;i++)await submit(A2);
 await fails(submit(A2),/Report limit/);
 await fails(asService(db,tx=>rpc(tx,'admin_update_report',{actor_id:ids.admin,report_id:999999,new_status:'resolved',new_response:''})),/Unknown report/);
});

test('progress save budget: 400 saves per window per account',async()=>{
 await db.query(`insert into private.save_budget values($1,now(),399) on conflict(user_id) do update set saves=399,window_start=now()`,[ids.b]);
 const rev=Number((await db.query(`select revision from public.student_progress where user_id=$1`,[ids.b])).rows[0]?.revision??0);
 await db.query(`delete from private.revoked_app_sessions where user_id=$1`,[ids.b]);
 assert.equal((await save(ids.b,ids.sb,rev,emptyState())).ok,true,'400th save allowed');
 await fails(save(ids.b,ids.sb,rev+1,emptyState()),/Save rate limit/);
 assert.equal((await db.query(`select saves from private.save_budget where user_id=$1`,[ids.b])).rows[0].saves,400,'rejected attempt rolled back');
 await db.query(`update private.save_budget set window_start=now()-interval '11 minutes' where user_id=$1`,[ids.b]);
 assert.equal((await save(ids.b,ids.sb,rev+1,emptyState())).ok,true,'new window');
});

test('admin password attempt slots: five per window, then refused',async()=>{
 const results=[];for(let i=0;i<7;i++)results.push(await asService(db,tx=>rpc(tx,'admin_rate_slot',{uid:ids.admin})));
 assert.deepEqual(results,[true,true,true,true,true,false,false]);
});

test('account deletion cascades private data and detaches reports',async()=>{
 await db.query('delete from auth.users where id=$1',[ids.a]);
 for(const t of ['public.student_progress','private.activity_days','private.revoked_app_sessions'])assert.equal((await db.query(`select count(*)::int n from ${t} where user_id=$1`,[ids.a])).rows[0].n,0,t);
 assert.ok((await db.query(`select count(*)::int n from public.issue_reports where user_id is null`)).rows[0].n>=10);
});

test('staging assertion script fails loudly when an invariant is broken',async()=>{
 const sql=readFileSync(new URL('./staging-rls.sql',import.meta.url),'utf8');
 const fresh=await createDb();await seed(fresh);
 await fresh.query(`select public.save_progress_server($1,$2,0,$3)`,[ids.b,ids.sb,emptyState()]);await fresh.query(`select public.save_progress_server($1,$2,0,$3)`,[ids.admin,ids.sadmin,emptyState()]);
 const fill=s=>s.replaceAll('REPLACE_A_UUID',ids.b).replaceAll('REPLACE_A_SESSION_UUID',ids.sb).replaceAll('REPLACE_B_UUID',ids.admin).replaceAll('REPLACE_B_SESSION_UUID',ids.sadmin);
 await fresh.exec(fill(sql));
 await fresh.exec('grant usage on schema private to authenticated');
 await fails(fresh.exec(fill(sql)),/STAGING ASSERTION FAILED/);
});

test('activity dates older than 400 days disappear for every account, not only the one saving',async()=>{
 const d2=await createDb();await seed(d2);
 await d2.query(`insert into private.activity_days(user_id,day) values($1,(now() at time zone 'utc')::date-401),($1,(now() at time zone 'utc')::date-399)`,[ids.b]);
 const r=await asService(d2,tx=>rpc(tx,'save_progress_server',{uid:ids.a,sid:ids.sa,expected_revision:0,new_state:emptyState()}));assert.equal(r.ok,true);
 const left=(await d2.query(`select ((now() at time zone 'utc')::date-day) as age from private.activity_days where user_id=$1 order by day`,[ids.b])).rows.map(x=>x.age);
 assert.deepEqual(left,[399],'B never saved again, yet its 401-day-old date is gone');
 await d2.close();
});


test('signup hook staging script passes on the migrated schema and fails loudly when the hook is exposed',async()=>{
 const sql=readFileSync(new URL('./staging-hook.sql',import.meta.url),'utf8');
 const fresh=await createDb();await seed(fresh);
 await fresh.exec(sql);
 const before=(await fresh.query(`select to_jsonb(c) c from private.platform_controls c`)).rows[0].c;
 await fresh.exec(sql);assert.deepEqual((await fresh.query(`select to_jsonb(c) c from private.platform_controls c`)).rows[0].c,before,'script rolls back its control changes');
 await fresh.exec('grant execute on function public.hook_vit_google(jsonb) to anon');
 await fails(fresh.exec(sql),/STAGING ASSERTION FAILED: anon or authenticated/);await fresh.exec('rollback');
 await fresh.exec('revoke execute on function public.hook_vit_google(jsonb) from anon');
 await fresh.exec(`create or replace function public.hook_vit_google(event jsonb) returns jsonb language sql security definer set search_path='' as $$ select '{}'::jsonb $$`);
 await fails(fresh.exec(sql),/STAGING ASSERTION FAILED: non-VIT address/);await fresh.exec('rollback');
});
