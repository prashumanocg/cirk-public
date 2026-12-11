// Local stand-in for the parts of Supabase the C Studio server uses, backed by real
// PostgreSQL (PGlite) running the real migrations. TEST-ONLY: nothing in server/, src/
// or public/ imports this, and scripts/check-release.mjs fails the release if they do.
//
// Fidelity notes (what this does NOT prove about hosted Supabase):
// - GoTrue: Google sign-in is reduced to "the test picks who signs in". PKCE (S256) is
//   checked, the before-user-created hook is called like GoTrue calls it, sessions are
//   rows in auth.sessions, and logout deletes the session. JWTs are opaque strings
//   that only this emulator accepts; signatures are not modelled.
// - PostgREST: RPC calls run as anon/authenticated/service_role with request.jwt.claims
//   set, so grants, RLS and SECURITY DEFINER behave as in PostgreSQL. Table reads
//   support only the select/eq/order/limit forms the server sends.
import {createHash,randomUUID} from 'node:crypto';
import {createDb,as} from '../db/harness.mjs';

export const PUBLISHABLE='sb_publishable_e2e',SECRET='sb_secret_e2e',SUPABASE_URL='https://supabase.e2e.test';
const TABLES={student_progress:'public.student_progress',announcements:'public.announcements',issue_reports:'public.issue_reports'};
const ident=x=>{if(!/^[a-z_]{1,40}$/.test(x))throw Error('bad identifier '+x);return x;};

