// Question bank audit, using the engine's own grader (isCorrect from src/learning.js).
// Every form a learner can see (primary, corrective, recovery, revision) must be answerable,
// unambiguous and self-consistent. These are mechanical checks; they do not judge whether a
// question teaches the right thing (see docs/AUDIT.md for the human review ledger).
import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../src/learning.js',import.meta.url),'utf8');
const line=name=>{const m=new RegExp(`^function ${name}\\(.*$`,'m').exec(src);assert.ok(m,'engine function '+name);return m[0];};
const grader=vm.runInNewContext(['norm','normOutput','isCorrect'].map(line).join('\n')+'\n({norm,isCorrect})');
const data=JSON.parse(readFileSync(new URL('../src/curriculum.json',import.meta.url)));

export function forms(){const out=[];
 for(const l of data.lessons){
  l.questions.forEach((q,i)=>{out.push({where:`${l.id} Q${i+1}`,stage:'primary',q});if(q.corrective)out.push({where:`${l.id} Q${i+1}`,stage:'corrective',q:q.corrective});if(q.recovery)out.push({where:`${l.id} Q${i+1}`,stage:'recovery',q:q.recovery});});
  (l.revisionQuestions||[]).forEach((q,i)=>out.push({where:`${l.id} R${i+1}`,stage:'revision',q}));}
 return out;}
const problems=check=>forms().flatMap(f=>{const why=check(f.q,f);return why?[`${f.where} ${f.stage}: ${why}`]:[];});

test('every question form has a prompt and a non-empty answer list',()=>{
 assert.deepEqual(problems(q=>typeof q.q!=='string'||!q.q.trim()?'empty prompt':!Array.isArray(q.a)||!q.a.length||q.a.some(a=>!String(a).trim())?'no usable answer':null),[]);});

test('multiple choice: choices are distinct and exactly one of them is graded correct',()=>{
 assert.deepEqual(problems(q=>{if(!q.choices)return null;const seen=new Set(q.choices.map(grader.norm));if(seen.size!==q.choices.length)return 'duplicate choices';
  // The app grades a choice as a===q.a[0] (submitQuiz), so the keyed answer must be one of the choices verbatim.
  if(!q.choices.includes(q.a[0]))return 'a[0] is not one of the choices';
  const ok=q.choices.filter(c=>grader.isCorrect(c,q));return ok.length===1?null:`${ok.length} choices graded correct (${JSON.stringify(ok)})`;}),[]);});

test('typed answers: every listed answer is accepted by the grader',()=>{
 assert.deepEqual(problems(q=>{if(q.choices)return null;const bad=q.a.filter(a=>!grader.isCorrect(String(a),q));return bad.length?'grader rejects '+JSON.stringify(bad):null;}),[]);});

test('corrective and recovery problems are different questions, not the same text again',()=>{
 const out=[];for(const l of data.lessons)l.questions.forEach((q,i)=>{for(const k of ['corrective','recovery'])if(q[k]&&grader.norm(q[k].q)===grader.norm(q.q))out.push(`${l.id} Q${i+1} ${k}`);});assert.deepEqual(out,[]);});

test('question IDs are unique and follow the stored format',()=>{
 const ids=forms().map(f=>f.q.id).filter(Boolean),dup=ids.filter((x,i)=>ids.indexOf(x)!==i);assert.deepEqual(dup,[]);
 assert.deepEqual(ids.filter(x=>!/^(?:[LN]\d{2}|V\d{3})-Q\d{2}(?:-R\d)?$/.test(x)),[]);});

test('typed answers are not given away by the question text',()=>{
 // A typed answer of 3+ characters that appears as a whole word in its own prompt can be copied.
 // Reviewed exceptions: either/or traces where both options are named on purpose (docs/AUDIT.md).
 const reviewed=new Set(['L01 Q4 corrective','L04 R1 revision','L44 Q5 corrective','V301 Q1 corrective','L51 R1 revision']);
 assert.deepEqual(problems((q,f)=>{if(reviewed.has(f.where+' '+f.stage))return null;if(q.choices||q.code)return null;const hit=q.a.map(String).find(a=>a.trim().length>=3&&new RegExp(`(^|[^\\w])${a.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}($|[^\\w])`).test(q.q));return hit?'answer appears in prompt: '+hit:null;}),[]);});
