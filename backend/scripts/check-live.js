import { readFile } from 'node:fs/promises';
import { decodeVehicles } from '../server/live.js';
import { RT_BASE } from '../server/gtfs.js';
const feed=JSON.parse(await readFile('data/feed.json','utf8'));
const local=process.argv[2];
const bytes=local?await readFile(local):await (async()=>{const r=await fetch(RT_BASE+'vehicle-positions.pb',{headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(15000)});if(!r.ok)throw new Error(`HTTP ${r.status}`);return new Uint8Array(await r.arrayBuffer());})();
const {vehicles,...meta}=decodeVehicles(bytes,feed);
console.log(JSON.stringify({...meta,count:vehicles.length,byMode:vehicles.reduce((a,v)=>(a[v.route?.mode||'unmatched']=(a[v.route?.mode||'unmatched']||0)+1,a),{}),staleVehicles:vehicles.filter(v=>v.stale).length},null,2));
