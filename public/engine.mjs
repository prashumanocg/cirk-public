import {compile} from './compiler/index.js';
import WASI from './wasi/wasi.js';
import {Fd} from './wasi/fd.js';
import {File,OpenFile,ConsoleStdout} from './wasi/fs_mem.js';
import * as defs from './wasi/wasi_defs.js';
const enc=new TextEncoder(), limit=65536, fileLimit=1048576n;
// A flat ephemeral directory only. No host or browser-storage bindings.
class BoundedFile extends OpenFile {
 fd_allocate(o,n){return this.file.readonly||o<0n||n<0n||o+n>fileLimit?defs.ERRNO_NOSPC:super.fd_allocate(o,n)}
 fd_filestat_set_size(n){return this.file.readonly||n<0n||n>fileLimit?defs.ERRNO_NOSPC:super.fd_filestat_set_size(n)}
 fd_write(b){return this.file_pos+BigInt(b.length)>fileLimit?{ret:defs.ERRNO_NOSPC,nwritten:0}:super.fd_write(b)}
 fd_pwrite(b,o){return o<0n||o+BigInt(b.length)>fileLimit?{ret:defs.ERRNO_NOSPC,nwritten:0}:super.fd_pwrite(b,o)}
}
class Scratch extends Fd {
 constructor(fixtures){super();this.files=new Map();for(const [k,v] of Object.entries(fixtures||{})){if(!/^[\w.-]{1,80}$/.test(k)||k==='.'||k==='..'||typeof v!=='string'||enc.encode(v).length>65536||this.files.size>=16)throw Error('Invalid fixture');this.files.set(k,new File(enc.encode(v),{readonly:true}));}this.opens=0;this.created=this.files.size;}
 fd_prestat_get(){return {ret:0,prestat:defs.Prestat.dir('.')};}
 fd_fdstat_get(){return {ret:0,fdstat:new defs.Fdstat(defs.FILETYPE_DIRECTORY,0)};}
 path_open(_dir,path,oflags,rights,_inherit,flags){path=path.replace(/^\.\//,'');const fail=ret=>({ret,fd_obj:null});if(!/^[\w.-]{1,80}$/.test(path)||path==='.'||path==='..'||(oflags&defs.OFLAGS_DIRECTORY))return fail(defs.ERRNO_NOTCAPABLE);if(++this.opens>128)return fail(defs.ERRNO_MFILE);let f=this.files.get(path);if(!f){if(!(oflags&defs.OFLAGS_CREAT))return fail(defs.ERRNO_NOENT);if(this.created>=16)return fail(defs.ERRNO_NOSPC);this.created++;f=new File(new Uint8Array());this.files.set(path,f);}else if(oflags&defs.OFLAGS_EXCL)return fail(defs.ERRNO_EXIST);if(f.readonly&&(oflags&defs.OFLAGS_TRUNC||rights&BigInt(defs.RIGHTS_FD_WRITE)))return fail(defs.ERRNO_PERM);if(oflags&defs.OFLAGS_TRUNC)f.data=new Uint8Array();let fd=new BoundedFile(f);if(flags&defs.FDFLAGS_APPEND)fd.fd_seek(0n,defs.WHENCE_END);return {ret:0,fd_obj:fd};}
 path_filestat_get(_flags,path){const f=this.files.get(path.replace(/^\.\//,''));return f?{ret:0,filestat:f.stat()}:{ret:defs.ERRNO_NOENT,filestat:null};}
 // No delete/recreate churn or directory traversal. Restrict unlink to an existing writable file; count total opens.
 path_unlink_file(path){const k=path.replace(/^\.\//,''),f=this.files.get(k);if(!f)return defs.ERRNO_NOENT;if(f.readonly)return defs.ERRNO_PERM;this.files.delete(k);return 0;}
}
export function compare(actual,c){const a=actual.replace(/\r\n/g,'\n'),b=String(c.expected??'').replace(/\r\n/g,'\n');if(c.compare==='exact')return a===b;if(c.compare==='numeric'){const x=a.trim().split(/\s+/),y=b.trim().split(/\s+/);return x.length===y.length&&x.every((v,i)=>v!==''&&y[i]!==''&&Number.isFinite(+v)&&Number.isFinite(+y[i])&&Math.abs(+v-+y[i])<=Math.max(c.absTol||1e-6,(c.relTol||1e-6)*Math.abs(+y[i])));}return a.trim().split('\n').map(s=>s.trim().replace(/[ \t]+/g,' ')).join('\n')===b.trim().split('\n').map(s=>s.trim().replace(/[ \t]+/g,' ')).join('\n');}
export async function execute(request,emit=()=>{}){
 const {source,cases,header,helperSource,headerName='helper.h',helperName='helper.c'}=request;
 if(typeof source!=='string'||enc.encode(source).length>200000||typeof header==='string'&&enc.encode(header).length>100000||typeof helperSource==='string'&&enc.encode(helperSource).length>200000||!Array.isArray(cases)||!cases.length||cases.length>32)throw Error('Source or test limit exceeded');
 if(!/^[\w-]+\.h$/.test(headerName)||! /^[\w-]+\.c$/.test(helperName)||helperName==='main.c')throw Error('Invalid source filename');
 if(cases.some(c=>typeof c.input!=='string'||enc.encode(c.input).length>65536))throw Error('Input limit exceeded');
 emit({phase:'compiling'});
 const flags=['-std=c17','-O0','-Wall','-Wextra','-Wpedantic','-Wl,--max-memory=67108864'];
 const extraFiles=typeof header==='string'?{['/studio/'+headerName]:header}:undefined;if(extraFiles)flags.push('-I/studio');
 const built=await compile({source,fileName:'main.c',flags,extraFiles,helperSource,helperName});
 if(!built.module)return {kind:built.stage||'compile',diagnostics:built.compileOutput};
 const samples=[];
 for(let i=0;i<cases.length;i++){
  const c=cases[i];emit({phase:'running',index:i});const streams=[[],[]];let size=0;
  const capture=(b,ch)=>{size+=b.length;if(size>limit)throw Error('Output limit exceeded (64 KiB combined)');streams[ch].push(b.slice());};
  const fds=[new BoundedFile(new File(enc.encode(c.input),{readonly:true})),new ConsoleStdout(b=>capture(b,0)),new ConsoleStdout(b=>capture(b,1)),new Scratch(c.fixtures)];
  const wasi=new WASI(['program'],[],fds,{debug:false});let status=null,error=null;
  try{const instance=await WebAssembly.instantiate(built.module,{wasi_snapshot_preview1:wasi.wasiImport});status=wasi.start(instance);}catch(e){error=String(e?.message||e).slice(0,1000)}
  const [output,stderr]=streams.map(a=>{const d=new TextDecoder();return a.map(x=>d.decode(x,{stream:true})).join('')+d.decode()});
  samples.push({output,stderr,status,error,pass:!error&&status===(c.exit??0)&&compare(output,c)});
 }
 return {kind:'results',diagnostics:built.compileOutput,samples};
}