export async function createEmulator(){
 const db=await createDb();
 const tokens=new Map(),refreshTokens=new Map(),codes=new Map();
 let next=null;
 const reply=(status,v)=>new Response(v===undefined?null:JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
 const pgError=e=>{const code=e.code||'';const status=code==='42501'||/permission denied/.test(e.message)?403:code==='P0001'||code==='22023'||code.startsWith('22')||code.startsWith('23')?400:500;return reply(status,{code,message:e.message});};

 async function userJson(id){
  const u=(await db.query(`select id,email,email_confirmed_at,raw_app_meta_data from auth.users where id=$1`,[id])).rows[0];if(!u)return null;
  const ids=(await db.query(`select provider,identity_data from auth.identities where user_id=$1`,[id])).rows;
  return {id:u.id,email:u.email,email_confirmed_at:u.email_confirmed_at,app_metadata:u.raw_app_meta_data,identities:ids.map(i=>({provider:i.provider,identity_data:i.identity_data}))};
 }
 async function signInUser({email,provider='google',verified=true}){
  const found=(await db.query(`select id from auth.users where lower(email)=lower($1)`,[email])).rows[0];if(found)return {id:found.id};
  const hook=(await as(db,'supabase_auth_admin',null,tx=>tx.query(`select public.hook_vit_google($1::jsonb) as v`,[{user:{email,app_metadata:{provider}}}]))).rows[0].v;
  if(hook?.error)return {error:hook.error.message};
  const id=randomUUID();
  await db.query(`insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,$3,$4)`,[id,email,verified?new Date().toISOString():null,{provider,providers:[provider]}]);
  await db.query(`insert into auth.identities(user_id,provider,provider_id,identity_data) values($1,$2,$3,$4)`,[id,provider,'p-'+id,{email,email_verified:verified,sub:'p-'+id}]);
  return {id};
 }
 async function issue(id,sid){
  const now=Math.floor(Date.now()/1000),user=await userJson(id);
  const claims={sub:id,session_id:sid,role:'authenticated',email:user.email,aal:'aal1',iat:now,exp:now+3600,amr:[{method:'oauth',timestamp:now}]};
  const access='e2e.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.'+randomUUID();tokens.set(access,claims);
  const refresh=randomUUID();refreshTokens.set(refresh,{id,sid});
  return {access_token:access,refresh_token:refresh,token_type:'bearer',expires_in:3600,user};
 }
 const sessionExists=async sid=>(await db.query(`select 1 from auth.sessions where id=$1`,[sid])).rows.length>0;

 // Browser side of the OAuth redirect: returns where the provider would send the browser.
 async function authorize(url,appOrigin){
  const u=new URL(url),back=new URL(u.searchParams.get('redirect_to'));
  if(back.origin!==appOrigin)return appOrigin+'/?error=oauth';
  if(!next){back.searchParams.set('error','access_denied');return back.href;}
  const who=next;next=null;const r=await signInUser(who);
  if(r.error){back.searchParams.set('error','access_denied');back.searchParams.set('error_description',r.error);return back.href;}
  const code=randomUUID();codes.set(code,{id:r.id,challenge:u.searchParams.get('code_challenge'),method:u.searchParams.get('code_challenge_method')});
  back.searchParams.set('code',code);return back.href;
 }

 async function transport(url,opts){
  const u=new URL(url),h=opts.headers||{},bearer=String(h.Authorization||'').replace(/^Bearer /,'');const body=opts.body?JSON.parse(opts.body):undefined;const method=opts.method||'GET';
  if(u.origin!==SUPABASE_URL)throw Error('emulator: unexpected host '+u.origin);
  // Platform gateway rules for sb_ keys: apikey picks the role; Authorization is a user JWT, absent, or exactly the apikey (then rejected as not a JWT).
  if(h.apikey!==PUBLISHABLE&&h.apikey!==SECRET)return reply(401,{message:'Invalid API key'});
  if(bearer.startsWith('sb_'))return reply(401,{message:bearer===h.apikey?'Invalid JWT':'Invalid API key in Authorization'});
  const service=h.apikey===SECRET&&!bearer,claims=tokens.get(bearer);
  try{
   if(u.pathname==='/auth/v1/user'){if(!claims||!(await sessionExists(claims.session_id)))return reply(401,{message:'invalid JWT'});return reply(200,await userJson(claims.sub));}
   if(u.pathname==='/auth/v1/token'&&u.searchParams.get('grant_type')==='pkce'){const c=codes.get(body?.auth_code);codes.delete(body?.auth_code);
    if(!c||c.method!=='s256'||createHash('sha256').update(String(body.code_verifier)).digest('base64url')!==c.challenge)return reply(400,{message:'invalid flow state'});
    const sid=randomUUID();await db.query(`insert into auth.sessions(id,user_id) values($1,$2)`,[sid,c.id]);return reply(200,await issue(c.id,sid));}
   if(u.pathname==='/auth/v1/token'&&u.searchParams.get('grant_type')==='refresh_token'){const r=refreshTokens.get(body?.refresh_token);refreshTokens.delete(body?.refresh_token);if(!r||!(await sessionExists(r.sid)))return reply(400,{message:'Invalid Refresh Token'});return reply(200,await issue(r.id,r.sid));}
   if(u.pathname==='/auth/v1/logout'){if(claims){await db.query(`delete from auth.sessions where id=$1`,[claims.session_id]);tokens.delete(bearer);}return reply(204);}
   const admin=/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/.exec(u.pathname);
   if(admin&&method==='DELETE'){if(!service)return reply(403,{message:'not admin'});await db.query(`delete from auth.users where id=$1`,[admin[1]]);return reply(200,{});}
   const role=service?'service_role':claims?'authenticated':'anon',claim=service?{role:'service_role'}:claims||null;
   const fn=/^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(u.pathname);
   if(fn&&method==='POST'){const keys=Object.keys(body||{}).map(ident);
    const r=await as(db,role,claim,tx=>tx.query(`select public.${ident(fn[1])}(${keys.map((k,i)=>`${k}=>$${i+1}`).join(',')}) as v`,keys.map(k=>body[k])));return reply(200,r.rows[0].v);}
   const table=/^\/rest\/v1\/([a-z_]+)$/.exec(u.pathname);
   if(table&&TABLES[table[1]]){const where=[],args=[];let order='',limit='',cols='*';
    for(const [k,v] of u.searchParams){if(k==='select')cols=v==='*'?'*':v.split(',').map(ident).join(',');else if(k==='order'){const [c,d]=v.split('.');order=` order by ${ident(c)} ${d==='desc'?'desc':'asc'}`;}else if(k==='limit')limit=' limit '+Math.min(1000,Number(v)||0);else{const m=/^eq\.(.*)$/.exec(v);if(!m)throw Error('emulator: unsupported filter '+k);args.push(m[1]);where.push(`${ident(k)}=$${args.length}`);}}
    const w=where.length?' where '+where.join(' and '):'';
    const sql=method==='GET'?`select ${cols} from ${TABLES[table[1]]}${w}${order}${limit}`:
     method==='DELETE'?`delete from ${TABLES[table[1]]}${w}`:
     method==='PATCH'?`update ${TABLES[table[1]]} set ${Object.keys(body).map((k,i)=>`${ident(k)}=$${args.length+i+1}`).join(',')}${w}`:
     `insert into ${TABLES[table[1]]}(${Object.keys(body).map(ident).join(',')}) values(${Object.keys(body).map((k,i)=>`$${i+1}`).join(',')})`;
    const params=method==='PATCH'?[...args,...Object.values(body)]:method==='POST'?Object.values(body):args;
    const r=await as(db,role,claim,tx=>tx.query(sql,params));return reply(method==='GET'?200:201,method==='GET'?r.rows:null);}
   return reply(404,{message:'emulator: no route '+method+' '+u.pathname});
  }catch(e){return pgError(e);}
 }
 return {db,transport,authorize,createUser:signInUser,signInNext:who=>{next=who;},userId:async email=>(await db.query(`select id from auth.users where lower(email)=lower($1)`,[email])).rows[0]?.id};
}
