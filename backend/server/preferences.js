export const MODES=['bus','tram','trolleybus'];
export const advancedDefaults={limitExtraTime:false,autoDuration:false,objective:'fastest',allowedModes:MODES,requiredModes:[],requiredLines:[],excludedLines:[],preferredLines:[],preferredModes:[],maxBusRides:6,maxTramRides:6,maxTrolleybusRides:6,minBusRides:0,minTramRides:0,minTrolleybusRides:0,maxWalkLeg:2000,minTransferMinutes:1,maxWaitMinutes:60,maxDuration:240,arriveBy:false,waypoints:[]};
export function validateAdvanced(input,feed){
 const c={...advancedDefaults,...input};
 if(!['fastest','longest','leastWalking','fewestTransfers','leastWaiting','latestDeparture'].includes(c.objective))throw new Error('Choose a supported journey goal.');
 for(const field of ['allowedModes','requiredModes','preferredModes'])if(!Array.isArray(c[field])||c[field].length>3||c[field].some(m=>!MODES.includes(m)))throw new Error('Choose bus, tram or trolleybus.');
 for(const field of ['excludedLines','preferredLines','requiredLines'])if(!Array.isArray(c[field])||c[field].length>10||c[field].some(n=>typeof n!=='string'||!feed.routes.some(r=>r.name===n)))throw new Error('Choose lines in this timetable.');
 for(const [key,min,max] of [['maxBusRides',0,9],['maxTramRides',0,9],['maxTrolleybusRides',0,9],['minBusRides',0,6],['minTramRides',0,6],['minTrolleybusRides',0,6],['maxWalkLeg',0,2000],['minTransferMinutes',0,30],['maxWaitMinutes',1,180],['maxDuration',10,240]])if(!Number.isInteger(c[key])||c[key]<min||c[key]>max)throw new Error(`Invalid ${key}: choose ${min}–${max}.`);
 if(typeof c.limitExtraTime!=='boolean')throw new Error('Invalid extra-time setting.');
 if(typeof c.autoDuration!=='boolean')throw new Error('Invalid journey comparison setting.');
 if(typeof c.arriveBy!=='boolean')throw new Error('Invalid arrival deadline.');
 if(c.objective==='longest'&&c.arriveBy)throw new Error('Choose a tour duration or an arrive-by search, rather than both.');
 if(!Array.isArray(c.waypoints)||c.waypoints.length>3)throw new Error('Use up to three ordered visits.');
 for(const w of c.waypoints)if(!(feed.stops.some(s=>s.id===w.stopId)||(w.point&&Number.isFinite(w.point.lat)&&Number.isFinite(w.point.lon)&&w.point.lat>=47.3&&w.point.lat<=47.8&&w.point.lon>=21.3&&w.point.lon<=22))||!Number.isInteger(w.stayMinutes)||w.stayMinutes<0||w.stayMinutes>120)throw new Error('Choose a timetable stop and a visit of 0–120 minutes.');
 return c;
}
const countCache=new WeakMap(),secondsCache=new WeakMap();
export function rideCounts(legs){if(countCache.has(legs))return countCache.get(legs);const counts={bus:0,tram:0,trolleybus:0};for(const l of legs)if(l.type==='ride')counts[l.route.mode]++;countCache.set(legs,counts);return counts;}
export const rideSeconds=legs=>{if(secondsCache.has(legs))return secondsCache.get(legs);const n=legs.filter(l=>l.type==='ride').reduce((n,l)=>n+l.arrival-l.departure,0);secondsCache.set(legs,n);return n;};
export function meetsModes(legs,c){const counts=rideCounts(legs);return (c.requiredLines||[]).every(name=>legs.some(l=>l.type==='ride'&&l.route.name===name))&&c.requiredModes.every(m=>counts[m]>0)&&counts.bus>=c.minBusRides&&counts.tram>=c.minTramRides&&counts.trolleybus>=c.minTrolleybusRides;}
export function rankJourneys(a,b,c){
 const preferred=o=>o.legs.filter(l=>l.type==='ride'&&(c.preferredLines.includes(l.route.name)||c.preferredModes.includes(l.route.mode))).length;
 const objectives={longest:()=>b.rideSeconds-a.rideSeconds,leastWalking:()=>a.walk-b.walk,fewestTransfers:()=>a.transfers-b.transfers,leastWaiting:()=>a.waitSeconds-b.waitSeconds,latestDeparture:()=>b.startTime-a.startTime};
 return (c.arriveBy&&c.objective==='fastest'?b.startTime-a.startTime:objectives[c.objective]?.()||0)||preferred(b)-preferred(a)||(c.preferLessWalking?(a.totalSeconds+2*a.walk)-(b.totalSeconds+2*b.walk):0)||a.arrival-b.arrival||a.walk-b.walk;
}

export function minimumBoardings(c,routes=[]){
 const modes=['bus','tram','trolleybus'],lines=[...new Set([...(c.requiredLines||[]),c.requiredLine].filter(Boolean))],byMode={bus:0,tram:0,trolleybus:0};
 for(const name of lines){const matching=[...new Set(routes.filter(r=>r.name===name).map(r=>r.mode))];if(matching.length===1&&modes.includes(matching[0]))byMode[matching[0]]++;}
 const count=modes.reduce((n,mode)=>n+Math.max(c[{bus:'minBusRides',tram:'minTramRides',trolleybus:'minTrolleybusRides'}[mode]]||0,c.requiredModes?.includes(mode)?1:0,byMode[mode]),0);
 return Math.max(count,lines.length);
}
