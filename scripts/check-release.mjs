// Release gate. Checks curriculum structure, that production code never reaches test code,
// and scans for committed secrets: the working tree, the built template and, when Git is
// available, every commit reachable from any ref. Pattern-based: it finds known key formats,
// not every possible secret. Exit code 1 lists each finding with its location.
import {readdirSync,readFileSync,existsSync} from 'node:fs';import {execFileSync} from 'node:child_process';
const findings=[];const check=(ok,msg)=>{if(!ok)findings.push(msg);};

// 1. Structure and stable identifiers.
const d=JSON.parse(readFileSync('src/curriculum.json')),p=JSON.parse(readFileSync('src/projects.json'));
check(d.lessons.length===96,'96 lessons expected');check(new Set(d.lessons.map(x=>x.id)).size===96,'lesson IDs must be unique');
check(p.length===20,'20 projects expected');check(d.lessons.reduce((n,l)=>n+l.questions.length,0)===497,'497 primary questions expected');
check(!readdirSync('public',{recursive:true}).some(f=>String(f).endsWith('.html')),'no HTML may be served from public/');
const built=existsSync('src/learning.html')?readFileSync('src/learning.html','utf8'):null;
check(built&&!built.includes('@@CURRICULUM@@'),'run npm run build first: src/learning.html missing or unassembled');

// 2. Production code (what Vercel serves or runs) never imports tests or test-only credentials.
const PROD=['api','server','src','public','scripts/build.mjs'];
const prodFiles=PROD.flatMap(x=>x.includes('.')?[x]:readdirSync(x,{recursive:true}).map(f=>`${x}/${f}`)).filter(f=>/\.(m?js|html|json|css)$/.test(f)&&!f.startsWith('public/compiler/'));
for(const f of prodFiles){const s=readFileSync(f,'utf8');
 // Static, bare, dynamic (incl. template literal), require and new URL(...) references.
 if(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*|\bURL\s*\(\s*)['"`][^'"`]*\btests\//.test(s))findings.push(`${f}: imports from tests/`);
 for(const marker of ['e2e-service-key','e2e-anon-key','supabase.e2e.test','createEmulator','signInNext'])if(s.includes(marker))findings.push(`${f}: contains test-only marker ${marker}`);}

// 3. Files that must never be tracked.
const git=(...a)=>execFileSync('git',a,{encoding:'utf8',maxBuffer:1<<30,stdio:['ignore','pipe','ignore']});
let hasGit=true;try{git('rev-parse','--git-dir');}catch{hasGit=false;}
const tracked=hasGit?git('ls-files','-z').split('\0').filter(Boolean):[];
for(const f of tracked)if(/(^|\/)\.env(\.|$)(?!example$)|\.(pem|key|dump)$|\.sql\.gz$|^backups\/|(C-Studio|Cirk)-(progress|unsynced|recovery)-.*\.json$/.test(f)&&f!=='.env.example')findings.push(`${f}: file type must not be committed`);

// 4. Secret patterns. Placeholders in .env.example (YOUR_…, GENERATE_…) do not match.
const SECRETS=[
 ['private key',/-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/],
 ['Supabase secret API key',/sb_secret_[A-Za-z0-9_-]{20,}/],
 ['JSON Web Token (Supabase legacy keys are JWTs)',/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
 ['administrator password hash',/scrypt\$\d+\$\d+\$\d+\$[0-9a-f]{32}\$[0-9a-f]{128}/],
 ['GitHub token',/\bgh[pousr]_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,}/],
 ['Google OAuth client secret',/GOCSPX-[A-Za-z0-9_-]{20,}/],
 ['AWS access key',/\bAKIA[0-9A-Z]{16}\b/],
 ['server secret assigned a value',/^\s*(?:SUPABASE_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY|ADMIN_PASSWORD_HASH|ADMIN_SESSION_SECRET)\s*=\s*(?!YOUR_|GENERATE_|$)\S{8,}/m],
];
const scan=(text,where)=>{for(const [name,re] of SECRETS){const m=re.exec(text);if(m)findings.push(`${where}: ${name} (${m[0].slice(0,12)}…)`);}};
const isText=b=>!b.subarray(0,8000).includes(0);
const working=hasGit?git('ls-files','-z','-co','--exclude-standard').split('\0').filter(Boolean):prodFiles;
for(const f of new Set([...working,'src/learning.html'])){if(!existsSync(f))continue;const b=readFileSync(f);if(isText(b))scan(b.toString('utf8'),f);}
if(hasGit){
 const revs=git('rev-list','--all').split('\n').filter(Boolean);
 // git grep pre-filters cheaply (POSIX ERE); the full patterns above then confirm each hit.
 const pre=['PRIVATE KEY-----','sb_secret_','eyJ[A-Za-z0-9_-]{10,}[.]eyJ','scrypt[$][0-9]+[$]','gh[pousr]_[A-Za-z0-9]{36}','github_pat_','GOCSPX-','AKIA[0-9A-Z]{16}','(SUPABASE_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY|ADMIN_PASSWORD_HASH|ADMIN_SESSION_SECRET)[[:space:]]*='];
 for(let i=0;i<revs.length;i+=50){let out='';try{out=git('grep','-I','-E',...pre.flatMap(x=>['-e',x]),...revs.slice(i,i+50));}catch(e){if(e.status!==1)throw e;}
  for(const line of out.split('\n').filter(Boolean)){const [rev,file]=line.split(':',2);scan(line.slice(rev.length+file.length+2),`history ${rev.slice(0,8)}:${file}`);}}
}else findings.push('Git history not scanned: not a Git repository');

if(findings.length){console.error('Release check FAILED:\n- '+[...new Set(findings)].join('\n- '));process.exit(1);}
console.log(`Release checks passed: structure, production/test separation, ${hasGit?'working tree + build output + Git history':'working tree'} secret scan (${SECRETS.length} patterns). Pattern-based; not proof that no secret exists.`);
