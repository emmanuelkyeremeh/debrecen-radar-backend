// RETIRED: replaced by the 50-conversation human suite.
throw new Error('Retired evaluation. Run npm run eval:agent for the human50 catalogue; add --live --batch=1 to execute.');
import {readFileSync,writeFileSync,openSync,closeSync,unlinkSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
const cases=JSON.parse(readFileSync(process.env.EVAL_CASES||new URL('./cases.json',import.meta.url))),base=process.env.EVAL_BASE||'http://127.0.0.1:3001',out=process.env.EVAL_OUTPUT||'/tmp/debrecen-adversarial-agent.json';
const lock=out+'.lock'; let lockFd;try{lockFd=openSync(lock,'wx',0o600);writeFileSync(lockFd,String(process.pid));}catch{throw Error('Evaluation lock exists: '+lock+'; do not overlap live runs.');}process.on('exit',()=>{if(lockFd!==undefined){closeSync(lockFd);try{unlinkSync(lock);}catch{}}});
const session=await fetch(base+'/api/session',{method:'POST'}).then(r=>r.json());if(!session.token)throw Error('No session');
const report={startedAt:new Date().toISOString(),method:'Sequential real /api/chat calls; shared server account gate; 3s between turns; no retries.',cases:[]};let stopped=false;
const save=()=>writeFileSync(out,JSON.stringify(report,null,2));
for(const c of cases){if(stopped)break;const conversationId=randomUUID(),entry={...c,conversationId,turns:[]};report.cases.push(entry);
 for(const text of c.turns){const start=performance.now();try{
 const response=await fetch(base+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/x-ndjson',Authorization:'Bearer '+session.token},body:JSON.stringify({conversationId,text,language:'en'}),signal:AbortSignal.timeout(180000)});
 const raw=await response.text();let frames;try{frames=raw.trim().split('\n').map(l=>JSON.parse(l));}catch{throw Error('Invalid response framing');}const err=frames.find(f=>f.type==='error');const data=frames.find(f=>f.type==='result')?.data;
 if(err||!response.ok||!data){entry.turns.push({text,error:err?.error||'HTTP '+response.status,status:err?.status||response.status,wallMs:Math.round(performance.now()-start)});stopped=true;break;}
 const checks=[];for(const o of data.result?.options||[]){if(!o.legs?.length)checks.push('Route missing legs');if(o.arrival<o.departure)checks.push('Arrival before departure');if(data.result?.tour?.window){const [h,m]=data.result.tour.window.end.split(':').map(Number);let end=h*3600+m*60;const [sh,sm]=data.result.tour.window.start.split(':').map(Number);if(end<=sh*3600+sm*60)end+=86400;if(o.arrival>end)checks.push('Tour deadline exceeded');if(o.tour?.returnsToStart===false&&data.result.tour.returnAssumption===true)checks.push('Required tour return omitted');}if(data.query?.constraints?.maxWalk!=null&&o.walk>data.query.constraints.maxWalk+1)checks.push('Walking cap exceeded');}
 if(data.selectedRouteId&&!/^option-[1-9][0-9]*$/.test(data.selectedRouteId))checks.push('Invalid selected route ID');if(data.selectedRouteId&&Number(data.selectedRouteId.split('-')[1])>(data.result?.options?.length||0))checks.push('Selected route missing from render result');
 let trace;try{const key=createHash('sha256').update(session.token+'|'+conversationId).digest('hex');trace=JSON.parse(readFileSync(process.env.EVAL_TRACE_DIRECTORY ? process.env.EVAL_TRACE_DIRECTORY+'/attempt-'+key+'.json' : new URL('../../data/private/conversations/attempt-'+key+'.json',import.meta.url)));}catch{}
 entry.turns.push({text,message:data.message,wallMs:Math.round(performance.now()-start),timing:data.timing,state:data.state,query:data.query,selectedRouteId:data.selectedRouteId,clearPlan:data.clearPlan,trips:data.trips,notices:data.notices,incomplete:data.incomplete,options:(data.result?.options||[]).map(o=>({departure:o.departure,arrival:o.arrival,walk:o.walk,transfers:o.transfers,totalSeconds:o.totalSeconds,lines:o.legs.filter(l=>l.type==='ride').map(l=>l.route?.name),tour:o.tour})),tour:data.result?.tour,checks,trace:trace?.turn});
 console.log(JSON.stringify({case:c.id,turn:entry.turns.length,ms:entry.turns.at(-1).wallMs,calls:data.timing?.modelCalls,options:data.result?.options?.length||0,checks}));save();await pause(3000);
 }catch(e){entry.turns.push({text,error:e.message});stopped=true;save();break;}}
 save();}
report.finishedAt=new Date().toISOString();report.stoppedEarly=stopped;save();console.log('Saved '+out);
