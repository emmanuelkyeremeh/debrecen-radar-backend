// RETIRED: evaluates the superseded interpreter, not the conversational agent.
throw new Error('Retired interpreter evaluation. Use npm run eval:agent for the current model/tools/chat flow.');
import {readFileSync,writeFileSync,mkdirSync,renameSync,openSync,closeSync,unlinkSync,existsSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {conversationCases as builtInCases} from './eval/conversation-cases.js';
import {resolve} from 'node:path';
import {validateCases,assessTurn,snapshot,summarize,getPath} from './eval/conversation-oracle.js';
const root=fileURLToPath(new URL('../',import.meta.url));
const args=process.argv.slice(2),flag=name=>args.includes('--'+name),option=(name,fallback)=>args.find(a=>a.startsWith('--'+name+'='))?.slice(name.length+3)??fallback;
const number=(name,fallback,min=0,max=300000)=>{const value=Number(option(name,fallback));if(!Number.isInteger(value)||value<min||value>max)throw Error('Invalid --'+name);return value;};
const fixtures=option('fixtures');
const conversationCases=fixtures?JSON.parse(readFileSync(resolve(fixtures),'utf8')):builtInCases;
validateCases(conversationCases);
const split=option('split','all');if(!['all','development','holdout'].includes(split))throw Error('Unknown split');
const requested=option('case','').split(',').filter(Boolean),category=option('category','');
let selected=conversationCases.filter(c=>(split==='all'||c.split===split)&&(!requested.length||requested.includes(c.id))&&(!category||c.category===category));
for(const id of requested)if(!selected.some(c=>c.id===id))throw Error('Case not found in this selection: '+id);
if(option('order','balanced')==='requested'){if(!requested.length)throw Error('--order=requested needs --case');selected=requested.map(id=>selected.find(c=>c.id===id));}
if(option('order','balanced')==='balanced'){
 const buckets=new Map();for(const c of selected){if(!buckets.has(c.category))buckets.set(c.category,[]);buckets.get(c.category).push(c);}selected=[];while([...buckets.values()].some(b=>b.length))for(const b of buckets.values())if(b.length)selected.push(b.shift());
}
selected=selected.slice(number('offset',0,0,10000),number('offset',0,0,10000)+number('limit',selected.length,1,10000));if(!selected.length)throw Error('No cases selected');
const coverage=validateCases(selected);
if(!flag('live')){console.log(JSON.stringify({mode:'catalogue-only',...coverage,cases:selected.map(({id,category,type,split,turns})=>({id,category,type,split,turns:turns.length}))},null,2));process.exit(0);}
process.loadEnvFile(root+'.env');
const {createInterpreter,aiConfiguration}=await import('../server/ai.js');
const {createPlaceSearch}=await import('../server/places.js');
const {createPlaceDiscovery}=await import('../server/place-discovery.js');
const configuration=aiConfiguration();if(!['nvidia','gemini'].includes(configuration.provider)||!configuration.configured)throw Error('This live suite requires a configured NVIDIA or Gemini model');
const callGapMs=number('call-gap',45000),turnGapMs=number('turn-gap',60000),initialDelayMs=number('initial-delay',60000),maxTurns=number('max-turns',1000000,1,1000000);
const runId=option('run',new Date().toISOString().replace(/[:.]/g,'-'));if(!/^[a-zA-Z0-9_-]+$/.test(runId))throw Error('Invalid run ID');
const directory=root+'data/private/robustness';mkdirSync(directory,{recursive:true});
const path=directory+'/'+runId+'.json',markdown=directory+'/'+runId+'.md',lockPath=directory+'/live.lock';
const implementationHash=createHash('sha256');
function fingerprint(directory){for(const entry of readdirSync(directory,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){const path=directory+'/'+entry.name;if(entry.isDirectory())fingerprint(path);else if(entry.name.endsWith('.js'))implementationHash.update(path.slice(root.length)).update(readFileSync(path));}}
fingerprint(root+'server');const implementationSignature=implementationHash.digest('hex');
const signature=createHash('sha256').update(JSON.stringify(selected)).digest('hex'),feedText=readFileSync(root+'data/feed.json','utf8'),feedSignature=createHash('sha256').update(feedText).digest('hex');
let report;
if(flag('resume')){report=JSON.parse(readFileSync(path,'utf8'));if(report.signature!==signature||report.feedSignature!==feedSignature||report.model!==configuration.model||report.implementationSignature!==implementationSignature)throw Error('Cannot resume with different cases, feed, implementation or model');if(JSON.stringify(report.pacing)!==JSON.stringify({callGapMs,turnGapMs,initialDelayMs}))throw Error('Resume with the original pacing options');}
else{if(existsSync(path))throw Error('Run already exists; choose --resume or another --run');report={runId,signature,feedSignature,implementationSignature,provider:configuration.provider,model:configuration.model,startedAt:new Date().toISOString(),evaluationClock:new Date().toISOString(),pacing:{callGapMs,turnGapMs,initialDelayMs},caseIds:selected.map(c=>c.id),rows:[],calls:[],contexts:{},events:[]};}
let lock;try{lock=openSync(lockPath,'wx');writeFileSync(lock,JSON.stringify({pid:process.pid,runId,startedAt:new Date().toISOString()}));}catch{throw Error('A live robustness run holds '+lockPath+'. Check its process before removing a stale lock.');}
let nextCall=Date.now()+initialDelayMs,nextTurn=0,stopped=false,executed=0,stages=[];
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function save(){
 report.updatedAt=new Date().toISOString();report.summary=summarize(report,selected);writeFileSync(path+'.tmp',JSON.stringify(report,null,2));renameSync(path+'.tmp',path);
 const s=report.summary;const lines=[`# Conversation evaluation: ${runId}`,'',`Status: ${report.status||'running'}. Model: ${report.model}.`,`Executed ${s.executedTurns}/${s.totalTurns} turns; ${s.passedTurns} passed. Whole conversations passed: ${s.passedConversations}/${s.conversations}. Not run: ${s.notRun}.`,'','| Category | Passed conversations | Completed | Total |','| --- | ---: | ---: | ---: |',...Object.entries(s.categories).map(([name,g])=>`| ${name} | ${g.passed} | ${g.completed} | ${g.conversations} |`),'','## Failures',''];
 for(const row of report.rows.filter(r=>r.failures.length))lines.push(`- ${row.caseId}, turn ${row.turn+1}: ${row.failures.map(f=>f.kind+'/'+f.code+(f.detail?' ('+f.detail+')':'')).join('; ')}`);
 if(!report.rows.some(r=>r.failures.length))lines.push('None observed in executed turns. Unrun cases are not passes.');
 if(report.events.length)lines.push('','## Interruptions',...report.events.map(e=>`- ${e.at}: ${e.kind} ${e.status||''}`));
 writeFileSync(markdown,lines.join('\n')+'\n');
}
const pacedFetch=async(url,options)=>{
 if(stopped)throw Object.assign(Error('Evaluation stopped'),{status:429});
 const wait=configuration.provider==='gemini'?0:Math.max(0,nextCall-Date.now());if(wait)await pause(wait);
 const started=Date.now();let status;
 try{const response=await fetch(url,{...options,signal:AbortSignal.timeout(configuration.provider==='gemini'?90000:45000)});status=response.status;if(!response.ok&&configuration.provider==='gemini'){const rawError=await response.clone().json().catch(()=>({})),error=Array.isArray(rawError)?rawError[0]||{}:rawError;report.events.push({at:new Date().toISOString(),kind:'provider-diagnostic',status,code:error.error?.status,message:String(error.error?.message||error.message||'').replaceAll(process.env.GEMINI_API_KEY,'[redacted]').slice(0,600)});}if(flag('trace-structured')){const payload=await response.clone().json().catch(()=>null);let structured;try{structured=JSON.parse(payload?.choices?.[0]?.message?.content);}catch{}if(structured){const body=JSON.parse(options.body);(report.structuredTraces||=[]).push({call:report.calls.length,stage:body.response_format?.json_schema?.name,structured});}}if(status===429)stopped=true;return response;}
 finally{const ended=Date.now();nextCall=ended+callGapMs;report.calls.push({started,ended,status:status??null});save();}
};
const feed=JSON.parse(feedText),engine=createInterpreter({fetcher:pacedFetch,beforeModelCall:async()=>{const wait=Math.max(0,nextCall-Date.now());if(wait)await pause(wait);},now:()=>Date.parse(report.evaluationClock),searchPlaces:createPlaceSearch({remoteEnabled:false,semanticSearch:async()=>[]}),placeDiscovery:createPlaceDiscovery(),onUsage:({stage})=>stages.push(stage)});
try{
 report.status='running';save();
 outer:for(const c of selected){
  let context=report.contexts[c.id]||{},history=context.recentMessages||[];
  for(let turn=0;turn<c.turns.length;turn++){
   if(report.rows.some(r=>r.caseId===c.id&&r.turn===turn))continue;
   if(executed>=maxTurns){report.status='paused';break outer;}
   const wait=Math.max(0,nextTurn-Date.now());if(wait)await pause(wait);
   const {text,expect}=c.turns[turn],started=Date.now(),callStart=report.calls.length;stages=[];let result,failures;
   try{result=await engine(text,feed,context);failures=assessTurn(result,expect);}
   catch(error){report.events.push({at:new Date().toISOString(),kind:error.status===429?'rate-limit':error.providerUnavailable?'provider-unavailable':'evaluation-error',status:error.status??null,caseId:c.id,turn});report.status=error.status===429?'blocked-rate-limit':error.providerUnavailable?'blocked-provider':'blocked-evaluation';save();break outer;}
   if(stopped){report.events.push({at:new Date().toISOString(),kind:'rate-limit',status:429,caseId:c.id,turn});report.status='blocked-rate-limit';save();break outer;}
   const state=snapshot(result);
   if(c.type==='INV'){
    const baseline=report.rows.find(r=>r.family===c.family&&r.turn===turn&&r.caseId!==c.id&&!r.failures.length);
    if(baseline)for(const path of c.invariantPaths||[])if(JSON.stringify(getPath(state,path))!==JSON.stringify(getPath(baseline.state,path)))failures.push({kind:'metamorphic',code:'invariance-broken',detail:path});
   }
   const row={caseId:c.id,category:c.category,family:c.family,split:c.split,type:c.type,turn,text,expect,failures,state,ready:result.ready,pending:result.clarification?.field,message:result.message,stages:[...stages],calls:report.calls.length-callStart,ms:Date.now()-started};
   report.rows.push(row);executed++;
   history=[...history,{role:'user',text},{role:'assistant',text:result.message||''}].slice(-6);context={...result.conversation,recentMessages:history};report.contexts[c.id]=context;
   nextTurn=Date.now()+turnGapMs;save();console.log(JSON.stringify({caseId:c.id,turn:turn+1,passed:!failures.length,failures,stages:row.stages}));
  }
 }
 if(report.status==='running')report.status='completed';save();console.log(JSON.stringify({runId,status:report.status,...report.summary,providerCalls:report.calls.length,report:path}));
 if(report.status.startsWith('blocked'))process.exitCode=2;else if(report.rows.some(r=>r.failures.length))process.exitCode=1;
}finally{closeSync(lock);unlinkSync(lockPath);}
