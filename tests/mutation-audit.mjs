// How well do the exercise tests tell correct programs from incorrect ones?
// For every browser-verified activity this compiles and runs, on the bundled browser
// toolchain (Clang/LLD/WASI in Node workers):
//  - the reference solution (must pass, or the activity is broken),
//  - an impostor that prints the first expected output and ignores input,
//  - up to MAX small mutants of the reference solution (operator swaps, constant ±1).
// A mutant that still passes every case "survived": either the tests miss that mistake
// or the mutant is equivalent (same behaviour). Survivors need a human look; they are
// not automatically defects. Mutants that fail to compile are not counted.
// Usage: node tests/mutation-audit.mjs [--only L05:task,P03:project] [--max 12] [--workers 4] [--out file.json]
import {Worker} from 'node:worker_threads';import {readFileSync,writeFileSync} from 'node:fs';
const arg=(k,d)=>{const i=process.argv.indexOf(k);return i>0?process.argv[i+1]:d;};
const MAX=Number(arg('--max',12)),WORKERS=Number(arg('--workers',4)),ONLY=arg('--only','')?.split(',').filter(Boolean),OUT=arg('--out','');
const data=JSON.parse(readFileSync(new URL('../src/curriculum.json',import.meta.url)));let projects=JSON.parse(readFileSync(new URL('../src/projects.json',import.meta.url)));projects=projects.projects||projects;

export function activities(){const out=[];
 for(const l of data.lessons)for(const c of ['task','task2','practice','debug']){const t=l[c];if(t?.browserMode==='browser'&&t.solution)out.push({key:`${l.id}:${c}`,solution:t.solution,cases:t.testCases?.length?t.testCases:[{input:t.input||'',expected:t.expected||'',exit:0}],prompt:t.prompt});}
 for(const p of projects)if(p.browserMode==='browser'&&p.solution)out.push({key:`${p.id}:project`,solution:p.solution,cases:p.testCases,prompt:p.prompt});
 return ONLY?.length?out.filter(a=>ONLY.includes(a.key)):out;}

// Code positions only: skips comments, string/char literals and preprocessor lines.
export function mutants(src,max=MAX){const cand=[];let i=0,line=1,bol=true;const n=src.length;
 const push=(at,len,to,kind)=>cand.push({at,len,to,kind,line});
 while(i<n){const ch=src[i],two=src.slice(i,i+2);
  if(ch==='\n'){line++;bol=true;i++;continue;}
  if(bol&&/\s/.test(ch)){i++;continue;}
  if(bol&&ch==='#'){while(i<n&&src[i]!=='\n'){if(src[i]==='\\'&&src[i+1]==='\n'){i++;line++;}i++;}continue;}
  bol=false;
  if(two==='//'){while(i<n&&src[i]!=='\n')i++;continue;}
  if(two==='/*'){const e=src.indexOf('*/',i+2);for(let k=i;k<(e<0?n:e);k++)if(src[k]==='\n')line++;i=e<0?n:e+2;continue;}
  if(ch==='"'||ch==="'"){const q=ch;i++;while(i<n&&src[i]!==q){if(src[i]==='\\')i++;i++;}i++;continue;}
  const three=src.slice(i,i+3);
  if(three==='<<='||three==='>>='){i+=3;continue;}
  if(two==='<<'||two==='>>'||two==='->'||two==='+='||two==='-='||two==='*='||two==='/='||two==='%='||two==='&='||two==='|='){i+=2;continue;}
  if(two==='<='){push(i,2,'<','relational');i+=2;continue;}if(two==='>='){push(i,2,'>','relational');i+=2;continue;}
  if(two==='=='){push(i,2,'!=','relational');i+=2;continue;}if(two==='!='){push(i,2,'==','relational');i+=2;continue;}
  if(two==='&&'){push(i,2,'||','logical');i+=2;continue;}if(two==='||'){push(i,2,'&&','logical');i+=2;continue;}
  if(two==='++'){push(i,2,'--','increment');i+=2;continue;}if(two==='--'){push(i,2,'++','increment');i+=2;continue;}
  if(ch==='<'){push(i,1,'<=','relational');i++;continue;}if(ch==='>'){push(i,1,'>=','relational');i++;continue;}
  if(ch==='+'){push(i,1,'-','arithmetic');i++;continue;}
  if(ch==='-'&&/[\w)\]]\s*$/.test(src.slice(Math.max(0,i-3),i))){push(i,1,'+','arithmetic');i++;continue;}
  if(ch==='%'){push(i,1,'/','arithmetic');i++;continue;}
  if(/\d/.test(ch)&&!/[\w.]/.test(src[i-1]||'')){let j=i;while(j<n&&/[\w.]/.test(src[j]))j++;const lit=src.slice(i,j);if(/^\d+$/.test(lit)){const v=Number(lit);push(i,j-i,String(v===0?1:v===1?0:v+1),'constant');}i=j;continue;}
  i++;}
 // Spread the picks across the program instead of taking the first few.
 const step=Math.max(1,cand.length/max),picked=[];for(let k=0;k<cand.length&&picked.length<max;k+=step)picked.push(cand[Math.floor(k)]);
 return picked.map(m=>({...m,source:src.slice(0,m.at)+m.to+src.slice(m.at+m.len),from:src.slice(m.at,m.at+m.len),text:src.split('\n')[m.line-1].trim().slice(0,90)}));}

