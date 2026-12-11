import json,re,sys,collections
W=re.compile(r"[a-z0-9_]+")
def sents(text): return [s for s in re.split(r"(?<=[.!?])\s+|\n{2,}",text) if len(W.findall(s.lower()))>=10]
def grams(s,n=3):
    t=W.findall(s.lower()); return set(zip(*[t[i:] for i in range(n)]))
def strings(o,path=''):
    if isinstance(o,str): yield path,o
    elif isinstance(o,dict):
        for k,v in o.items(): yield from strings(v,path+'.'+k)
    elif isinstance(o,list):
        for i,v in enumerate(o): yield from strings(v,path)
cur,books=sys.argv[1],sys.argv[2:]
B=[];inv=collections.defaultdict(set)
for f in books:
    tag='M' if 'Modern' in f else 'K'
    for s in sents(re.sub(r"\s+"," ",open(f,errors='ignore').read().replace('\n\n','\n\n'))):
        g=grams(s);
        if len(g)<8: continue
        B.append((tag,s,g))
        for x in g: inv[x].add(len(B)-1)
df={k:len(v) for k,v in inv.items()}
d=json.load(open(cur))
items=[(l['id'],l) for l in d['lessons']]+[(r['id'],r) for r in d['references']]
p=json.load(open(cur.replace('curriculum.json','projects.json')))
pl=p if isinstance(p,list) else p.get('projects',p)
if isinstance(pl,dict): pl=list(pl.values())
items+=[(x.get('id','P?'),x) for x in pl if isinstance(x,dict)]
hits=[]
for lid,l in items:
    for path,txt in strings(l):
        for s in sents(txt):
            g=grams(s)
            if len(g)<8: continue
            c=collections.Counter()
            for x in g:
                if df.get(x,0)<=50:
                    for j in inv.get(x,()): c[j]+=1
            for j,_ in c.most_common(3):
                bg=B[j][2]; jac=len(g&bg)/len(g|bg); cont=len(g&bg)/len(g)
                if jac>=0.30 or cont>=0.5:
                    hits.append((cont,jac,lid,path,B[j][0],s[:200],B[j][1][:200]))
hits.sort(reverse=True)
for h in hits: print(f"{h[2]} {h[3]} [{h[4]}] contain={h[0]:.2f} jac={h[1]:.2f}\n  CIRK: {h[5]}\n  BOOK: {h[6]}\n")
print('hits',len(hits))
