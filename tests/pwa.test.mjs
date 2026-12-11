import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
test('service worker excludes private routes and does not cache HTML or wrong MIME',async()=>{const handlers={},saved=new Map();let response=new Response('binary',{headers:{'content-type':'application/wasm'}}),fetches=0;const context={URL,Request,Response,Set,self:{location:{origin:'https://test.example'},addEventListener:(k,f)=>handlers[k]=f},caches:{open:async()=>({match:async k=>saved.get(k.url),put:async(k,v)=>saved.set(k.url,v)})},fetch:async()=>{fetches++;return response.clone();}};vm.runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),context);function fetchEvent(path,method='GET',mode='cors'){let answer;handlers.fetch({request:{url:'https://test.example'+path,method,mode},respondWith:r=>answer=r});return answer;}for(const path of ['/app','/api/student/progress','/auth/callback','/admin','/compiler/clang.wasm?token=x','/privacy'])assert.equal(fetchEvent(path),undefined);assert.equal(fetchEvent('/worker.mjs','POST'),undefined);assert.equal(fetchEvent('/worker.mjs','GET','navigate'),undefined);await fetchEvent('/compiler/clang.wasm');await fetchEvent('/compiler/clang.wasm');assert.equal(fetches,1);response=new Response('<html>login</html>',{headers:{'content-type':'text/html'}});await fetchEvent('/compiler/lld.wasm');assert.equal(saved.has('https://test.example/compiler/lld.wasm'),false);response=new Response('not wasm',{headers:{'content-type':'application/octet-stream'}});await fetchEvent('/compiler/lld.wasm');assert.equal(saved.has('https://test.example/compiler/lld.wasm'),false);response=new Response('private',{headers:{'content-type':'text/javascript','cache-control':'private,no-store'}});await fetchEvent('/worker.mjs');assert.equal(saved.has('https://test.example/worker.mjs'),false);});

const swSource=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
test('compiler cache name is derived from the compiler checksums, so a compiler change renames it',async()=>{
 const {createHash}=await import('node:crypto');
 const lines=readFileSync(new URL('../public/COMPILER-SHA256.txt',import.meta.url),'utf8').split('\n').filter(l=>/  (compiler|wasi)\//.test(l)).sort();
 assert.equal(lines.length,14);
 assert.match(swSource,new RegExp(`COMPILER_CACHE='cstudio-compiler-${createHash('sha256').update(lines.join('\n')).digest('hex').slice(0,12)}'`));});

test('a release update keeps the compiler: V6.4 compiler entries carry over, everything else is dropped',async()=>{
 const store=new Map(),handlers={};const open=name=>{if(!store.has(name))store.set(name,new Map());const m=store.get(name);return {keys:async()=>[...m.keys()].map(u=>new Request(u)),match:async k=>m.get(k.url),put:async(k,v)=>m.set(k.url,v)};};
 const caches={keys:async()=>[...store.keys()],open:async n=>open(n),delete:async n=>store.delete(n)};let fetches=0;
 const context={URL,Request,Response,Set,caches,self:{location:{origin:'https://test.example'},addEventListener:(k,f)=>handlers[k]=f,clients:{claim:async()=>{}}},fetch:async()=>{fetches++;return new Response('x',{headers:{'content-type':'application/wasm'}});}};
 vm.runInNewContext(swSource,context);const {CACHE,COMPILER_CACHE}=vm.runInContext('({CACHE,COMPILER_CACHE})',context);
 const old=open('cstudio-6.4-public-1');const O='https://test.example';
 await old.put(new Request(O+'/compiler/clang.wasm'),new Response('old clang'));await old.put(new Request(O+'/wasi/wasi.js'),new Response('old wasi'));await old.put(new Request(O+'/engine.mjs'),new Response('old engine'));
 open('cstudio-6.3-public-1');open('unrelated-cache');
 let done;handlers.activate({waitUntil:p=>done=p});await done;
 assert.deepEqual([...store.keys()].sort(),[COMPILER_CACHE,'unrelated-cache'].sort(),'old release caches removed, other sites’ caches untouched');
 assert.deepEqual([...store.get(COMPILER_CACHE).keys()].sort(),[O+'/compiler/clang.wasm',O+'/wasi/wasi.js']);
 // Compiler requests are served from the carried-over copy; app files are fetched into the release cache.
 const get=async path=>{let r;handlers.fetch({request:{url:O+path,method:'GET',mode:'cors'},respondWith:x=>r=x});return (await r).text();};
 assert.equal(await get('/compiler/clang.wasm'),'old clang');assert.equal(fetches,0);
 await get('/engine.mjs');assert.equal(fetches,1);assert.ok(store.get(CACHE).has(O+'/engine.mjs'));assert.ok(!store.get(COMPILER_CACHE).has(O+'/engine.mjs'));});