const cString=s=>'"'+[...s].map(c=>c==='\\'?'\\\\':c==='"'?'\\"':c==='\n'?'\\n':c==='\t'?'\\t':c<' '?'\\'+c.charCodeAt(0).toString(8).padStart(3,'0'):c).join('')+'"';
export const impostor=cs=>`#include <stdio.h>\nint main(void){fputs(${cString(cs[0].expected||'')},stdout);return ${Number(cs[0].exit||0)};}\n`;

function pool(size){const idle=[],queue=[];let seq=0;
 const make=()=>{const w=new Worker(new URL('./wasm-worker.mjs',import.meta.url));w.setMaxListeners(50);return w;};
 for(let i=0;i<size;i++)idle.push(make());
 const run=request=>new Promise(resolve=>{queue.push({request,resolve});pump();});
 function pump(){while(idle.length&&queue.length){let w=idle.pop();const {request,resolve}=queue.shift(),n=++seq;let timer,done=false;
  const finish=(r,kill)=>{if(done)return;done=true;clearTimeout(timer);w.off('message',on);w.off('error',onErr);if(kill){w.terminate();w=make();}idle.push(w);resolve(r);pump();};
  const on=x=>{if(x.id!==n)return;if(x.phase==='running'){clearTimeout(timer);timer=setTimeout(()=>finish({kind:'timeout'},true),3000);}else if(x.result)finish(x.result);};
  const onErr=e=>finish({kind:'unavailable',error:e.message},true);
  w.on('message',on);w.on('error',onErr);timer=setTimeout(()=>finish({kind:'timeout'},true),120000);w.postMessage({id:n,request});}}
 return {run,close:()=>Promise.all(idle.map(w=>w.terminate()))};}

const verdict=r=>r.kind==='results'?(r.samples.every(x=>x.pass&&!x.error)?'pass':'fail'):r.kind==='compile'||r.kind==='link'?'stillborn':r.kind;

if(import.meta.url===`file://${process.argv[1]}`){
 const list=activities(),p=pool(WORKERS),t0=Date.now(),report=[];let n=0;
 await Promise.all(list.map(async a=>{
  const ref=verdict(await p.run({source:a.solution,cases:a.cases}));
  const imp=verdict(await p.run({source:impostor(a.cases),cases:a.cases}));
  const ms=mutants(a.solution),results=await Promise.all(ms.map(m=>p.run({source:m.source,cases:a.cases}).then(r=>({...m,verdict:verdict(r)}))));
  const killed=results.filter(r=>['fail','timeout'].includes(r.verdict)).length,survived=results.filter(r=>r.verdict==='pass');
  report.push({key:a.key,cases:a.cases.length,readsInput:/scanf|getchar|fgets|getline|fread/.test(a.solution),reference:ref,impostor:imp,mutants:results.length,stillborn:results.filter(r=>r.verdict==='stillborn').length,killed,survived:survived.map(s=>({line:s.line,kind:s.kind,from:s.from,to:s.to,text:s.text}))});
  if(++n%25===0)console.error(`${n}/${list.length} activities, ${Math.round((Date.now()-t0)/1000)} s`);}));
 await p.close();report.sort((a,b)=>a.key.localeCompare(b.key));
 const tot=report.reduce((s,r)=>({mutants:s.mutants+r.mutants-r.stillborn,killed:s.killed+r.killed,survived:s.survived+r.survived.length}),{mutants:0,killed:0,survived:0});
 const summary={generated:new Date().toISOString(),activities:report.length,referenceFailures:report.filter(r=>r.reference!=='pass').map(r=>r.key),impostorPasses:report.filter(r=>r.impostor==='pass').length,impostorPassesReadingInput:report.filter(r=>r.impostor==='pass'&&r.readsInput).map(r=>r.key),...tot,score:tot.killed/(tot.killed+tot.survived),seconds:Math.round((Date.now()-t0)/1000)};
 console.log(JSON.stringify(summary,null,1));
 if(OUT)writeFileSync(OUT,JSON.stringify({summary,activities:report},null,1));
 process.exitCode=summary.referenceFailures.length?1:0;
}
