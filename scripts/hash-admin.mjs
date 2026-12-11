import {hashPassword} from '../server/security.mjs';
import {stdin,stdout} from 'node:process';
if(!stdin.isTTY)throw Error('Run in an interactive terminal.');
stdout.write('Administrator password (input hidden): ');stdin.setRawMode(true);stdin.resume();let password='';
stdin.on('data',async b=>{for(const ch of b.toString()){if(ch==='\u0003'){stdin.setRawMode(false);process.exit(130);}if(ch==='\r'||ch==='\n'){stdin.setRawMode(false);stdin.pause();stdin.removeAllListeners('data');stdout.write('\n');if(password.length<16||password.length>256)throw Error('Use 16–256 characters.');console.log(await hashPassword(password));password='';return;}if(ch==='\u007f')password=password.slice(0,-1);else if(password.length<256)password+=ch;}});
