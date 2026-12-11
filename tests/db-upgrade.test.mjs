// Upgrade path: a real V6.4 database (migrations 001-003) holding V6.4-era data, then
// 004 applied on top, twice. Every hosted deployment takes this path, not a fresh install.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {createDb,seed,ids,claims,asUser,asService,rpc,emptyState,migrations} from './db/harness.mjs';

test('migrations 004 and later apply over a populated V6.4 database, keeps its data and can be re-run',async()=>{
 const db=await createDb({upTo:3});await seed(db);
 const before=await db.query(`select to_regclass('private.activity_days') as t`);assert.equal(before.rows[0].t,null,'starting from the V6.4 schema');
 // V6.4 data: a normal row, a row the V6.5 validator would now refuse, a report, a revoked session.
 const goodState={...emptyState(),done:{'L01:lesson':{date:'2026-11-30',mode:'manual'}},ui:{notes:{'L01:core':'private'}}};
 const oldShape={...emptyState(),ui:{manual:['L01']},drafts:{'L01:task':{code:'int main(void){}',runs:[1]}}};
 await db.query(`insert into public.student_progress(user_id,revision,state) values($1,5,$2),($3,2,$4)`,[ids.a,goodState,ids.b,oldShape]);
 await db.query(`insert into public.issue_reports(user_id,content_id,description,status) values($1,'L01','typo in example','investigating')`,[ids.a]);
 await db.query(`insert into private.revoked_app_sessions(session_id,user_id) values($1,$2)`,[ids.sa2,ids.a]);
 await db.query(`insert into private.account_status(user_id,suspended) values($1,true)`,[ids.b]);

 // Everything after 003, in order, twice (a re-run must be harmless).
 const later=migrations.filter(f=>Number(f.slice(0,3))>3);assert.ok(later.length>=2,later.join());
 for(let i=0;i<2;i++)for(const f of later)await db.exec(readFileSync(new URL('../supabase/migrations/'+f,import.meta.url),'utf8'));

 const rows=(await db.query(`select user_id,revision,epoch,state from public.student_progress order by user_id`)).rows;
 assert.deepEqual(rows.map(r=>[r.user_id,Number(r.revision),r.epoch]),[[ids.a,5,0],[ids.b,2,0]],'revisions kept, epoch starts at 0');
 assert.deepEqual(rows[0].state,goodState,'progress untouched');
 const report=(await db.query(`select category,status,response,context from public.issue_reports`)).rows[0];
 assert.deepEqual(report,{category:'General feedback',status:'investigating',response:'',context:''});
 const applied=(await db.query(`select version from private.schema_migrations order by version`)).rows.map(r=>r.version);
 for(const v of ['004_v65_integrity','005_v65_review_fixes','006_aggregate_suppression'])assert.equal(applied.filter(x=>x===v).length,1,v+' recorded once: '+applied.join(','));

 // V6.4 security state still holds after the upgrade.
 assert.equal(await asUser(db,claims(ids.a,ids.sa2),tx=>rpc(tx,'student_eligible')),false,'revoked session stays revoked');
 assert.equal(await asUser(db,claims(ids.b,ids.sb),tx=>rpc(tx,'student_eligible')),false,'suspension survives');
 assert.equal((await asUser(db,claims(ids.b,ids.sb),tx=>rpc(tx,'student_access_status'))),'suspended');
 // Saves continue from the existing revision; admin views cope with the pre-V6.5 row.
 const saved=await asService(db,tx=>rpc(tx,'save_progress_server',{uid:ids.a,sid:ids.sa,expected_revision:5,new_state:{...goodState,xp:10}}));
 assert.equal(Number(saved.revision??saved),6);
 for(const f of ['admin_students','admin_learning','admin_question_stats','admin_activity_stats','admin_diagnostic_stats','admin_overview','admin_release'])await asService(db,tx=>rpc(tx,f));
 assert.equal((await asService(db,tx=>rpc(tx,'admin_overview'))).dau,1,'the post-upgrade save counts as today’s activity');
});
