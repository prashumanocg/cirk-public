#!/usr/bin/env python3
import json, tempfile, subprocess, concurrent.futures, pathlib, sys, re, math
R=pathlib.Path(__file__).resolve().parents[1]; D=json.loads((R/'src/curriculum.json').read_text());P=json.loads((R/'src/projects.json').read_text());entries=[]
def add(name,code,cases):entries.append((name,code,cases))
def cases(t):return t.get('testCases') or [{'input':t.get('input',''),'expected':t.get('expected',''),'exit':0}]
for l in D['lessons']:
 add(l['id']+':example',l['example'],[{'input':l.get('exampleInput',''),'expected':l['output'],'exit':0}])
 for i,e in enumerate(l.get('extraExamples',[])):add(l['id']+f':example{i+2}',e['code'],[{'input':e.get('input',''),'expected':e['output'],'exit':0}])
 for k in ('task','task2','practice','debug'):
  if k in l:add(l['id']+':'+k,l[k]['solution'],cases(l[k]))
for p in P:add(p['id']+':project',p['solution'],cases(p))
def compare(actual,c):
 a=actual.replace('\r\n','\n');b=str(c.get('expected','')).replace('\r\n','\n')
 if c.get('compare')=='exact':return a==b
 if c.get('compare')=='numeric':
  try:
   x=list(map(float,a.split()));y=list(map(float,b.split()));return len(x)==len(y) and all(math.isfinite(v) and math.isfinite(w) and abs(v-w)<=max(c.get('absTol',1e-6),c.get('relTol',1e-6)*abs(w)) for v,w in zip(x,y))
  except ValueError:return False
 def norm(s):return '\n'.join(re.sub(r'[ \t]+',' ',x.strip()) for x in s.strip().split('\n'))
 return norm(a)==norm(b)
def run(e):
 name,code,cs=e;errors=[];passed=0
 with tempfile.TemporaryDirectory() as td:
  root=pathlib.Path(td);src=root/'main.c';src.write_text(code)
  try:
   r=subprocess.run(['gcc','-std=c17','-O0','-Wall','-Wextra','-Wpedantic',str(src),'-lm','-pthread','-o',str(root/'prog')],capture_output=True,text=True,timeout=15)
   if r.returncode:return name,False,0,['compile: '+r.stderr[:1500]]
   if r.stderr:errors.append('warning: '+r.stderr[:1000])
   for i,c in enumerate(cs):
    with tempfile.TemporaryDirectory() as cwd:
     for k,v in (c.get('fixtures') or {}).items():
      if not re.fullmatch(r'[\w.-]{1,80}',k) or k in ['.','..']:raise ValueError('bad fixture')
      (pathlib.Path(cwd)/k).write_text(v)
     x=subprocess.run([str(root/'prog')],input=c.get('input',''),cwd=cwd,capture_output=True,text=True,timeout=4)
     if x.returncode!=c.get('exit',0) or not compare(x.stdout,c):errors.append(f'case {i+1}: exit={x.returncode} actual={x.stdout[:100]!r} expected={c.get("expected")!r}')
     else:passed+=1
   return name,True,passed,errors
  except Exception as ex:return name,False,passed,[str(ex)]
if __name__=='__main__':
 with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:results=list(pool.map(run,entries))
 for name,ok,n,errors in results:
  if errors:print(name,errors)
 print(json.dumps({'entries':len(results),'compiled':sum(x[1] for x in results),'passed_cases':sum(x[2] for x in results),'defined_cases':sum(len(x[2]) for x in entries),'entries_with_errors_or_warnings':sum(bool(x[3]) for x in results)}));sys.exit(any(x[3] for x in results))
