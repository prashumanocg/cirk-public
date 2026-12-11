// tests/restore-check.mjs on a synthetic backup: an allowlisted and a non-allowlisted account.
// Restoration must pass for both; current access is reported separately and never loosened.
import test from 'node:test';import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';import {writeFileSync,mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {createDb,seed,ids,asService,rpc,emptyState} from './db/harness.mjs';

const script=new URL('./restore-check.mjs',import.meta.url).pathname;
async function backup(){
 const db=await createDb();await seed(db);
 for(const [uid,sid] of [[ids.a,ids.sa],[ids.b,ids.sb]])assert.equal((await asService(db,tx=>rpc(tx,'save_progress_server',{uid,sid,expected_revision:0,new_state:{...emptyState(),xp:uid===ids.a?5:0}}))).ok,true);
 await db.query(`update private.platform_controls set beta_only=true,beta_emails=$1`,[['alpha.student2026@vitstudent.ac.in']]);
 const r=(await db.query(readFileSync(new URL('../scripts/backup.sql',import.meta.url),'utf8'))).rows[0];
 const users=(await db.query(`select id,email from auth.users where id=any($1)`,[[ids.a,ids.b]])).rows;
 await db.close();return {md5_all:r.md5_all,md5_progress:r.md5_progress,j:r.j,users};
}
const run=b=>{const dir=mkdtempSync(join(tmpdir(),'cirk-restore-'));const f=join(dir,'b.json');writeFileSync(f,JSON.stringify(b));const p=spawnSync(process.execPath,[script,f],{encoding:'utf8'});rmSync(dir,{recursive:true});return p;};

test('a retained account outside the allowlist restores, is reported as not eligible, and stays refused',async()=>{
 const b=await backup();const p=run(b);
 assert.equal(p.status,0,p.stdout+p.stderr);
 assert.match(p.stdout,/PASS owner not currently eligible \(beta\) is refused by RLS/);
 assert.match(p.stdout,/PASS eligible owner reads own restored progress/);
 assert.match(p.stdout,/INFO account with revision 1: current access beta/);
 // Tampered data must still fail: restoration is checked, not assumed.
 b.j.student_progress[0].revision+=1;const bad=run(b);
 assert.equal(bad.status,1);assert.match(bad.stdout,/FAIL restored data matches the live checksum/);
});
