// Unit tests for the three-way progress merge in src/host-sync.js, run on the exact
// source between the MERGE-BEGIN/MERGE-END markers.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';
const src=readFileSync(new URL('../src/host-sync.js',import.meta.url),'utf8');
const body=src.slice(src.indexOf('/*MERGE-BEGIN*/'),src.indexOf('/*MERGE-END*/'));
assert.ok(body.length>500,'merge markers missing');
const ctx=vm.createContext({});vm.runInContext(body+';this.mergeStates=mergeStates;',ctx);
const merge=(b,l,r)=>JSON.parse(JSON.stringify(ctx.mergeStates(b,l,r,{source:'another device',at:'2026-12-07T00:00:00Z'})));
const S=(extra={})=>({version:10,xp:0,lesson:{},done:{},drafts:{},mistakes:{},days:{},prefs:{},reviews:{},maintenance:{},ui:{notes:{},bookmarks:{},lab:{},conflicts:[]},...extra});

test('one-sided changes are taken whole',()=>{
 const b=S(),l=S({xp:5,lesson:{L01:{correct:[0]}}}),r=S();
 assert.deepEqual(merge(b,l,r).state,l);assert.deepEqual(merge(b,r,l).state,l);
});

test('progress from both devices is combined, never lost',()=>{
 const b=S({lesson:{L01:{step:1,correct:[0],attempts:1}}});
 const l=S({lesson:{L01:{step:2,correct:[0,1],attempts:2}},done:{'L01:task':{date:'2026-12-02',mode:'browser-verified tests'}},days:{'2026-12-02':{practice:['L01:practice'],lesson:[]}}});
 const r=S({lesson:{L01:{step:1,correct:[0,2],attempts:3}},done:{'L02:task':{date:'2026-12-03',mode:'browser-verified tests'}},days:{'2026-12-02':{practice:['L02:practice'],lesson:[]}}});
 const m=merge(b,l,r).state;
 assert.deepEqual(m.lesson.L01,{step:2,correct:[0,1,2],attempts:3});
 assert.deepEqual(Object.keys(m.done).sort(),['L01:task','L02:task']);
 assert.deepEqual(m.days['2026-12-02'].practice.sort(),['L01:practice','L02:practice']);
});

test('deletions on one side win only when the other side left the item alone',()=>{
 const b=S({ui:{notes:{'L01:core':'old'},bookmarks:{'L01:core':true,'L02:core':true},lab:{},conflicts:[]},lesson:{L01:{correct:[0,1,2]}}});
 const l=S({ui:{notes:{},bookmarks:{'L02:core':true},lab:{},conflicts:[]},lesson:{L01:{correct:[0,2]}}});
 const r=S({ui:{notes:{'L01:core':'edited elsewhere'},bookmarks:{'L01:core':true,'L02:core':true,'L03:core':true},lab:{},conflicts:[]},lesson:{L01:{correct:[0,1,2,3]}}});
 const m=merge(b,l,r).state;
 assert.deepEqual(m.ui.bookmarks,{'L02:core':true,'L03:core':true},'local unbookmark kept, remote new bookmark kept');
 assert.equal(m.ui.notes['L01:core'],'edited elsewhere','a modified note survives a deletion on the other device');
 assert.deepEqual(m.lesson.L01.correct,[0,2,3],'index removed locally stays removed');
});

test('conflicting code, notes and lab files keep local text and save the other version',()=>{
 const b=S({drafts:{'L01:task':{code:'base'}},ui:{notes:{'L01:core':'n0'},bookmarks:{},lab:{'L44:main.c':'m0'},conflicts:[]}});
 const l=S({drafts:{'L01:task':{code:'mine'}},ui:{notes:{'L01:core':'my note'},bookmarks:{},lab:{'L44:main.c':'my lab'},conflicts:[]}});
 const r=S({drafts:{'L01:task':{code:'theirs'}},ui:{notes:{'L01:core':'their note'},bookmarks:{},lab:{'L44:main.c':'their lab'},conflicts:[]}});
 const {state:m,added}=merge(b,l,r);
 assert.equal(m.drafts['L01:task'].code,'mine');assert.equal(m.ui.notes['L01:core'],'my note');assert.equal(m.ui.lab['L44:main.c'],'my lab');
 assert.equal(added,3);
 assert.deepEqual(m.ui.conflicts.map(c=>[c.kind,c.key,c.value]).sort(),[['draft','L01:task','theirs'],['draft','lab:L44:main.c','their lab'],['note','L01:core','their note']]);
 // Merging the same pair again must not duplicate alternatives.
 const again=merge(b,m,r);assert.equal(again.added,0);assert.equal(again.state.ui.conflicts.length,3);
 // An emptied remote text is not an alternative worth keeping.
 assert.equal(merge(b,l,S({drafts:{'L01:task':{code:'  '}}})).added,0);
});

