import fs from 'node:fs';import {createRouter} from '../server/router.js';
const feed=JSON.parse(fs.readFileSync(process.env.RADAR_BENCH_FEED||new URL('../data/feed.json',import.meta.url)));
const cases=[{name:'ordinary',from:'debrecen:SP419',to:'debrecen:SP125',date:process.env.RADAR_BENCH_DATE||'2026-12-31',time:'10:00',constraints:{maxTransfers:2,maxWalk:800}},{name:'campus-both-trams-trolley',from:{name:'Campus Hotel',lat:47.5452548,lon:21.6405854},to:{name:'Nagyerdei park',lat:47.55217905,lon:21.63262815},date:process.env.RADAR_BENCH_DATE||'2026-12-31',time:'10:44',constraints:{requiredLines:['1','2'],requiredModes:['trolleybus'],maxTransfers:5,maxWalk:800}}];
const strategy=process.argv[2]||'indexed',router=createRouter(feed,{strategy,searchBudgetMs:10000}),results=[];
for(const q of cases)for(let repeat=0;repeat<3;repeat++){
 const cpu=process.cpuUsage(),at=performance.now(),r=router.plan(q),used=process.cpuUsage(cpu);
 results.push({name:q.name,repeat,elapsedMs:performance.now()-at,cpuMs:(used.user+used.system)/1000,rssMiB:process.memoryUsage().rss/1048576,searchLimited:r.searchLimited,metrics:r.searchMetrics,options:r.options.map(o=>({arrival:o.arrival,walk:o.walk,lines:o.legs.filter(l=>l.type==='ride').map(l=>l.route.name)}))});
}
if(process.env.RADAR_BENCH_OUTPUT)fs.writeFileSync(process.env.RADAR_BENCH_OUTPUT,JSON.stringify({strategy,feed:feed.meta,results},null,2));console.log(JSON.stringify({strategy,results}));
