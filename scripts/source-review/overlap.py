import json,re,sys,collections
cur=sys.argv[1]; books={'M':sys.argv[2:4],'K':sys.argv[4:6]}
W=re.compile(r"[a-z0-9_]+")
def toks(s): return W.findall(s.lower())
def strings(o):
    if isinstance(o,str): yield o
    elif isinstance(o,dict):
        for v in o.values(): yield from strings(v)
    elif isinstance(o,list):
        for v in o: yield from strings(v)
N=int(sys.argv[6]) if len(sys.argv)>6 else 8
idx={}
for b,fs in books.items():
    t=[]
    for f in fs: t+=toks(open(f,errors='ignore').read())
    idx[b]=set(tuple(t[i:i+N]) for i in range(len(t)-N+1))
d=json.load(open(cur))
items=[(l['id'],l) for l in d['lessons']]+[(r['id']+'('+r.get('lesson','')+')',r) for r in d['references']]
try:
    p=json.load(open(cur.replace('curriculum.json','projects.json')))
    pl=p if isinstance(p,list) else p.get('projects',p)
    if isinstance(pl,dict): pl=list(pl.values())
    items+=[(x.get('id','P?'),x) for x in pl if isinstance(x,dict)]
except Exception as e: print('projects skip',e)
rows=[]
for lid,l in items:
    t=[]
    for s in strings(l): t+=toks(s)+['|']
    total=max(1,len(t)-N+1)
    for b in idx:
        hit=[i for i in range(len(t)-N+1) if "|" not in t[i:i+N] and sum(not w.isdigit() and len(w)>2 for w in t[i:i+N])>=4 and tuple(t[i:i+N]) in idx[b]]
        if not hit: continue
        cov=set()
        for i in hit: cov.update(range(i,i+N))
        # longest contiguous run
        runs=[];s=hit[0];prev=hit[0]
        for i in hit[1:]:
            if i!=prev+1: runs.append((s,prev));s=i
            prev=i
        runs.append((s,prev)); a,z=max(runs,key=lambda r:r[1]-r[0])
        rows.append((lid,b,len(cov),len(t),len(cov)/len(t),z-a+N,' '.join(t[a:z+N])[:160]))
rows.sort(key=lambda r:-r[2])
for r in rows: print(f"{r[0]:10} {r[1]} words={r[2]:4}/{r[3]:5} {r[4]*100:5.1f}% longest={r[5]:3} :: {r[6]}")
print('flagged',len(rows),'of',len(items)*2)
