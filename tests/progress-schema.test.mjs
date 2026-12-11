import {readFileSync} from 'node:fs';import test from 'node:test';import assert from 'node:assert/strict';import {validateProgress} from '../server/security.mjs';
const ids={lessons:['L01','L02'],projects:['P01']};
const base=()=>({version:10,lesson:{},done:{},drafts:{},mistakes:{},days:{},prefs:{},ui:{},reviews:{},maintenance:{},xp:0,last:null,route:'learn'});
const ok=s=>assert.equal(validateProgress(s,ids),true,JSON.stringify(s).slice(0,200));
const bad=s=>assert.equal(validateProgress(s,ids),false,JSON.stringify(s).slice(0,200));

test('well-formed states are accepted',()=>{
 ok(base());
 ok({...base(),xp:120,last:'L02',prefs:{large:true,motion:false},
  lesson:{L01:{step:2,started:true,mastered:false,exhausted:'2026-12-06',seen:{1:'2026-12-06',2:'2026-12-07'},assisted:[2],correct:[0,3],first:{0:true,3:false},taskPasses:[0],records:{'3':{attempts:2,last:'x',status:'wrong',revealed:true},'3:alt':{attempts:1,last:'y',status:'correct',revealed:false}}}},
  done:{'L01:lesson':{date:'2026-12-01',mode:'assessed'},'P01:project':{date:'2026-12-01',mode:'browser-verified tests'},'L02:practice:2026-12-02':{date:'2026-12-02',mode:'x'},'L02:task':{date:'2026-12-03',mode:'assisted · browser-verified tests'}},
  reviews:{'L01:revision':{correct:[0],seen:{1:'2026-12-07'},assisted:[1]}},
  drafts:{'L01:task':{code:'int main(void){}',input:'',output:'',attempted:true,assisted:'2026-12-07',runs:{pass:1,compile:2,diag:{undeclared:2}}}},
  days:{'2026-12-01':{lesson:['L01:lesson'],practice:[],debug:[],revision:[]}},
  ui:{manual:{L02:true},notes:{'L01:core':'<b>plain</b>'},bookmarks:{'L01:core':true},read:{L01:['core']},current:'L01',conflicts:[{key:'L01:task',kind:'draft',value:'int x;',at:'2026-12-07T10:00:00Z',source:'server'}]}});
});

test('V6.4 weaknesses: malformed nested values are rejected',()=>{
 for(const patch of [
  {ui:{manual:['L01']}},{ui:{manual:'L01'}},{ui:{manual:{L01:5}}},{ui:[]},
  {days:{'2026-01-01':'x'}},{days:{'2026-01-01':{lesson:'L01:lesson'}}},{days:{'not-a-date':{}}},
  {mistakes:{L01:[1,2]}},{mistakes:{L01:{entries:{x:{}}}}},
  {prefs:{a:{b:{c:1}}}},{prefs:{large:'yes'}},
  {lesson:{L01:{correct:[],taskPasses:[],first:[1]}}},{lesson:{L01:'done'}},{lesson:{L99:{}}},{lesson:{L01:{step:4}}},{lesson:{L01:{correct:[-1]}}},{lesson:{L01:{taskPasses:[2]}}},
  {evil:{x:1}},{reviews:{'L01:revision':'x'}},{reviews:{'L01:practice':{}}},
  {lesson:{L01:{exhausted:'yesterday'}}},{reviews:{'L01:revision':{exhausted:5}}},
  {lesson:{L01:{seen:{0:'today'}}}},{lesson:{L01:{seen:{x:'2026-12-07'}}}},{lesson:{L01:{seen:['2026-12-07']}}},{lesson:{L01:{assisted:[-1]}}},{lesson:{L01:{assisted:'2'}}},
  {reviews:{'L01:revision':{seen:{0:5}}}},{reviews:{'L01:revision':{assisted:[1.5]}}},{drafts:{'L01:task':{code:'',assisted:true}}},{drafts:{'L01:task':{code:'',assisted:'soon'}}},
  {xp:'lots'},{xp:-1},{last:{a:1}},{last:'L99'},{route:'<script>'},
  {ui:{read:{L01:'core'}}},{ui:{notes:{'L99:core':'x'}}},{ui:{notes:{'L01:core':'x'.repeat(12001)}}},{ui:{bookmarks:{'L01:core':'true'}}},
  {ui:{conflicts:[{key:'L01:task',kind:'script',value:'x',at:'',source:''}]}},{ui:{conflicts:Array(21).fill({key:'k',kind:'note',value:'',at:'',source:''})}},
  {done:{'L01:task':{mode:'browser-verified',date:'invalid'}}},{done:{'L01:task':true}},{done:{'L01:hack':{date:'2026-01-01',mode:'x'}}},{done:{'P99:project':{date:'2026-01-01',mode:'x'}}},
  {drafts:{'L01:task':{code:'x'.repeat(200001)}}},{drafts:{'L01:task':{code:'',runs:'many'}}},{drafts:{'L01:task':{code:'',runs:{pass:-1}}}},{drafts:{'L01:task':{code:'',runs:{diag:{'Bad Key':1}}}}},
  {drafts:{'L01:task':{code:'',nested:{deep:{x:1}}}}},{lesson:{L01:{records:{'0':{attempts:1,extra:{x:1}}}}}}
 ])bad({...base(),...patch});
 bad({...base(),version:9});bad(null);bad([]);bad('state');
});

