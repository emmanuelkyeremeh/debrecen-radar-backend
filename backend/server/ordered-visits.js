import {journeyMeetsRequirements} from './journey-verification.js';
import {rankJourneys,rideCounts,rideSeconds} from './preferences.js';
// Bounded fallback. Each leg uses the same factual router; the completed path
// must satisfy GLOBAL requirements, never a sum of independently relaxed plans.
export function composeOrderedVisits({query,router,stops,snapshot,now}){
 const c=query.constraints;if(c.arriveBy||!c.waypoints?.length)return [];
 const start=query.time.split(':').reduce((n,x)=>n*60+Number(x),0)*(query.time.split(':').length===2?60:1),deadline=start+c.maxDuration*60;
 const goals=[...c.waypoints.map(w=>({point:w.point||stops.get(w.stopId),stay:w.stayMinutes})),{point:query.to,stay:null}];
 let beam=[{at:start,legs:[],walk:0,from:query.from}],calls=0;
 for(const goal of goals){const next=[];
  for(const path of beam){if(++calls>12)break;const rides=path.legs.filter(l=>l.type==='ride'),counts=rideCounts(path.legs),buffer=rides.length?c.minTransferMinutes*60:0,at=path.at+buffer;
   if(at>=86400||at>=deadline||rides.length>c.maxTransfers)continue;
   const constraints={...c,waypoints:[],requiredLine:'',requiredLines:[],requiredModes:[],via:'',minBusRides:0,minTramRides:0,minTrolleybusRides:0,objective:'fastest',limitExtraTime:false,autoDuration:false,maxWalk:c.maxWalk-path.walk,maxTransfers:c.maxTransfers-rides.length,maxDuration:Math.max(10,Math.floor((deadline-at)/60))};
   for(const [mode,field]of [['bus','maxBusRides'],['tram','maxTramRides'],['trolleybus','maxTrolleybusRides']])constraints[field]=c[field]-counts[mode];
   const time=[Math.floor(at/3600),Math.floor(at/60)%60,at%60].map(n=>String(n).padStart(2,'0')).join(':');
   const result=router.plan({...query,from:path.from,to:goal.point,time,constraints},snapshot,now);
   for(const o of result.options.slice(0,3)){const first=o.legs.find(l=>l.type==='ride'),access=o.legs.slice(0,o.legs.indexOf(first)).reduce((n,l)=>n+l.arrival-l.departure,0);if(rides.length&&first.departure-path.at-access>c.maxWaitMinutes*60)continue;const legs=[...path.legs,...o.legs],arrival=o.arrival+(goal.stay??0)*60;
    if(goal.stay!==null)legs.push({type:'visit',from:goal.point,to:goal.point,departure:o.arrival,arrival,minutes:goal.stay,meters:0});
    if(arrival<=deadline)next.push({at:arrival,legs,walk:path.walk+o.walk,from:goal.point});
   }
  }
  next.sort((a,b)=>a.at-b.at||a.walk-b.walk);beam=next.slice(0,3);if(!beam.length)return [];
 }
 return beam.map(p=>{const legs=p.legs,rides=legs.filter(l=>l.type==='ride'),walkSeconds=legs.filter(l=>l.type==='walk').reduce((n,l)=>n+l.arrival-l.departure,0),visitSeconds=legs.filter(l=>l.type==='visit').reduce((n,l)=>n+l.arrival-l.departure,0),rideTime=rideSeconds(legs);return {legs,arrival:p.at,walk:p.walk,startTime:start,departure:rides[0]?.departure,requestedDeparture:start,totalSeconds:p.at-start,walkSeconds,visitSeconds,rideSeconds:rideTime,waitSeconds:p.at-start-walkSeconds-visitSeconds-rideTime,transfers:rides.length-1,modeCounts:rideCounts(legs),scheduled:!rides.some(l=>l.realtime),searchTruncated:true};}).filter(o=>journeyMeetsRequirements(o,c,stops)).sort((a,b)=>rankJourneys(a,b,c));
}
