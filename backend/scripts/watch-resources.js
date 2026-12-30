import {config} from 'dotenv';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
config({path:path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../.env'),quiet:true});
const endpoint=new URL('/internal/resources',process.argv.slice(2).find(arg=>!arg.startsWith('--'))||`http://127.0.0.1:${process.env.PORT||3001}`);
if(endpoint.protocol!=='https:'&&!['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname))throw Error('Use HTTPS for a remote monitoring endpoint.');
if(!process.env.METRICS_TOKEN)throw Error('Set METRICS_TOKEN in backend/.env or the environment.');
async function poll(){
 try{
  const response=await fetch(endpoint,{headers:{Authorization:`Bearer ${process.env.METRICS_TOKEN}`},signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error(`Monitoring returned HTTP ${response.status}`);
  const data=await response.json(),m=data.current.memory;
  console.log(JSON.stringify({at:data.current.at,rssMiB:m.rssMiB,peakRssMiB:m.peakRssMiB,heapMiB:m.heapUsedMiB,cpuPercent:data.current.cpu.percentOfOneCore,eventLoopP95Ms:data.current.eventLoop.delayP95Ms,activeRequests:data.activeRequests,requests:data.requests,operations:data.operations,modelUsage:data.models}));
 }catch(error){console.error(error.message);process.exitCode=1;}
}
await poll();if(!process.argv.includes('--once'))setInterval(poll,10000);
