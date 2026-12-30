// RETIRED: evaluates the superseded interpreter, not the conversational agent.
throw new Error('Retired interpreter evaluation. Use npm run eval:agent for the current model/tools/chat flow.');
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
if(!process.argv.includes('--live')){console.log('Run with --live to evaluate model, place IDs and timetable routes. This makes real API calls.');process.exit(0);}
mkdirSync(root+'data/private',{recursive:true});
import {createInterpreter} from '../server/ai.js';
import {createPlaceSearch} from '../server/places.js';
import {createPlaceDiscovery} from '../server/place-discovery.js';
import {createRouter} from '../server/router.js';
process.loadEnvFile(root+'.env');
const feed=JSON.parse(readFileSync(root+'data/feed.json')),router=createRouter(feed);
const cases=[
 ['reported','I want to go to the otemeto campus of unideb. my starting point is the bus stop at julia telep. I want to take tram 2 on my way there','osm:way/243788375','2'],
 ['engineering description','From Nagyállomás to the engineering faculty over on Otemeto road','osm:way/243788375'],
 ['campus translation','From Nagyállomás to the University of Debrecen campus on Otemeto street','osm:way/243788375'],
 ['institution abbreviation','From Nagyállomás to Uni Deb Otemeto campus','osm:way/243788375'],
 ['campus description','From Campus Hotel to that university campus on Kassai road','osm:relation/3295998'],
 ['organization qualifier','From Nagyállomás to Kassai campus of unideb','osm:relation/3295998'],
 ['shop branch','From Nagyállomás to the Aldi store over on Vinceller street','osm:way/485160554'],
 ['translated address','From Campus Hotel to Lidl on Faraktar street please','osm:way/1013768837'],
 ['relational shop','From Nagyállomás to Tesco near Segner tér','osm:way/120212084'],
 ['specific Tesco','From Nagyállomás to the big Tesco on Kishegyesi road','osm:way/120212084'],
 ['stadium description','From Nagyállomás to the football stadium up in Nagyerdei park','osm:relation/7245088'],
 ['terminal','From Nagyállomás to the passenger terminal at Debrecen airport','osm:way/107430085'],
 ['unknown','From Nagyállomás to CompletelyImaginaryMuseumXYZ',null],
 ['unknown street','From Nagyállomás to Lidl on CompletelyImaginaryStreetXYZ',null],
 ['wrong institution','From Nagyállomás to the Otemeto campus of the University of Szeged',null],
 ['campus relationship repeat','Please get me from Julia telep bus stop to Unideb Otemeto campus, via tram 2','osm:way/243788375','2']
];
let next=0,stages=[],calls=0;
const paced=async(...args)=>{const wait=Math.max(0,next-Date.now());next=Math.max(next,Date.now())+1900;if(wait)await new Promise(r=>setTimeout(r,wait));return fetch(...args);};
const engine=createInterpreter({env:{...process.env,NVIDIA_MODEL:process.env.AI_EVAL_MODEL||process.env.NVIDIA_MODEL},searchPlaces:createPlaceSearch({remoteEnabled:false,semanticSearch:async()=>[]}),placeDiscovery:createPlaceDiscovery(),fetcher:paced,onUsage:usage=>{calls++;stages.push(usage.stage);}});
const report=[];
for(const [id,text,expected,line] of cases){const failures=[];stages=[];const started=Date.now();let result,options=0;
 try{result=await engine(text,feed);if(expected){if(result.to?.id!==expected)failures.push('wrong/unresolved destination');if(!result.ready)failures.push('unexpected clarification');if(line&&!([result.constraints.requiredLine,...(result.constraints.requiredLines||[])].includes(line)))failures.push('required line omitted');
 if(result.ready){const query={from:result.from,to:result.to,date:'2026-12-28',time:'08:00',constraints:result.constraints};const planned=router.plan(query);options=planned.options.length;for(const option of planned.options)if(line&&!option.legs.some(l=>l.type==='ride'&&l.route.name===line))failures.push('returned route violates line');if(!options)failures.push('no route for a known feasible fixture');}
 }else{if(result.ready||result.to)failures.push('invented unsupported destination');if(!result.clarification)failures.push('missing honest clarification');if(result.choices?.some(c=>c.resolutionUnavailable))failures.push('lookup infrastructure failed instead of reaching a grounded result');}
 }catch(error){failures.push(error.message);}
 report.push({id,text,expected,failures,to:result?.to?.id,question:result?.clarification?.field,stages:[...stages],options,ms:Date.now()-started});writeFileSync(root+'data/private/e2e-evaluation.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report.at(-1)));
}
console.log(JSON.stringify({passed:report.filter(r=>!r.failures.length).length,total:report.length,calls}));
