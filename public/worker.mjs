import {execute} from './engine.mjs';
self.onmessage=async ({data:{id,request}})=>{try{const result=await execute(request,p=>postMessage({id,...p}));postMessage({id,result});}catch(e){postMessage({id,result:{kind:'unavailable',error:String(e?.message||e).slice(0,2000)}})}};
