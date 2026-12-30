// RETIRED: evaluates the superseded interpreter, not the conversational agent.
throw new Error('Retired interpreter evaluation. Use npm run eval:agent for the current model/tools/chat flow.');
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
if(!process.argv.includes('--live')){console.log('Run with --live to evaluate against the configured AI provider. This makes real model calls.');process.exit(0);}
mkdirSync(new URL('../data/private/',import.meta.url),{recursive:true});
import {createInterpreter} from '../server/ai.js';
import {createPlaceSearch} from '../server/places.js';
process.loadEnvFile(root+'.env');
const feed=JSON.parse(readFileSync(root+'data/feed.json'));
const prior={intent:{fromQuery:'Campus Hotel',toQuery:'Egyetem'}};
const cases=[
 ['simple','From Nagyállomás to Egyetem',{from:'nagyallomas',to:'egyetem'}],
 ['missing origin','Please get me to Fórum',{to:'forum',question:'from'}],
 ['device location','Take me from my location to Nagytemplom',{to:'nagytemplom',question:'from'}],
 ['relative shop',"I'm at Campus Hotel and want the Tesco near Segner tér",{from:'campus hotel',to:'tesco near segner ter'}],
 ['reported mixed', 'I want to visit koztemeto fokapu and also debrecen forum and also telekom hungary and I want to take trams 1 and 2 and my starting point is the veres peter dormitory',{from:'veres peter',to:'telekom',visits:['koztemeto','forum'],lines:['1','2']}],
 ['ordered stops','Starting at Campus Hotel, first visit Fórum, then Egyetem, and finish at Nagyállomás',{from:'campus hotel',to:'nagyallomas',visits:['forum','egyetem']}],
 ['destination stated first',"My final destination is Debrecen airport, but visit Fórum first. I'm starting at BMW factory.",{from:'bmw',to:'airport',visits:['forum']}],
 ['add stop','Also stop at Fórum on the way',{from:'campus hotel',to:'egyetem',visits:['forum']},prior],
 ['change destination','Actually make the destination Főnix Aréna',{from:'campus hotel',to:'fonix'},prior],
 ['ban buses','Campus Hotel to Nagyállomás, no buses please',{notMode:'bus'}],
 ['tram only','From Nagyállomás to Egyetem, trams only',{only:['tram']}],
 ['exact ride count','Campus Hotel to Fórum, taking exactly two buses',{equal:{minBusRides:2,maxBusRides:2}}],
 ['minimum ride count','From Nagyállomás to Fórum, at least two tram rides',{equal:{minTramRides:2},notEqual:{maxTramRides:2}}],
 ['maximum ride count','From Campus Hotel to Fórum, at most one bus ride',{equal:{maxBusRides:1}}],
 ['route numbers','Campus Hotel to Fórum using trams 1 and 2',{lines:['1','2'],notEqual:{maxTramRides:2}}],
 ['no changes','Nagyállomás to Egyetem without transfers',{equal:{maxTransfers:0}}],
 ['soft transfers','Nagyállomás to Egyetem, preferably fewer changes',{equal:{objective:'fewestTransfers'}}],
 ['walk cap','From Campus Hotel to Fórum. Walk at most 500 metres total',{equal:{maxWalk:500}}],
 ['soft walking','From Campus Hotel to Fórum, with less walking if possible',{equal:{preferLessWalking:true}}],
 ['tour','Campus Hotel to Tesco near Segner tér. I want a tour of Debrecen before I arrive',{equal:{objective:'longest'}}],
 ['negated tour',"Campus Hotel to Fórum. I don't want a city tour; just get me there",{notEqual:{objective:'longest'}}],
 ['arrival clock','Campus Hotel to Fórum; I need to arrive by 16:30',{equal:{time:'16:30',arriveBy:true}}],
 ['departure clock','Campus Hotel to Fórum, leaving at 14:10',{equal:{time:'14:10'}}],
 ['conflicting modes','From Campus Hotel to Fórum, trams only but include a bus ride',{question:'requirements'}],
 ['unknown place','From Nagyállomás to CompletelyImaginaryMuseumXYZ',{question:'to'}],
 ['withdraw line','I do not need line 1 anymore',{absent:['requiredLine']},{intent:{fromQuery:'Nagyállomás',toQuery:'Egyetem',requiredLine:'1'}}]
];
cases.push(
 ['reverse endpoints','Swap my starting point and destination',{from:'egyetem',to:'campus hotel'},prior],
 ['earlier destination','Go back to the earlier destination',{to:'forum'},{intent:{fromQuery:'Campus Hotel',toQuery:'Egyetem'},recentMessages:[{role:'user',text:'Campus Hotel to Fórum'},{role:'user',text:'Actually go to Egyetem instead'}]}],
 ['append existing stops','Also stop at Fórum on the way',{to:'egyetem',visits:['nagytemplom','forum']},{intent:{fromQuery:'Campus Hotel',toQuery:'Egyetem',visits:[{query:'Nagytemplom',stayMinutes:5}]}}],
 ['remove ordinal stop','Skip the first intermediate stop',{to:'egyetem',visits:['forum']},{intent:{fromQuery:'Campus Hotel',toQuery:'Egyetem',visits:[{query:'Nagytemplom',stayMinutes:5},{query:'Fórum',stayMinutes:0}]}}]
);
const norm=s=>String(s||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
const report=[];let calls=0;
const interpret=createInterpreter({searchPlaces:createPlaceSearch({remoteEnabled:false}),onUsage:()=>calls++});
for(const [id,text,expected,context] of cases){const failures=[];const before=calls;const started=Date.now();let r;
 try{r=await interpret(text,feed,context||{});const intent=r.conversation?.intent||{};
 for(const field of ['from','to'])if(expected[field]&&!norm(intent[field+'Query']).includes(expected[field]))failures.push(field+' not preserved');
 if(expected.visits){const actual=intent.visits||[];if(actual.length!==expected.visits.length||expected.visits.some((place,i)=>!norm(actual[i]?.query).includes(place)))failures.push('ordered visits not preserved');}
 if(expected.lines&&expected.lines.some(line=>!intent.requiredLines?.includes(line)))failures.push('required lines missing');
 for(const [key,value] of Object.entries(expected.equal||{}))if(JSON.stringify(intent[key])!==JSON.stringify(value))failures.push(key+' expected '+JSON.stringify(value)+' got '+JSON.stringify(intent[key]));
 for(const [key,value] of Object.entries(expected.notEqual||{}))if(JSON.stringify(intent[key])===JSON.stringify(value))failures.push('invented '+key+'='+JSON.stringify(value));
 for(const key of expected.absent||[])if(intent[key]!==undefined&&intent[key]!=='')failures.push('cancelled '+key+' remains');
 if(expected.notMode&&intent.allowedModes?.includes(expected.notMode)!==false)failures.push('mode exclusion lost');
 if(expected.only&&JSON.stringify(intent.allowedModes)!==JSON.stringify(expected.only))failures.push('only-mode restriction lost');
 if(expected.question&&r.clarification?.field!==expected.question)failures.push('expected question '+expected.question+' got '+r.clarification?.field);
 if(r.reviewUnavailable)failures.push('verification incomplete');
 }catch(error){failures.push(error.message);}
 report.push({id,text,expected,failures,calls:calls-before,ms:Date.now()-started,intent:r?.conversation?.intent,question:r?.clarification?.field,ready:r?.ready});
 writeFileSync(root+'data/private/language-evaluation.json',JSON.stringify(report,null,2));console.log(JSON.stringify({done:report.length,total:cases.length,id,pass:!failures.length,failures}));}
console.log(JSON.stringify({passed:report.filter(r=>!r.failures.length).length,total:report.length,calls}));
