// Browser selection for local and CI runs. Order: BROWSER_PATH, installed Chrome, Playwright's Chromium.
import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
export async function launch(options={}){
 const attempts=[];
 if(process.env.BROWSER_PATH)attempts.push({executablePath:process.env.BROWSER_PATH});
 attempts.push({channel:'chrome'},{});
 let last;for(const a of attempts){try{return await chromium.launch({headless:true,...a,...options});}catch(e){last=e;}}
 throw last;
}
// The private template exactly as the server assembles it, with a synthetic boot record.
export function template(boot){
 const read=f=>readFileSync(new URL('../../src/'+f,import.meta.url),'utf8');
 let h=read('shell.html');for(const [k,f] of Object.entries({CURRICULUM:'curriculum.json',PROJECTS:'projects.json',CSS:'learning.css',JS:'learning.js'}))h=h.replace('@@'+k+'@@',()=>read(f));
 h=h.replace('/*@@HOST_SYNC@@*/',()=>read('host-sync.js'));
 return h.replace('<!--HOST_BOOT-->',`<script id="host-boot" type="application/json">${JSON.stringify(boot).replace(/</g,'\\u003c')}</script>`);
}
// Serve the template from a loopback origin (secure context, like the real app) without a server.
export async function openApp(page,boot,origin='http://localhost:4173'){
 await page.route(origin+'/app',r=>r.fulfill({status:200,contentType:'text/html; charset=utf-8',body:template(boot)}));
 await page.goto(origin+'/app',{waitUntil:'load'});
}
