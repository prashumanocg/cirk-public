// Restore test for a logical backup made with scripts/backup.sql.
// Usage: node tests/restore-check.mjs /path/to/backup.json
// Builds a fresh, isolated PostgreSQL (PGlite) from the real migrations, loads the
// backup, checks the restored data byte-for-byte against the checksum taken on the
// live database, then checks ownership and RLS on the restored rows.
// Test-only: the backup holds personal data, so it is read from outside the repo and nothing is written.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createDb,asUser,claims,fails,rpc} from './db/harness.mjs';
import {validateProgress} from '../server/progress-schema.mjs';

const file=process.argv[2];
if(!file){console.error('Usage: node tests/restore-check.mjs backup.json');process.exit(2);}
const backup=JSON.parse(readFileSync(file,'utf8'));
const j=backup.j;
const ids=JSON.parse(readFileSync(new URL('../src/ids.json',import.meta.url),'utf8'));
const results=[];
const check=async(name,fn)=>{try{await fn();results.push(['PASS',name]);}catch(e){results.push(['FAIL',name+': '+e.message]);}};

const db=await createDb();
const users=backup.users||[...new Set(j.student_progress.map(r=>r.user_id))].map((id,i)=>({id,email:`restored${i}@vitstudent.ac.in`}));
const session=new Map(users.map((u,i)=>[u.id,`20000000-0000-4000-8000-${String(i).padStart(12,'0')}`]));

// Auth is not in the logical backup: recreate each account with the same UUID, as a full project restore would.
for(const u of users){
 await db.query(`insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),$3)`,[u.id,u.email,{provider:'google',providers:['google']}]);
 await db.query(`insert into auth.identities(user_id,provider,provider_id,identity_data) values($1,'google',$2,$3)`,[u.id,'g-'+u.id,{email:u.email,email_verified:true,sub:'g-'+u.id}]);
 await db.query(`insert into auth.sessions(id,user_id) values($1,$2)`,[session.get(u.id),u.id]);
}
// A second, unrelated account for isolation checks.
const other='30000000-0000-4000-8000-000000000001',otherSid='30000000-0000-4000-8000-000000000002';
await db.query(`insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,'other.restore@vitstudent.ac.in',now(),$2)`,[other,{provider:'google',providers:['google']}]);
await db.query(`insert into auth.identities(user_id,provider,provider_id,identity_data) values($1,'google','g-other',$2)`,[other,{email:'other.restore@vitstudent.ac.in',email_verified:true,sub:'g-other'}]);
await db.query(`insert into auth.sessions(id,user_id) values($1,$2)`,[otherSid,other]);

// Restore with triggers off, as pg_restore does, so stored revisions and timestamps are kept exactly.
await db.exec(`set session_replication_role=replica`);
for(const r of j.student_progress)await db.query(`insert into public.student_progress(user_id,revision,state,updated_at,epoch) values($1,$2,$3,$4,$5)`,[r.user_id,r.revision,r.state,r.updated_at,r.epoch]);
for(const r of j.activity_days)await db.query(`insert into private.activity_days(user_id,day) values($1,$2)`,[r.user_id,r.day]);
for(const r of j.admin_audit)await db.query(`insert into private.admin_audit(id,actor,action,target,created_at) overriding system value values($1,$2,$3,$4,$5)`,[r.id,r.actor,r.action,r.target,r.created_at]);
for(const r of j.platform_controls)await db.query(`update private.platform_controls set beta_only=$1,beta_emails=$2,maintenance=$3,operator_id=$4,registration_open=$5 where id`,[r.beta_only,r.beta_emails,r.maintenance,r.operator_id,r.registration_open]);
await db.exec(`delete from private.schema_migrations`);
for(const r of j.schema_migrations)await db.query(`insert into private.schema_migrations(version,applied_at,note) values($1,$2,$3)`,[r.version,r.applied_at,r.note]);
await db.exec(`set session_replication_role=origin`);
await db.exec(`select setval(pg_get_serial_sequence('private.admin_audit','id'),greatest((select max(id) from private.admin_audit),1))`);

const BACKUP_SQL=readFileSync(new URL('../scripts/backup.sql',import.meta.url),'utf8');
await check('restored data matches the live checksum (md5_all)',async()=>{
 const r=(await db.query(BACKUP_SQL)).rows[0];
 assert.equal(r.md5_progress,backup.md5_progress,'progress checksum differs');
 assert.equal(r.md5_all,backup.md5_all,'full checksum differs');
});
await check('row counts match',async()=>{
 for(const [t,q] of [['student_progress','public.student_progress'],['activity_days','private.activity_days'],['admin_audit','private.admin_audit'],['schema_migrations','private.schema_migrations']])
  assert.equal((await db.query(`select count(*)::int n from ${q}`)).rows[0].n,j[t].length,t);
});
await check('every restored progress state passes the server validator',async()=>{
 for(const r of j.student_progress)assert.ok(validateProgress(r.state,ids),r.user_id);
});
// Two separate questions: is the data back (always required), and may this account use it now
// (depends on the restored allowlist, maintenance and suspension, exactly as on the live project).
const access=[];
for(const u of users.filter(u=>j.student_progress.some(r=>r.user_id===u.id))){
 const want=j.student_progress.find(r=>r.user_id===u.id);
 await check(`restored row present (revision ${want.revision}, state identical)`,async()=>{
  const r=(await db.query(`select revision,state from public.student_progress where user_id=$1`,[u.id])).rows;
  assert.equal(r.length,1);assert.equal(Number(r[0].revision),want.revision);assert.deepEqual(r[0].state,want.state);
 });
 const status=await asUser(db,claims(u.id,session.get(u.id)),tx=>rpc(tx,'student_access_status'));
 access.push([want.revision,status]);
 if(status==='ok')await check(`eligible owner reads own restored progress (revision ${want.revision})`,async()=>{
  const rows=await asUser(db,claims(u.id,session.get(u.id)),tx=>tx.query(`select revision from public.student_progress`).then(r=>r.rows));
  assert.deepEqual(rows.map(r=>Number(r.revision)),[want.revision]);
 });
 else await check(`owner not currently eligible (${status}) is refused by RLS, as on the live project`,async()=>{
  const rows=await asUser(db,claims(u.id,session.get(u.id)),tx=>tx.query(`select revision from public.student_progress`).then(r=>r.rows));
  assert.deepEqual(rows,[]);
 });
 await check('another account sees none of it',async()=>{
  const rows=await asUser(db,claims(other,otherSid),tx=>tx.query(`select user_id from public.student_progress`).then(r=>r.rows));
  assert.equal(rows.length,0);
 });
 await check('another account cannot overwrite it',async()=>{
  await fails(asUser(db,claims(other,otherSid),tx=>tx.query(`update public.student_progress set revision=revision+1 where user_id=$1 returning 1`,[u.id]).then(r=>{if(r.rows.length)throw Error('updated');})));
 });
 await check('anonymous role cannot read it',async()=>{
  await fails(db.transaction(async tx=>{await tx.exec('set local role anon');await tx.query('select 1 from public.student_progress');}));
 });
}
await db.close();
for(const [s,n] of results)console.log(s,n);
for(const [rev,st] of access)console.log('INFO',`account with revision ${rev}: current access ${st}${st==='ok'?'':' (data restored; access follows the restored platform controls)'}`);
const failed=results.filter(r=>r[0]!=='PASS').length;
console.log(`${results.length-failed}/${results.length} restore checks passed`);
process.exit(failed?1:0);
