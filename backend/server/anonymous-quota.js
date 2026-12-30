import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import path from 'node:path';
export function createQuota({directory,now=Date.now,limit=100}) {
 mkdirSync(directory,{recursive:true});
 const secretPath=path.join(directory,'secret');let secret;
 try{secret=readFileSync(secretPath,'utf8');}catch{secret=randomUUID()+randomUUID();writeFileSync(secretPath,secret,{mode:0o600});}
 const file=path.join(directory,'usage.json');let records={};try{records=JSON.parse(readFileSync(file,'utf8'));}catch{}
 const sign=id=>createHmac('sha256',secret).update(id).digest('hex');
 const subject=token=>{const [id,sig='']=String(token||'').split('.');const expected=sign(id||'');return /^[a-f0-9-]{36}$/.test(id||'')&&/^[a-f0-9]{64}$/.test(sig)&&timingSafeEqual(Buffer.from(sig),Buffer.from(expected))?id:null;};
 const day=()=>new Date(now()).toISOString().slice(0,10);
 const pending=new Map();
 const status=id=>({provider:'nvidia',limit,remaining:Math.max(0,limit-(records[day()+':'+id]||0)-(pending.get(id)||0)),resetAt:new Date(Date.parse(day()+'T00:00:00Z')+86400000).toISOString()});
 const save=()=>{records=Object.fromEntries(Object.entries(records).filter(([key])=>key.startsWith(day()+':')));writeFileSync(file+'.tmp',JSON.stringify(records),{mode:0o600});renameSync(file+'.tmp',file);};
 return {validate(token){if(!subject(token))throw Object.assign(new Error('Please refresh your browser session.'),{status:401});return token;},session(token){let id=subject(token);if(!id){id=randomUUID();token=id+'.'+sign(id);}return {token,quota:status(id)};},begin(token){const id=subject(token);if(!id)throw Object.assign(new Error('Please refresh your browser session.'),{status:401});if(status(id).remaining<=0)throw Object.assign(new Error('You have used today’s 100 AI messages. Manual trip planning is still available.'),{status:429,quota:status(id)});const key=day()+':'+id;pending.set(id,(pending.get(id)||0)+1);let done=false;return {finish(charge){if(done)return status(id);done=true;const remaining=Math.max(0,(pending.get(id)||1)-1);if(remaining)pending.set(id,remaining);else pending.delete(id);if(charge){records[key]=(records[key]||0)+1;save();}return status(id);}};}};
}
