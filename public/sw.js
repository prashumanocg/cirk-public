'use strict';
// Two caches. Small app files follow the release; the ~94 MB compiler follows its own
// checksums (first 12 hex of SHA-256 over the compiler/ and wasi/ lines of
// COMPILER-SHA256.txt, enforced by tests/pwa.test.mjs), so a release that does not change
// the compiler does not make every student download it again.
const CACHE='cstudio-6.6.1-public-1',COMPILER_CACHE='cstudio-compiler-d479e455beac';
// V6.4 cached these exact compiler bytes under its release cache (public/compiler and
// public/wasi are unchanged since v6.4.0), so they are carried over instead of refetched.
const CARRY_OVER=['cstudio-6.4-public-1'];
const isCompiler=path=>path.startsWith('/compiler/')||path.startsWith('/wasi/');
const PUBLIC=new Set(['/manifest.webmanifest','/icon-192.png','/icon-512.png','/icon-maskable.png','/engine.mjs','/worker.mjs','/compiler/clang.js','/compiler/clang.wasm','/compiler/lld.js','/compiler/lld.wasm','/compiler/index.js','/compiler/sysroot.tar','/wasi/debug.js','/wasi/fd.js','/wasi/fs_mem.js','/wasi/wasi.js','/wasi/wasi_defs.js']);
self.addEventListener('install',event=>{event.waitUntil(self.skipWaiting());});
self.addEventListener('activate',event=>{event.waitUntil((async()=>{const names=await caches.keys();
 for(const name of names)if(CARRY_OVER.includes(name)){try{const from=await caches.open(name),to=await caches.open(COMPILER_CACHE);for(const req of await from.keys())if(PUBLIC.has(new URL(req.url).pathname)&&isCompiler(new URL(req.url).pathname)&&!(await to.match(req))){const res=await from.match(req);if(res)await to.put(req,res);}}catch{}}
 for(const name of names)if(name.startsWith('cstudio-')&&name!==CACHE&&name!==COMPILER_CACHE)await caches.delete(name);await self.clients.claim();})());});
self.addEventListener('fetch',event=>{const r=event.request,u=new URL(r.url);if(r.method!=='GET'||u.origin!==self.location.origin||u.search||!PUBLIC.has(u.pathname)||r.mode==='navigate')return;event.respondWith((async()=>{const cache=await caches.open(isCompiler(u.pathname)?COMPILER_CACHE:CACHE),key=new Request(u.href,{credentials:'omit'});const old=await cache.match(key);if(old)return old;const res=await fetch(key,{cache:'no-cache'});const type=res.headers.get('content-type')||'';if(res.ok&&!res.redirected&&res.type!=='opaque'&&!type.includes('text/html')&&!/private|no-store/i.test(res.headers.get('cache-control')||'')){if(u.pathname.endsWith('.wasm')&&!type.includes('application/wasm'))return res;try{await cache.put(key,res.clone());}catch{}}return res;})());});
