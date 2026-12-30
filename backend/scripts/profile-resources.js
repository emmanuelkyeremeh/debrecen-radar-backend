// Isolated local profile: loaded timetable + real planner, no external AI or live-feed calls.
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as pause} from 'node:timers/promises';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const port=await new Promise((resolve,reject)=>{const probe=net.createServer();probe.on('error',reject);probe.listen(0,'127.0.0.1',()=>{const p=probe.address().port;probe.close(()=>resolve(p));});});
const base=`http://127.0.0.1:${port}`, token=randomBytes(32).toString('hex');
const child=spawn(process.execPath,['server/index.js'],{cwd:root,env:{...process.env,PORT:String(port),HOST:'127.0.0.1',METRICS_TOKEN:token,METRICS_LOG_INTERVAL_SECONDS:'0',ENABLE_LIVE_FEED:'false',PLACE_REMOTE_FALLBACK:'false',DEMO_MODE:'false'},stdio:['ignore','pipe','pipe']});
// Drain output without logging messages that could contain external error bodies.
child.stdout.resume();child.stderr.resume();
let exited=false;child.on('exit',()=>exited=true);child.on('error',()=>exited=true);
async function get(pathname,options={}){const response=await fetch(base+pathname,{...options,signal:AbortSignal.timeout(60000)});if(!response.ok)throw Error(`${pathname}: HTTP ${response.status}`);return response.json();}
const metrics=()=>get('/internal/resources',{headers:{Authorization:`Bearer ${token}`}});
try{
 let ready=false;for(let i=0;i<200;i++){if(exited)throw Error('Profiling backend exited before readiness.');try{await get('/health');ready=true;break;}catch{await pause(100);}}
 if(!ready)throw Error('Profiling backend startup timed out.');
 const network=await get('/api/network');if(network.meta.demo)throw Error('A real timetable is required for profiling. Run npm run feed:refresh.');
 // Let startup garbage collection and the first event-loop observations settle.
 await pause(1000);const baseline=await metrics();
 const stop=name=>{const found=network.stops.find(s=>s.name===name);if(!found)throw Error('Profiling fixture stop is not in this feed.');return found.id;};
 const origin={name:'Campus Hotel',lat:47.5432,lon:21.6428};
 const ymd=network.meta.startDate;const date=`${ymd.slice(0,4)}-${ymd.slice(4,6)}-${ymd.slice(6,8)}`;
 const cases=[
  {label:'station to university',from:stop('Debrecen, Nagyállomás. villamos'),to:stop('Debrecen, Egyetem'),constraints:{}},
  {label:'hotel to station, include tram',from:origin,to:stop('Debrecen, Nagyállomás'),constraints:{minTramRides:1}},
  {label:'hotel to station, one trolleybus',from:origin,to:stop('Debrecen, Nagyállomás'),constraints:{minTrolleybusRides:1,maxTrolleybusRides:1}},
  {label:'university to station via Segner',from:stop('Debrecen, Egyetem'),to:stop('Debrecen, Nagyállomás'),constraints:{via:stop('Debrecen, Segner tér')}},
  {label:'more riding, 60 minute budget',from:origin,to:stop('Debrecen, Nagyállomás'),constraints:{objective:'longest',maxDuration:60,maxTransfers:3}},
  {label:'repeat route with warm timetable cache',from:stop('Debrecen, Nagyállomás. villamos'),to:stop('Debrecen, Egyetem'),constraints:{}}
 ];
 const results=[];let previousCpu=baseline.operations.route_plan?.cpuMs||0;
 for(const item of cases){const start=performance.now();try{const result=await get('/api/plan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({from:item.from,to:item.to,date,time:'12:00',constraints:item.constraints})});const measurement=await metrics(),cpu=measurement.operations.route_plan.cpuMs;results.push({label:item.label,wallMs:Math.round(performance.now()-start),cpuMs:Math.round(cpu-previousCpu),rssMiB:measurement.current.memory.rssMiB,peakRssMiB:measurement.current.memory.peakRssMiB,journeys:result.options.length,searchLimited:result.searchLimited});previousCpu=cpu;}catch(error){results.push({label:item.label,error:error.message});}}
 await pause(100);const after=await metrics();
 console.log(JSON.stringify({profile:'local isolated backend; no external AI/live calls',date,feedStops:network.stops.length,baseline:baseline.current.memory,after:after.current.memory,operations:after.operations,eventLoop:after.current.eventLoop,cpu:after.current.cpu,cases:results},null,2));
 if(results.some(result=>result.error))process.exitCode=1;
}finally{child.kill('SIGTERM');}
