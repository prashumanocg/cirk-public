import json,re,sys
K=int(sys.argv[2])
def norm(s): return re.sub(r"\s+","",s)
books={}
for f in sys.argv[3:]:
    t=norm(open(f,errors='ignore').read()); tag='M' if 'Modern' in f else 'K'
    books.setdefault(tag,set()).update(t[i:i+K] for i in range(0,len(t)-K+1))
d=json.load(open(sys.argv[1]))
def strings(o,path=''):
    if isinstance(o,str): yield path,o
    elif isinstance(o,dict):
        for k,v in o.items(): yield from strings(v,path+'.'+k)
    elif isinstance(o,list):
        for v in o: yield from strings(v,path)
items=[(l['id'],l) for l in d['lessons']]
p=json.load(open(sys.argv[1].replace('curriculum.json','projects.json')))
pl=p if isinstance(p,list) else p.get('projects',p)
if isinstance(pl,dict): pl=list(pl.values())
items+=[(x.get('id','P?'),x) for x in pl if isinstance(x,dict)]
n=0
for lid,l in items:
    for path,s in strings(l):
        if not re.search(r"[;{}]",s): continue
        t=norm(s)
        for tag,idx in books.items():
            hit=[i for i in range(len(t)-K+1) if t[i:i+K] in idx and not re.fullmatch(r"[#a-z<>.]*include[<a-z.>#]*",t[i:i+K])]
            if hit:
                # longest run
                best=0;s0=hit[0];pv=hit[0];runs=[]
                for i in hit[1:]:
                    if i!=pv+1: runs.append((s0,pv)); s0=i
                    pv=i
                runs.append((s0,pv)); a,z=max(runs,key=lambda r:r[1]-r[0])
                if z-a+K>=K+10: n+=1; print(f"{lid} {path} [{tag}] run={z-a+K} :: {t[a:z+K][:150]}")
print('hits',n)
