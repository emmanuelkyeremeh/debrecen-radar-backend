import {rankJourneys,advancedDefaults} from './preferences.js';
import {seconds} from './gtfs.js';
const normalize=name=>String(name).normalize('NFD').replace(/\p{Diacritic}/gu,'').replace(/^Debrecen,\s*/i,'').trim().toLowerCase();
const hhmm=s=>`${String(Math.floor(s/3600)%24).padStart(2,'0')}:${String(Math.floor(s/60)%60).padStart(2,'0')}`;
export function tourWindow(start,end){
 if(!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(start||'')||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(end||''))throw Error('Choose a tour start and end time.');
 const first=seconds(start.length===5?start+':00':start),last=seconds(end+':00');
 const duration=(last-first+86400)%86400;
 if(duration<600||duration>14400)throw Error('Tours currently support a window of 10 minutes to four hours. Choose a window within that range.');
 return {startSeconds:first,deadlineSeconds:first+duration,minutes:Math.floor(duration/60)};
}
// These are district access points from the loaded city timetable, not invented
// compulsory visits or claims about a venue being open. No dwell is added.
export function createTourPlanner({feed,router,maxSearches=4}={}){
 const find=names=>names.map(n=>feed.stops.find(s=>normalize(s.name)===normalize(n))).find(Boolean);
 const centre=find(['Kossuth tér']),north=find(['Egyetem','Aquaticum']);
 const areas=[centre&&{id:'centre',name:'city centre / Great Church area',stop:centre},north&&{id:'north',name:'university / Great Forest corridor',stop:north}].filter(Boolean);
 return function planTour({from,date,startTime,endTime,returnToStart,constraints={}},snapshot=null,now=Date.now()/1000){
  const started=performance.now(),window=tourWindow(startTime,endTime),base={...constraints,maxDuration:Math.min(window.minutes,constraints.maxDuration??window.minutes),autoDuration:false,arriveBy:false,objective:constraints.objective||'fastest'};
  const source={from,to:from,date,time:startTime,constraints:base};router.validate(source);
  const anchorKey=value=>typeof value==='string'?value:null;
  const available=areas.filter(a=>a.stop.id!==anchorKey(from));
  if(!available.length)return {query:source,result:{options:[],searchLimited:false,date,meta:feed.meta,tour:{window:{date,start:startTime,end:endTime,minutes:window.minutes}},reason:'No supported tour access points are present in this timetable.'},summary:{window:{date,start:startTime,end:endTime,minutes:window.minutes},coverage:[],searches:0,localMs:performance.now()-started}};
  const permutations=available.length>1?[[available[0],available[1]],[available[1],available[0]]]:[[available[0]]];
  const candidates=[],attempts=[];let searches=0,limited=false;
  const run=(ordered,closed)=>{
   if(searches>=maxSearches)return;
   const last=ordered.at(-1),to=closed?from:last.stop.id,via=closed?ordered:ordered.slice(0,-1);
   const required=constraints.waypoints||[];
   if(required.length+via.length>3)return;
   const query={...source,to,constraints:{...base,waypoints:[...required,...via.map(a=>({stopId:a.stop.id,stayMinutes:0}))]}};
   const before=performance.now(),result=router.plan(query,snapshot,now);searches++;limited||=!!result.searchLimited;
   attempts.push({areas:ordered.map(a=>a.id),closed,options:result.options.length,searchLimited:!!result.searchLimited,ms:Math.round(performance.now()-before)});
   for(const option of result.options){
    // The full journey, including access walking and any explicit stays, must
    // fit the window. Feasible partial results remain valid on a search cutoff.
    if(option.arrival>window.deadlineSeconds||option.requestedDeparture<window.startSeconds)continue;
    const names=ordered.map(a=>a.name),signature=option.legs.filter(l=>l.type==='ride').map(l=>`${l.tripId}:${l.fromIndex}:${l.toIndex}`).join('|');
    candidates.push({option:{...option,tour:{areas:names,selection:{to:query.to,waypoints:query.constraints.waypoints},returnsToStart:closed,spareMinutes:Math.max(0,Math.floor((window.deadlineSeconds-option.arrival)/60)),scheduledFinish:hhmm(option.arrival)}},query,signature,coverage:ordered.length});
   }
  };
  // Keep the search budget aligned with the return policy. An optional
  // return must not consume every attempt before open tours are considered.
  const closed=returnToStart!==false;
  for(const ordered of permutations){run(ordered,closed);if(searches>=maxSearches)break;}
  if(!candidates.length){
   if(returnToStart===true)for(const area of available){run([area],true);if(searches>=maxSearches)break;}
   else {
    if(returnToStart===undefined)run(permutations[0],false);
    if(!candidates.length)for(const area of available){run([area],false);if(searches>=maxSearches)break;}
   }
  }
  const filtered=returnToStart===false?candidates.filter(c=>!c.option.tour.returnsToStart):candidates;
  const explicitRanking=constraints.objective&&constraints.objective!=='fastest';
  filtered.sort((a,b)=>b.coverage-a.coverage||(explicitRanking?rankJourneys(a.option,b.option,{...advancedDefaults,...constraints}):0)||b.option.rideSeconds-a.option.rideSeconds||a.option.transfers-b.option.transfers||a.option.waitSeconds-b.option.waitSeconds||a.option.walk-b.option.walk);
  const seen=new Set(),chosen=filtered.filter(c=>{if(seen.has(c.signature))return false;seen.add(c.signature);return true;}).slice(0,6);
  const query=chosen[0]?.query||source;
  const summary={window:{date,start:startTime,end:endTime,minutes:window.minutes},coverage:[...new Set(chosen.flatMap(c=>c.option.tour.areas))],ranking:{objective:explicitRanking?constraints.objective:'coverage_then_riding',primary:'corridor coverage',secondary:explicitRanking?constraints.objective:'riding time among found options'},scope:'Selected city corridors, not all of Debrecen. Landmark areas are passed through; venue access/opening hours are not verified.',stays:'No sightseeing stays were invented. Unused minutes are free time before or after this itinerary; extra hop-off stays require replanning to preserve connections and the end time.',returnAssumption:returnToStart===undefined?'Prefer returning to the start; open-ended alternatives may be used if a loop is unavailable.':returnToStart?'Return to start is required.':'End away from the start.',searches,attempts,localMs:Math.round(performance.now()-started)};
  return {query,result:{options:chosen.map(c=>c.option),date,meta:feed.meta,computedAt:new Date(now*1000).toISOString(),objective:base.objective,arriveBy:false,searchLimited:limited,reason:chosen.length?null:'No tour was found in the checked corridors within this window. This does not establish that no city tour is possible.',tour:summary,limits:{search:'Bounded corridor tour search; not an exhaustive city tour or an optimality guarantee.',walking:'Approximate walking links; paths and crossings are not verified.'}},summary};
 };
}
