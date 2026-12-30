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
const feed=JSON.parse(readFileSync(root+'data/feed.json'));const engine=createInterpreter({searchPlaces:createPlaceSearch({remoteEnabled:false,semanticSearch:async()=>[]}),placeDiscovery:createPlaceDiscovery()});
const cases=[
 ['outside airport',[['From Campus Hotel to Budapest airport please',{outside:'to'}],['Sorry, I meant Debrecen airport',{to:'osm:way/107430085',ready:true}]]],
 ['outside origin',[['I am in Nyiregyhaza and need to get to Debrecen Forum',{outside:'from'}],['Just the local part from Nagyallomas then',{to:'osm:way/135802973',ready:true,from:'debrecen:SP419'}]]],
 ['missing origin',[['Can you get me to the Aldi on Vinceller utca using tram 2?',{pending:'from'}],['Campus hotel, and keep walking under 800 metres',{to:'osm:way/485160554',ready:true,line:'2',walk:800}]]],
 ['typos',[[ 'From campuss hotell to the otemeto campus of unideb please',{to:'osm:way/243788375',ready:true}]]],
 ['wrong station',[[ 'From Campus Hotel to Keleti station',{outside:'to'}],['I mean the main train station here in Debrecen',{ready:true,name:'Nagyállomás'}]]],
 ['ambiguous campus',[[ 'From Nagyallomas to the university',{pending:'to'}],['The engineering one on Otemeto street',{to:'osm:way/243788375',ready:true}]]],
 ['unknown correction',[[ 'From Campus Hotel to Moonlight Unicorn Museum',{pending:'to',unknown:true}],['Never mind, go to Forum instead',{ready:true,to:'osm:way/135802973'}]]],
 ['outside destination',[[ 'From Nagyallomas to Hajduszoboszlo',{outside:'to'}],['Okay go to Debrecen airport instead',{ready:true,to:'osm:way/107430085'}]]],
 ['ambiguous shop',[[ 'From Campus Hotel to Lidl',{pending:'to'}],['The one on Faraktar street',{ready:true,to:'osm:way/1013768837'}]]],
 ['negated outside',[[ 'Not Budapest airport, I mean Debrecen airport. Starting at Campus Hotel',{ready:true,to:'osm:way/107430085'}]]],
 ['unseen foreign city',[[ 'I am at Campus Hotel. Can you take me to Vienna central station?',{outside:'to'}],['Then just Nagyallomas, thanks',{ready:true,to:'debrecen:SP419'}]]],
 ['unseen Hungarian outside',[[ 'A Campus Hoteltől szeretnék Szegedre menni',{outside:'to'}],['Akkor csak a Nagyállomásig',{ready:true,to:'debrecen:SP419'}]]],
 ['unseen branch ordinal',[[ 'From Campus Hotel to Lidl, use tram 2',{pending:'to'}],['The second one you mentioned please',{ready:true,to:'osm:way/245448337',line:'2'}]]],
 ['unseen wrong institution',[[ 'From Nagyallomas to Otemeto campus of the University of Szeged',{pending:'to',unknown:true}],['Sorry I meant Unideb, same campus',{ready:true,to:'osm:way/243788375'}]]],
 ['unseen preserved constraints',[[ 'I need to get to Forum by 16:30 tomorrow, with no more than 600 metres walking',{pending:'from'}],['Campus hotel. Actually make it 17:00',{ready:true,to:'osm:way/135802973',walk:600,time:'17:00',arrive:true}]]],
 ['unseen replacement',[[ 'From Campus Hotel to Lidl on Faraktar street using tram 2',{ready:true,to:'osm:way/1013768837',line:'2'}],['Actually the Aldi at Vinceller instead, still use that tram',{ready:true,to:'osm:way/485160554',line:'2'}]]]
];
let report=[],nextCase=0;
async function runCase([id,turns]){let context={},history=[];for(const [text,expected]of turns){let r;const failures=[];const started=Date.now();try{r=await engine(text,feed,context);
 if(expected.ready&& !r.ready)failures.push('unexpected clarification');
 if(expected.to&&r.to?.id!==expected.to&&r.to!==expected.to)failures.push('wrong destination');
 if(expected.from&&r.from?.id!==expected.from&&r.from!==expected.from)failures.push('wrong origin');
 if(expected.name&&r.to?.name!==expected.name)failures.push('wrong named destination');
 if(expected.pending&&r.clarification?.field!==expected.pending)failures.push('wrong pending field');
 if(expected.outside&&!r.choices?.some(c=>c.field===expected.outside&&c.status==='outside_area'))failures.push('outside city not identified');
 if(expected.outside&&(expected.outside==='from'?r.from:r.to))failures.push('outside place silently mapped');
 if(expected.unknown&&(r.to||r.ready||r.choices?.some(c=>c.candidates?.length||c.status==='outside_area')))failures.push('unfounded identity or misleading suggestions');
 if(expected.line&&![r.constraints?.requiredLine,...(r.constraints?.requiredLines||[])].includes(expected.line))failures.push('line lost');
 if(expected.walk&&r.constraints?.maxWalk!==expected.walk)failures.push('walk cap lost');
 if(expected.time&&r.time!==expected.time)failures.push('deadline clock lost');
 if(expected.arrive&&!r.constraints?.arriveBy)failures.push('arrive-by lost');
 if(r.choices?.some(c=>c.resolutionUnavailable||c.unavailable))failures.push('infrastructure/verification unavailable');
 history.push({role:'user',text},{role:'assistant',text:r.message||''});context={...r.conversation,recentMessages:history.slice(-6)};
 }catch(e){failures.push('provider error: '+e.message);}
 const row={id,text,expected,failures,ready:r?.ready,message:r?.message,from:r?.from,to:r?.to,intent:r?.conversation?.intent,ms:Date.now()-started};report.push(row);console.log(JSON.stringify(row));writeFileSync(root+'data/private/conversation-evaluation'+(selected?'-'+selected.replace(/[^a-z0-9]+/gi,'-'):'')+'.json',JSON.stringify(report,null,2));}}
const selected=process.argv.find(a=>a.startsWith('--case='))?.slice(7);const queue=selected?cases.filter(c=>c[0]===selected):cases;
await Promise.all([0,1].map(async()=>{while(nextCase<queue.length)await runCase(queue[nextCase++]);}));
console.log(JSON.stringify({passed:report.filter(r=>!r.failures.length).length,total:report.length}));