test('assessment fields stay conservative',()=>{
 // Both sides changed every field, so the merge rule (not the one-sided shortcut) decides.
 const b=S({lesson:{L01:{first:{},mastered:false}},done:{'L01:lesson':{date:'2026-12-05',mode:'self-check'}}});
 const l=S({lesson:{L01:{first:{0:false},mastered:true}},done:{'L01:lesson':{date:'2026-12-06',mode:'assessed'}}});
 const r=S({lesson:{L01:{first:{0:true,1:true},mastered:false}},done:{'L01:lesson':{date:'2026-12-04',mode:'browser-verified tests'}}});
 const m=merge(b,l,r).state;
 assert.equal(m.lesson.L01.first[0],false,'first-attempt flag keeps the stricter value');
 assert.equal(m.done['L01:lesson'].date,'2026-12-04','earliest completion date');
 assert.equal(m.done['L01:lesson'].mode,'browser-verified tests','stronger evidence kept');
});

test('unknown base: union without deletions, text conflicts recorded',()=>{
 const l=S({ui:{notes:{'L01:core':'a'},bookmarks:{'L01:core':true},lab:{},conflicts:[]},lesson:{L01:{correct:[1]}}});
 const r=S({ui:{notes:{'L01:core':'b'},bookmarks:{'L02:core':true},lab:{},conflicts:[]},lesson:{L01:{correct:[2]}}});
 const {state:m,added}=merge(null,l,r);
 assert.deepEqual(m.ui.bookmarks,{'L01:core':true,'L02:core':true});assert.deepEqual(m.lesson.L01.correct,[1,2]);assert.equal(added,1);
});

test('hostile keys in a remote copy cannot pollute prototypes',()=>{
 const r=JSON.parse('{"version":10,"lesson":{},"done":{},"drafts":{},"mistakes":{},"days":{},"prefs":{},"reviews":{},"maintenance":{},"ui":{"__proto__":{"polluted":1},"notes":{}}}');
 const m=ctx.mergeStates(null,S(),r).state;
 assert.equal(({}).polluted,undefined);assert.equal(m.ui.polluted,undefined);
});

test('verification evidence stays with the code it verified',()=>{
 const A='int main(void){return 0;}',B='int main(void){return 1;}';
 const ev={certified:true,compared:true,review:true,browserHistory:{toolchain:'t',revision:1,cases:2,date:'2026-12-07'}};
 const b=S({drafts:{'L01:task':{code:A,runs:{pass:0}}}});
 // Local edits the code; the other device verified the old code.
 const l=S({drafts:{'L01:task':{code:B,runs:{wrong:1}}}}),r=S({drafts:{'L01:task':{code:A,...ev,runs:{pass:1}}}});
 const m=merge(b,l,r).state.drafts['L01:task'];
 assert.equal(m.code,B);assert.equal(m.certified,undefined,'old verification must not certify new code');assert.equal(m.browserHistory,undefined);
 assert.deepEqual(m.runs,{pass:1,wrong:1},'run counters still combine');
 // The other device changed and verified the code; this one only ran tests on the old code.
 const m2=merge(b,S({drafts:{'L01:task':{code:A,runs:{wrong:2}}}}),S({drafts:{'L01:task':{code:B,...ev,runs:{pass:1}}}})).state.drafts['L01:task'];
 assert.equal(m2.code,B);assert.equal(m2.certified,true,'evidence follows the surviving code');assert.deepEqual(m2.runs,{pass:1,wrong:2});
 // Both changed the code: local text and local evidence stay, the other text is a conflict copy.
 const C='int main(void){return 2;}';const s3=merge(b,S({drafts:{'L01:task':{code:C}}}),S({drafts:{'L01:task':{code:B,...ev}}})).state;
 assert.equal(s3.drafts['L01:task'].code,C);assert.equal(s3.drafts['L01:task'].certified,undefined);assert.equal(s3.ui.conflicts[0].value,B);
 // Same code on both sides: verification from either side applies.
 assert.equal(merge(b,S({drafts:{'L01:task':{code:B,runs:{wrong:1}}}}),S({drafts:{'L01:task':{code:B,...ev}}})).state.drafts['L01:task'].certified,true);
});

test('a draft keeps the reference-solution flag whichever code survives',()=>{
 const A='int main(void){return 0;}',B='int main(void){return 1;}';
 const b=S({drafts:{'L01:task':{code:A}}});
 const m=merge(b,S({drafts:{'L01:task':{code:B}}}),S({drafts:{'L01:task':{code:A,assisted:'2026-12-07'}}})).state.drafts['L01:task'];
 assert.equal(m.code,B);assert.equal(m.assisted,'2026-12-07','opening the reference on another device still counts');
 const m2=merge(b,S({drafts:{'L01:task':{code:B,assisted:'2026-12-08'}}}),S({drafts:{'L01:task':{code:A,assisted:'2026-12-06'}}})).state.drafts['L01:task'];
 assert.equal(m2.assisted,'2026-12-06','the earliest date is kept');
 // Completed independently on one device and with help on the other: the independent completion is real evidence.
 const d=merge(S({}),S({done:{'L01:practice':{date:'2026-12-07',mode:'assisted · browser-verified tests'}}}),S({done:{'L01:practice':{date:'2026-12-07',mode:'browser-verified tests'}}})).state.done['L01:practice'];
 assert.equal(d.mode,'browser-verified tests');
});
