// Standalone synthetic language exercise, NOT the application's private prompt/schema/pipeline.
// Small smoke test only: does not establish end-to-end route accuracy or change providers.
import {config} from 'dotenv';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as pause} from 'node:timers/promises';
import {nvidiaStructuredRequest,NVIDIA_CANDIDATES} from '../server/nvidia-client.js';
config({path:path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../.env'),quiet:true});
const nullableString={type:['string','null']}, nullableCount={type:['integer','null']};
const properties={origin:nullableString,destination:nullableString,via:{type:'array',items:{type:'string'}},minimum_trams:nullableCount,maximum_buses:nullableCount,exact_trolleys:nullableCount,forbidden_modes:{type:'array',items:{type:'string'}},arrival_time:nullableString,goal:{type:'string',enum:['fastest','more_riding','unspecified']}};
const schema={type:'object',properties,required:Object.keys(properties),additionalProperties:false};
const prompt='Extract the travel facts in the user message into JSON. Copy place names without translating. Do not invent a starting point. Null means missing. Understand negation and distinguish buses, trams and trolleybuses. Keys: origin, destination, via (ordered intermediate places), minimum_trams, maximum_buses, exact_trolleys, forbidden_modes (bus/tram/trolleybus), arrival_time (HH:MM), goal (fastest/more_riding/unspecified). This is only language extraction, never invent a route.';
const lower=s=>String(s||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
const cases=[
 {text:'From Campus Hotel to Nagyallomas please. At most three bus rides, but at least one tram.',check:p=>lower(p.origin).includes('campus hotel')&&lower(p.destination)==='nagyallomas'&&p.maximum_buses===3&&p.minimum_trams===1},
 {text:'I am starting at Campus Hotel, heading to the university of Debrecen main campus. I must ride a tram along the way; buses are fine too.',check:p=>lower(p.origin).includes('campus hotel')&&lower(p.destination).includes('main campus')&&p.minimum_trams===1&&!(p.forbidden_modes||[]).includes('bus')},
 {text:'Koztemeto fokapu is the start, Klinikai Kozpont Nagyerdei Campus is the destination. Go through Segner ter and include at least one tram.',check:p=>lower(p.origin)==='koztemeto fokapu'&&lower(p.destination).includes('nagyerdei campus')&&lower(p.via[0])==='segner ter'&&p.minimum_trams===1},
 {text:'Honestly I have loads of time. What is the slowest way from Nagyallomas to Nagyerdei stadium? I want to spend more time riding around, not waiting at stops.',check:p=>lower(p.origin)==='nagyallomas'&&lower(p.destination)==='nagyerdei stadium'&&p.goal==='more_riding'},
 {text:'A Campus Hoteltől indulnék a Nagyállomásra. Legalább egy villamossal szeretnék menni, de trolibusszal ne.',check:p=>lower(p.origin).includes('campus hotel')&&lower(p.destination).includes('nagyallomas')&&p.minimum_trams===1&&p.forbidden_modes.includes('trolleybus')},
 {text:'Can you get me to Aldi on Vinceller utca by 16:30? No trams today. I have not told you where I am starting yet.',check:p=>p.origin===null&&lower(p.destination).includes('vinceller')&&p.arrival_time==='16:30'&&p.forbidden_modes.includes('tram')}
];
const selected=process.argv.slice(2).filter(arg=>!arg.startsWith('--'));
const models=selected.length?selected:NVIDIA_CANDIDATES;
if(!process.env.NVIDIA_API_KEY)throw Error('NVIDIA_API_KEY is missing.');
for(const model of models){
 const results=[];
 for(let i=0;i<cases.length;i++){
  const item=cases[i],began=performance.now();
  try{const data=await nvidiaStructuredRequest({apiKey:process.env.NVIDIA_API_KEY,model,prompt,text:item.text,schema,format:process.argv.includes('--strict')?'json_schema':'json_object',tokens:600,timeoutMs:20000});
   const parsed=JSON.parse(data.choices[0].message.content);results.push({case:i+1,pass:!!item.check(parsed),ms:Math.round(performance.now()-began),usage:data.usage});
  }catch(error){results.push({case:i+1,pass:false,ms:Math.round(performance.now()-began),error:error.message});
   if(error.status||/timed out/.test(error.message))break;
  }
  await pause(1700);
 }
 console.log(JSON.stringify({model,test:'standalone synthetic extraction; not app pipeline',passed:results.filter(r=>r.pass).length,attempted:results.length,totalCases:cases.length,results}));
}
