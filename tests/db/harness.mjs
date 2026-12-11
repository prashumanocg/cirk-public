// Real PostgreSQL (PGlite) with the Supabase stand-in from supabase-shim.sql.
// Test-only. Nothing here is imported by the application.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync,readdirSync} from 'node:fs';

const root=new URL('../../',import.meta.url);
export const migrations=readdirSync(new URL('supabase/migrations/',root)).filter(f=>/^\d{3}_.*\.sql$/.test(f)).sort();

export async function createDb({upTo=Infinity}={}){
 const db=new PGlite();
 await db.exec(readFileSync(new URL('tests/db/supabase-shim.sql',root),'utf8'));
 for(const f of migrations){if(Number(f.slice(0,3))>upTo)break;await db.exec(readFileSync(new URL('supabase/migrations/'+f,root),'utf8'));}
 return db;
}

export const ids={
 a:'00000000-0000-4000-8000-00000000000a',b:'00000000-0000-4000-8000-00000000000b',admin:'00000000-0000-4000-8000-0000000000ad',
 external:'00000000-0000-4000-8000-0000000000e0',unverified:'00000000-0000-4000-8000-0000000000e1',sub:'00000000-0000-4000-8000-0000000000e2',
 sa:'10000000-0000-4000-8000-00000000000a',sa2:'10000000-0000-4000-8000-0000000000a2',sb:'10000000-0000-4000-8000-00000000000b',sadmin:'10000000-0000-4000-8000-0000000000ad',
 sext:'10000000-0000-4000-8000-0000000000e0',sunv:'10000000-0000-4000-8000-0000000000e1',ssub:'10000000-0000-4000-8000-0000000000e2'
};

// Synthetic identities only. Shapes follow what Supabase Auth stores for Google sign-in.
export async function seed(db){
 const user=async(id,email,{verified=true,provider='google',session,identityEmail=email}={})=>{
  await db.query(`insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,$3,$4)`,[id,email,verified?new Date().toISOString():null,{provider,providers:[provider]}]);
  await db.query(`insert into auth.identities(user_id,provider,provider_id,identity_data) values($1,$2,$3,$4)`,[id,provider,'g-'+id,{email:identityEmail,email_verified:verified,sub:'g-'+id}]);
  if(session)await db.query(`insert into auth.sessions(id,user_id) values($1,$2)`,[session,id]);
 };
 await user(ids.a,'alpha.student2026@vitstudent.ac.in',{session:ids.sa});
 await db.query(`insert into auth.sessions(id,user_id) values($1,$2)`,[ids.sa2,ids.a]);
 await user(ids.b,'Beta@VITstudent.ac.in',{session:ids.sb});
 await user(ids.admin,'operator@vitstudent.ac.in',{session:ids.sadmin});
 await user(ids.external,'someone@gmail.com',{session:ids.sext});
 await user(ids.unverified,'unverified@vitstudent.ac.in',{verified:false,session:ids.sunv});
 await user(ids.sub,'x@mail.vitstudent.ac.in',{session:ids.ssub});
}

export const claims=(sub,sid,extra={})=>({sub,role:'authenticated',session_id:sid,aal:'aal1',amr:[{method:'oauth',timestamp:Math.floor(Date.now()/1000)}],...extra});

// Runs fn inside a transaction as a PostgREST-style role with request claims.
export async function as(db,role,claim,fn){
 return db.transaction(async tx=>{
  await tx.query(`select set_config('request.jwt.claims',$1,true)`,[claim?JSON.stringify(claim):'']);
  await tx.exec(`set local role ${role}`);
  return fn(tx);
 });
}
export const asUser=(db,claim,fn)=>as(db,'authenticated',claim,fn);
export const asService=(db,fn)=>as(db,'service_role',{role:'service_role'},fn);
export const rpc=async(tx,name,args={})=>{const keys=Object.keys(args);const r=await tx.query(`select public.${name}(${keys.map((k,i)=>`${k}=>$${i+1}`).join(',')}) as v`,keys.map(k=>args[k]));return r.rows[0].v;};
export async function fails(promise,pattern){try{await promise;}catch(e){if(pattern&&!pattern.test(e.message))throw Error(`Wrong error: ${e.message}`);return e.message;}throw Error('Expected the database to reject this operation');}

export const emptyState=()=>({version:10,lesson:{},done:{},drafts:{},mistakes:{},days:{},prefs:{},ui:{},reviews:{},maintenance:{}});
