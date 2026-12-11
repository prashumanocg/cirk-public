// Serves public/ and the real request handler on a loopback port, with Supabase replaced
// by the PGlite emulator. Mirrors scripts/dev.mjs. TEST-ONLY.
import http from 'node:http';import {readFileSync,existsSync,statSync} from 'node:fs';import {resolve,extname} from 'node:path';import {randomBytes} from 'node:crypto';
import {createHandler} from '../../server/backend.mjs';import {hashPassword} from '../../server/security.mjs';
import {createEmulator,PUBLISHABLE,SECRET,SUPABASE_URL} from './emulator.mjs';
const root=resolve('public'),types={'.wasm':'application/wasm','.mjs':'text/javascript','.js':'text/javascript','.tar':'application/x-tar','.txt':'text/plain','.png':'image/png','.webmanifest':'application/manifest+json'};
export async function startApp({adminEmail='operator@vitstudent.ac.in',adminPassword=randomBytes(12).toString('base64url')}={}){
 const emulator=await createEmulator();const adminId=(await emulator.createUser({email:adminEmail})).id;
 let handler;const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://localhost');const p=resolve(root,'.'+url.pathname);if(req.method==='GET'&&p.startsWith(root+'/')&&existsSync(p)&&statSync(p).isFile()){res.setHeader('Content-Type',types[extname(p)]||'application/octet-stream');return res.end(readFileSync(p));}
  return handler(req,res);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=`http://localhost:${server.address().port}`;
 handler=createHandler({transport:emulator.transport,env:{APP_ORIGIN:origin,SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY:PUBLISHABLE,SUPABASE_SECRET_KEY:SECRET,ADMIN_USER_ID:adminId,ADMIN_EMAIL:adminEmail,ADMIN_SESSION_SECRET:randomBytes(32).toString('hex'),ADMIN_PASSWORD_HASH:await hashPassword(adminPassword),OPERATOR_CONTACT:'local end-to-end test'}});
 // Google sign-in: /auth/start runs for real (PKCE cookie lands in the browser context), the
 // provider page is replaced by the emulator choosing `who`, and the browser loads the callback.
 const signIn=async(page,who)=>{emulator.signInNext(who);const r=await page.request.get(origin+'/auth/start',{maxRedirects:0});if(r.status()!==303)throw Error('auth/start returned '+r.status());await page.goto(await emulator.authorize(r.headers().location,origin));};
 return {origin,emulator,adminId,adminPassword,signIn,close:()=>new Promise(r=>server.close(r))};
}
