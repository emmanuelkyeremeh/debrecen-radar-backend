// RETIRED: evaluates the superseded interpreter, not the conversational agent.
throw new Error('Retired interpreter evaluation. Use npm run eval:agent for the current model/tools/chat flow.');
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
if(!process.argv.includes('--live')){console.log('Run with --live to test real NVIDIA multi-turn conversations. This makes API calls.');process.exit(0);}
// Dialogue-state evaluation informed by SGD and MultiWOZ; prompts are original local fixtures.
// https://research.google/pubs/towards-scalable-multi-domain-conversational-agents/
// https://aclanthology.org/2022.sigdial-1.34/
const root=fileURLToPath(new URL('../',import.meta.url));
mkdirSync(root+'data/private',{recursive:true});
process.loadEnvFile(root+'.env');
const {createInterpreter}=await import(root+'server/ai.js');const {createPlaceSearch}=await import(root+'server/places.js');const {createPlaceDiscovery}=await import(root+'server/place-discovery.js');
const delayOption=(name,fallback)=>{const raw=process.argv.find(a=>a.startsWith('--'+name+'='))?.split('=')[1];const value=raw===undefined?fallback:Number(raw);if(!Number.isFinite(value)||value<0||value>300000)throw Error('Invalid '+name+' delay');return value;};
const callGapMs=delayOption('call-gap',45000),turnGapMs=delayOption('turn-gap',60000),initialDelayMs=delayOption('initial-delay',60000);
let blocked=false,nextProviderCall=Date.now()+initialDelayMs,nextTurn=0,calls=0;
const callLog=[];
const pacedFetch=async(url,options)=>{
 const wait=Math.max(0,nextProviderCall-Date.now());if(wait)await new Promise(r=>setTimeout(r,wait));
 const started=Date.now();calls++;let status;
 try{
  // Pacing is outside the actual HTTP timeout. Waiting to send is not a
  // provider timeout, and the original timer may expire during the pause.
  const response=await fetch(url,{...options,signal:AbortSignal.timeout(45000)});status=response.status;
  if(process.argv.includes('--trace-structured')){const payload=await response.clone().json().catch(()=>null);const content=payload?.choices?.[0]?.message?.content;let structured;try{structured=JSON.parse(content);}catch{}if(structured){const body=JSON.parse(options.body);writeFileSync(root+'data/private/edge-structured-'+calls+'.json',JSON.stringify({stage:body.response_format?.json_schema?.name,structured},null,2));}}
if(status===429)blocked=true;return response;
 }finally{const ended=Date.now();nextProviderCall=ended+callGapMs;callLog.push({started,ended,status});writeFileSync(root+'data/private/edge-call-timing.json',JSON.stringify({callGapMs,turnGapMs,initialDelayMs,calls:callLog},null,2));}
};
const feed=JSON.parse(readFileSync(root+'data/feed.json'));const engine=createInterpreter({fetcher:pacedFetch,searchPlaces:createPlaceSearch({remoteEnabled:false,semanticSearch:async()=>[]}),placeDiscovery:createPlaceDiscovery()});
const cases=[
 ['vague near known landmark',[["I'm somewhere around Campus Hotel, not actually at it. I need Forum",{pending:'from',noFrom:true}],["Use Campus Hotel itself as the starting point",{ready:true,to:'osm:way/135802973'}]]],
 ['neither endpoint',[["Can you plan me a trip?",{pending:'from'}],["Campus Hotel",{pending:'to'}],["Forum please",{ready:true,to:'osm:way/135802973'}]]],
 ['only origin',[["I'm at Campus Hotel and want to catch a tram somewhere",{pending:'to'}],["Forum",{ready:true,to:'osm:way/135802973'}]]],
 ['only destination',[["Get me to Forum",{pending:'from'}],["Nagyallomas",{ready:true,from:'debrecen:SP419',to:'osm:way/135802973'}]]],
 ['vague origin',[["I'm somewhere near the university, not sure which street. Need to get to Forum",{pending:'from',noFrom:true}],["Actually I'm at Campus Hotel",{ready:true,to:'osm:way/135802973'}]]],
 ['here requires supplied start',[["Take me from here to Forum",{pending:'from',noFrom:true}],["I'm at Campus Hotel",{ready:true,to:'osm:way/135802973'}]]],
 ['invented both',[["fart square to ballsack avenue",{pending:'from',noFrom:true,noTo:true}],["Fine, start at Campus Hotel",{pending:'to',noTo:true}],["Forum instead",{ready:true,to:'osm:way/135802973'}]]],
 ['invented origin',[["From Fart Square to Forum",{pending:'from',noFrom:true}],["Nagyallomas then",{ready:true,to:'osm:way/135802973'}]]],
 ['invented destination',[["From Campus Hotel to Ballsack Avenue",{pending:'to',noTo:true}],["I made it up. Go to Forum",{ready:true,to:'osm:way/135802973'}]]],
 ['two independent trips',[["Plan two separate trips: Campus Hotel to Forum tomorrow at 8am using tram 2, and Debrecen airport to Nagyallomas tomorrow at 6pm",{pending:'journeys',noFrom:true,noTo:true}],["The second one first",{ready:true,from:'osm:way/107430085',to:'debrecen:SP419',time:'18:00',noLines:true}],["Now the first trip please",{ready:true,to:'osm:way/135802973',time:'08:00',line:'2'}]]],
 ['two travellers',[["I need Campus Hotel to Forum using tram 2. My friend needs Debrecen airport to Nagyallomas. We are both leaving now",{pending:'journeys',noFrom:true,noTo:true}],["Mine first please",{ready:true,to:'osm:way/135802973',line:'2'}],["Now my friend's trip",{ready:true,from:'osm:way/107430085',to:'debrecen:SP419',noLines:true}]]],
 ['ordered stops are one trip',[["From Campus Hotel, go to Forum first, then Debrecen airport",{ready:true,to:'osm:way/107430085',visits:1}]]],
 ['vague both',[["Somewhere near the uni to that big shop",{pending:'from',noFrom:true,noTo:true}]]]
];
const moreCases=[
 ['separate trips retain edits',[
 ["Plan two separate journeys: Campus Hotel to Forum tomorrow at 8am using tram 2; and Debrecen airport to Nagyallomas tomorrow at 6pm",{pending:'journeys',noFrom:true,noTo:true,tripCount:2}],
 ["The first one",{ready:true,to:'osm:way/135802973',time:'08:00',line:'2'}],
 ["Keep the walking under 600 metres for this trip",{ready:true,to:'osm:way/135802973',time:'08:00',line:'2',walk:600}],
 ["Now the airport trip",{ready:true,to:'debrecen:SP419',from:'osm:way/107430085',time:'18:00',noLines:true,noWalk:true}],
 ["Back to my first trip please",{ready:true,to:'osm:way/135802973',time:'08:00',line:'2',walk:600}]]],
 ['here after location removal',[
 ["Get me from here to Forum, I don't want to give browser permissions",{pending:'from',noFrom:true}],
 ["I can't share my location",{pending:'from',noFrom:true}],
 ["I'm at Nagyallomas",{ready:true,to:'osm:way/135802973',from:'debrecen:SP419'}]]],
 ['reverse direction in context',[
 ["From Campus Hotel to Forum on 2026-12-28 at 09:00, use tram 2",{ready:true,to:'osm:way/135802973',time:'09:00',line:'2'}],
 ["Actually the other way round. Keep the time and tram requirement",{ready:true,from:'osm:way/135802973',name:'Campus Hotel',time:'09:00',line:'2'}]]],
 ['cancel requirement without banning',[
 ["From Campus Hotel to Forum, I want to ride both trams",{ready:true,requiredLines:['1','2']}],
 ["I don't need line 1 anymore. Keep line 2 required, but it's fine if line 1 is used",{ready:true,to:'osm:way/135802973',requiredLines:['2'],notExcluded:['1'],maxImpliedTrams:1}]]],
 ['contradiction then correction',[
 ["Trams only from Nagyallomas to Forum, but take at least one bus",{pending:'requirements'}],
 ["Forget trams only. Buses and trams are both okay",{ready:true,to:'osm:way/135802973',minBus:1}]]],
 ['remove one intermediate visit',[
 ["From Campus Hotel, visit Forum, then Nagytemplom, then finish at Debrecen airport",{ready:true,to:'osm:way/107430085',visits:2}],
 ["Skip the first stop, keep everything else",{ready:true,to:'osm:way/107430085',visits:1,visitQueries:['Nagytemplom']}]]],
 ['correct invented destination with origin retained',[
 ["From Campus Hotel to Captain Underpants Station. Walk no more than 800 metres",{pending:'to',noTo:true}],
 ["Not that station, I meant Forum. Same starting point",{ready:true,to:'osm:way/135802973',fromName:'Campus Hotel',walk:800}]]],
 ['missing destination with a deadline',[
 ["I'm at Campus Hotel. I need to arrive by 16:30 tomorrow, less walking if possible",{pending:'to'}],
 ["The Aldi on Vinceller street",{ready:true,to:'osm:way/485160554',time:'16:30',arrive:true}]]]
];
cases.push(...moreCases);
let report=[],nextCase=0;
async function runCase([id,turns]){let context={},history=[];for(const [text,expected]of turns){const wait=Math.max(0,nextTurn-Date.now());if(wait)await new Promise(r=>setTimeout(r,wait));let r;const failures=[];const started=Date.now();try{r=await engine(text,feed,context);
 if(expected.tripCount!==undefined&&r.conversation?.tripQueue?.requests?.length!==expected.tripCount)failures.push('separate trips lost');
 if(expected.fromName&&r.from?.name!==expected.fromName)failures.push('wrong named origin');
 if(expected.noWalk&&r.constraints?.maxWalk!==undefined)failures.push('walking cap leaked between trips');
 if(expected.requiredLines&&JSON.stringify([...(r.constraints?.requiredLines||[])].sort())!==JSON.stringify([...expected.requiredLines].sort()))failures.push('incorrect required line set');
 if(expected.notExcluded?.some(line=>r.constraints?.excludedLines?.includes(line)))failures.push('cancelled requirement became a ban');
 if(expected.maxImpliedTrams!==undefined&&(r.constraints?.minTramRides||0)>expected.maxImpliedTrams)failures.push('stale derived ride count retained');
 if(expected.minBus!==undefined&&r.constraints?.minBusRides!==expected.minBus)failures.push('bus requirement lost');
 const fold=s=>String(s||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
 if(expected.visitQueries&&JSON.stringify(r.conversation?.intent?.visits?.map(v=>fold(v.query)))!==JSON.stringify(expected.visitQueries.map(fold)))failures.push('wrong intermediate visit retained');
 if(/browser location|use your location|enable.*location/i.test(r.clarification?.en||''))failures.push('suggested removed browser location');
 if(expected.noFrom&&r.from)failures.push('invented or overconfident origin');
 if(expected.noTo&&r.to)failures.push('invented or overconfident destination');
 if(expected.location&&!r.useLocation)failures.push('location request lost');
 if(expected.visits!==undefined&&r.intent?.visits?.length!==expected.visits&&r.conversation?.intent?.visits?.length!==expected.visits)failures.push('wrong visit count');
 if(expected.ready&& !r.ready)failures.push('unexpected clarification');
 if(expected.to&&r.to?.id!==expected.to&&r.to!==expected.to)failures.push('wrong destination');
 if(expected.from&&r.from?.id!==expected.from&&r.from!==expected.from)failures.push('wrong origin');
 if(expected.name&&r.to?.name!==expected.name)failures.push('wrong named destination');
 if(r.reviewUnavailable||r.message?.includes('finish verifying'))failures.push('requirement verification unavailable');
 if(expected.pending&&r.clarification?.field!==expected.pending)failures.push('wrong pending field');
 if(expected.outside&&!r.choices?.some(c=>c.field===expected.outside&&c.status==='outside_area'))failures.push('outside city not identified');
 if(expected.outside&&(expected.outside==='from'?r.from:r.to))failures.push('outside place silently mapped');
 if(expected.unknown&&(r.to||r.ready||r.choices?.some(c=>c.candidates?.length||c.status==='outside_area')))failures.push('unfounded identity or misleading suggestions');
 if(expected.noLines&&(r.constraints?.requiredLine||r.constraints?.requiredLines?.length))failures.push('another trip line requirement leaked');
 if(expected.line&&![r.constraints?.requiredLine,...(r.constraints?.requiredLines||[])].includes(expected.line))failures.push('line lost');
 if(expected.walk&&r.constraints?.maxWalk!==expected.walk)failures.push('walk cap lost');
 if(expected.time&&r.time!==expected.time)failures.push('deadline clock lost');
 if(expected.arrive&&!r.constraints?.arriveBy)failures.push('arrive-by lost');
 if(r.choices?.some(c=>c.resolutionUnavailable||c.unavailable))failures.push('infrastructure/verification unavailable');
 history.push({role:'user',text},{role:'assistant',text:r.message||''});context={...r.conversation,recentMessages:history.slice(-6)};
 }catch(e){if(e.status===429)blocked=true;failures.push('provider error: '+e.message);}
 nextTurn=Date.now()+turnGapMs;
 const row={id,text,expected,failures,ready:r?.ready,message:r?.message,from:r?.from,to:r?.to,intent:r?.conversation?.intent,ms:Date.now()-started};report.push(row);console.log(JSON.stringify(row));writeFileSync(root+'data/private/edge-evaluation'+(selected?'-'+selected.replace(/[^a-z0-9]+/gi,'-'):process.argv.includes('--more')?'-more':'')+'.json',JSON.stringify(report,null,2));if(blocked)break;}}
const selected=process.argv.find(a=>a.startsWith('--case='))?.slice(7);const queue=selected?cases.filter(c=>c[0]===selected):process.argv.includes('--more')?moreCases:cases;
await Promise.all([0].map(async()=>{while(!blocked&&nextCase<queue.length)await runCase(queue[nextCase++]);}));
console.log(JSON.stringify({passed:report.filter(r=>!r.failures.length).length,total:report.length,notRun:queue.reduce((n,c)=>n+c[1].length,0)-report.length,blockedByProvider:blocked,providerCalls:calls,callGapMs,turnGapMs,initialDelayMs}));