test('prototype-pollution keys and unbounded collections are rejected',()=>{
 bad({...base(),ui:JSON.parse('{"__proto__":{"polluted":true}}')});
 bad({...base(),lesson:JSON.parse('{"L01":{"constructor":{"x":1}}}')});
 bad(JSON.parse('{"version":10,"lesson":{},"done":{},"drafts":{},"mistakes":{},"days":{},"prefs":{},"ui":{},"reviews":{},"maintenance":{},"__proto__":{}}'));
 bad({...base(),prefs:Object.fromEntries(Array.from({length:21},(_,i)=>['p'+String.fromCharCode(97+i),true]))});
 bad({...base(),lesson:{L01:{correct:Array.from({length:401},(_,i)=>i%999)}}});
 let tree={};for(let i=0;i<30;i++)tree={a:tree};bad({...base(),ui:tree});
 bad({...base(),ui:{notes:Object.fromEntries(Array.from({length:1001},(_,i)=>['L01:s'+i,'x']))}});
 assert.equal(Object.prototype.polluted,undefined);
});

test('unknown primitive flags are tolerated but capped',()=>{
 ok({...base(),lesson:{L01:{started:true,futureFlag:true}}});
 bad({...base(),lesson:{L01:Object.fromEntries(Array.from({length:9},(_,i)=>['f'+i,true]))}});
});

test('compiler error categories are limited to the engine list, on the server, in the client and in SQL',()=>{
 const src=readFileSync(new URL('../src/learning.js',import.meta.url),'utf8');
 const rules=[...src.match(/const DIAG_RULES=\[([\s\S]*?)\]\];/)[1].matchAll(/^ \['([a-z-]+)'/gm)].map(m=>m[1]).concat('other').sort();
 const client=JSON.parse(src.match(/const DIAG_KEYS=new Set\((\[[^\]]*\])\)/)[1].replace(/'/g,'"')).sort();
 const sql=[...readFileSync(new URL('../supabase/migrations/006_aggregate_suppression.sql',import.meta.url),'utf8').match(/in \(('missing-main'[^)]*)\)/)[1].matchAll(/'([a-z-]+)'/g)].map(m=>m[1]).sort();
 assert.deepEqual(client,rules);assert.deepEqual(sql,rules);
 const draft=diag=>({...base(),drafts:{'L01:task':{code:'',runs:{compile:1,diag}}}});
 for(const k of rules)ok(draft({[k]:1}));
 for(const k of ['visit-evil-example','constructor','a'])bad(draft({[k]:1}));
});
