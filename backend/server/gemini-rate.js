import {mkdirSync,readFileSync,writeFileSync,renameSync,openSync,closeSync,unlinkSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const pacific=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'});
export function nextPacificDay(now){
 const [y,m,d]=pacific.format(new Date(now)).split('-').map(Number),target=Date.UTC(y,m-1,d+1);let result=target;
 const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 for(let i=0;i<3;i++){const p=Object.fromEntries(fmt.formatToParts(new Date(result)).map(p=>[p.type,p.value]));const offset=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second)-result;result=target-offset;}
 return result;
}
const limited=(message,retryAt,status=429)=>Object.assign(Error(message),{status,providerUnavailable:true,retryAt});
// Shared by the dev server and live evaluations. Reservations survive restarts.
// This bounds our traffic; other applications using the Google project remain
// outside this ledger, and provider capacity is not guaranteed by Google.
export function createGeminiGate({directory=fileURLToPath(new URL('../data/private/',import.meta.url)),rpm=3,tpm=20000,rpd=16,label='Gemini',fileName='gemini-rate.json',now=()=>Date.now(),sleep=pause}={}){
 if(!Number.isInteger(rpm)||rpm<1||!Number.isInteger(tpm)||tpm<1||!Number.isInteger(rpd)||rpd<1)throw Error(`Invalid ${label} rate configuration`);
 mkdirSync(directory,{recursive:true});const path=join(directory,fileName),lock=path+'.lock';
 async function transaction(fn){
  let fd;
  for(let n=0;n<40;n++){
   try{fd=openSync(lock,'wx',0o600);writeFileSync(fd,String(process.pid));break;}
   catch(error){if(error.code!=='EEXIST')throw error;
    try{const pid=Number(readFileSync(lock,'utf8'));if(Number.isInteger(pid)&&pid>0){try{process.kill(pid,0);}catch(e){if(e.code==='ESRCH')unlinkSync(lock);}}else if(Date.now()-statSync(lock).mtimeMs>10000)unlinkSync(lock);}catch{}
    await sleep(50);
   }
  }
  if(fd===undefined)throw Error(`${label} is busy. Please try again shortly.`);
  try{
   let data;try{data=JSON.parse(readFileSync(path,'utf8'));}catch(e){if(e.code!=='ENOENT')throw Error(`${label} rate state could not be read; no request was sent.`);data={models:{}};}
   if(!data.models||typeof data.models!=='object')throw Error(`${label} rate state is invalid; no request was sent.`);
   const result=fn(data);const tmp=path+'.tmp';writeFileSync(tmp,JSON.stringify(data),{mode:0o600});renameSync(tmp,path);return result;
  }finally{closeSync(fd);unlinkSync(lock);}
 }
 return {
  async reserve(model,inputTokens){
   if(!Number.isInteger(inputTokens)||inputTokens<1||inputTokens>tpm)throw Error(`This trip description exceeds the configured ${label} token budget.`);
   for(;;){
    const wait=await transaction(data=>{
     const at=now(),day=pacific.format(new Date(at));let state=data.models[model];
     if(!state)state=data.models[model]={day,count:0,calls:[],nextStart:0,blockedUntil:0};
     if(state.day!==day){state.day=day;state.count=0;}
     if(state.blockedUntil>at)throw limited(state.blockedStatus===503?`${label} is temporarily busy. Please try again shortly.`:`${label} is cooling down after a provider limit. Please try again later.`,state.blockedUntil,state.blockedStatus||429);
     if(state.count>=rpd)throw limited(`The configured ${label} daily request budget has been reached.`,nextPacificDay(at));
     state.calls=state.calls.filter(c=>c.at>at-60000);
     let due=Math.max(at,state.nextStart||0),tokens=state.calls.reduce((sum,c)=>sum+c.tokens,0);
     if(state.calls.length>=rpm)due=Math.max(due,state.calls[state.calls.length-rpm].at+60001);
     for(const c of state.calls){if(tokens+inputTokens<=tpm)break;due=Math.max(due,c.at+60001);tokens-=c.tokens;}
     if(due>at)return due-at;
     state.count++;state.calls.push({at,tokens:inputTokens});state.nextStart=at+Math.ceil(60000/rpm)+100;return 0;
    });
    if(!wait)return;await sleep(Math.min(wait,60000));
   }
  },
  async block(model,{retryAfterMs=60000,daily=false,status=429}={}){
   return transaction(data=>{const at=now();const state=data.models[model]||={day:pacific.format(new Date(at)),count:0,calls:[],nextStart:0,blockedUntil:0};state.blockedStatus=status;state.blockedUntil=Math.max(state.blockedUntil||0,daily?nextPacificDay(at):at+Math.max(60000,retryAfterMs));return state.blockedUntil;});
  }
 };
}
