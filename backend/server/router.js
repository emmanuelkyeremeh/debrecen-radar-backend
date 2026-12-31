import {composeOrderedVisits} from './ordered-visits.js';
import {diagnoseNoTrip} from './no-trip-diagnostics.js';
import {journeyMeetsRequirements} from './journey-verification.js';
import {validateAdvanced,rideCounts,rideSeconds,meetsModes,rankJourneys} from './preferences.js';
import {slicePath} from './geometry/path-geometry.js';
import {applyTripUpdates} from './trip-updates.js';
import { activeServices, seconds } from './gtfs.js';
export const distance = (a,b) => { const rad = Math.PI/180; const x=(b.lon-a.lon)*rad*Math.cos((a.lat+b.lat)/2*rad), y=(b.lat-a.lat)*rad; return Math.hypot(x,y)*6371000; };
const walkSeconds = meters => Math.ceil(meters * 1.3 / 1.25); // detour allowance, still approximate
const dateOffset = (date, offset) => new Date(Date.parse(date+'T12:00:00Z')+offset*86400000).toISOString().slice(0,10);
export function createRouter(feed,{clock=()=>performance.now(),strategy='indexed',searchBudgetMs=1800}={}) {
  const tripGeometries=new Map();for(const t of feed.trips)if(t.geometry)tripGeometries.set(t.id,t.geometry);
  const stops = new Map(feed.stops.map(s=>[s.id,s]));
  const routes = new Map(feed.routes.map(r=>[r.id,r]));
  const neighbors = new Map(feed.stops.map(s=>[s.id,feed.stops.filter(t=>t.id!==s.id && distance(s,t)<=250).map(t=>({stop:t,meters:Math.ceil(distance(s,t)*1.3)}))]));
  const days = new Map();
  function dayTrips(date) {
    if(days.has(date)){const cached=days.get(date);days.delete(date);days.set(date,cached);return cached;}
    const trips=[];
    for (const offset of [-1,0,1]) {
      const active=activeServices(feed,dateOffset(date,offset));
      for(const t of feed.trips)if(active.has(t.serviceId)&&t.stops.length>1){
        // Queries have a validated maximum duration of four hours. Only the
        // boundary services of adjacent dates can intersect that window.
        if(offset===-1&&t.stops.at(-1).arrival<72000||offset===1&&t.stops[0].departure>14400)continue;
        trips.push({...t,key:t.id+':'+offset,serviceDate:dateOffset(date,offset).replaceAll('-',''),dayOffset:offset,stops:offset===0?t.stops:t.stops.map(s=>({...s,arrival:s.arrival+offset*86400,departure:s.departure+offset*86400}))});
      }
    }
    trips.sort((a,b)=>a.stops[0].departure-b.stops[0].departure);
    days.set(date,trips);while(days.size>2)days.delete(days.keys().next().value);return trips;
  }
  function endpoint(value) {
    if (typeof value==='string' && stops.has(value)) return {...stops.get(value),exact:true};
    if (value && Number.isFinite(value.lat) && Number.isFinite(value.lon) && value.lat>=47.3 && value.lat<=47.8 && value.lon>=21.3 && value.lon<=22) return {lat:value.lat,lon:value.lon,name:String(value.name||'Map pin').slice(0,100)};
    throw new Error('Choose a DKV stop or a map pin in the Debrecen area.');
  }
  function validate(q) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(q.date||'') || Number.isNaN(Date.parse(q.date)) || new Date(q.date).toISOString().slice(0,10)!==q.date) throw new Error('Choose a valid service date.');
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(q.time||'')) throw new Error('Choose a departure time.');
    const c=validateAdvanced({maxTransfers:2,maxWalk:800,extraMinutes:10,requiredLine:'',via:'',preferLessWalking:false,...q.constraints,limitExtraTime:q.constraints?.limitExtraTime??(q.constraints?.extraMinutes!==undefined)},feed);
    if (!Number.isInteger(c.maxTransfers)||c.maxTransfers<0||c.maxTransfers>8) throw new Error('Transfers must be between 0 and 8.');
    if (!Number.isFinite(c.maxWalk)||c.maxWalk<0||c.maxWalk>2000) throw new Error('Walking limit must be 0–2000 metres.');
    if (!Number.isFinite(c.extraMinutes)||c.extraMinutes<0||c.extraMinutes>10) throw new Error('Extra time must be 0–10 minutes.');
    if(typeof c.preferLessWalking!=='boolean') throw new Error('Invalid walking preference.');
    if (typeof c.requiredLine!=='string'||(c.requiredLine && !feed.routes.some(r=>r.name===c.requiredLine))) throw new Error('Choose a line from this feed.');
    if (typeof c.via!=='string'||(c.via && !stops.has(c.via))) throw new Error('Choose a transfer stop from this feed.');
    return {from:endpoint(q.from),to:endpoint(q.to),date:q.date,time:seconds(q.time.length===5?q.time+':00':q.time),constraints:c};
  }
  const timetableIndexes=new WeakMap();
  function timetableIndex(trips){
    let index=timetableIndexes.get(trips);if(index)return index;
    index=new Map();for(let i=0;i<trips.length;i++)for(const call of trips[i].stops)if(call.pickup){let list=index.get(call.stopId);if(!list)index.set(call.stopId,list=[]);if(list.at(-1)!==i)list.push(i);}
    timetableIndexes.set(trips,index);return index;
  }
  let diagnosticMode=false,autoMode=false,searchLimited=false,metrics=null;
  const markLimited=reason=>{searchLimited=true;if(metrics&&!metrics.truncationReasons.includes(reason))metrics.truncationReasons.push(reason);};
  function search(q,c,baselineOnly=false,timetable=dayTrips(q.date)) {
    const started=clock();let examined=0;searchLimited=false;metrics={strategy,rounds:0,eligibleTrips:0,candidateTripScans:0,stopCalls:0,labelsConsidered:0,truncationReasons:[]};
    // Labels share immutable leg arrays. Reuse their derived ride data across
    // dominance comparisons instead of rescanning every journey repeatedly.
    const rideCache=new WeakMap(),countCache=new WeakMap();
    const ridesFor=legs=>{let value=rideCache.get(legs);if(!value){value=legs.filter(l=>l.type==='ride');rideCache.set(legs,value);}return value;};
    const countsFor=legs=>{let value=countCache.get(legs);if(!value){value=rideCounts(legs);countCache.set(legs,value);}return value;};
    const deadline=c.arriveBy?q.time:q.time+c.maxDuration*60;
    const start=c.arriveBy?q.time-c.maxDuration*60:q.time;
    const horizon=deadline;
    const visit=(stopId,index)=>{const w=c.waypoints[index],s=stops.get(stopId);return !!(w&&s&&(w.point?Math.ceil(distance(s,w.point)*1.3)<=c.maxWalkLeg:stops.get(w.stopId)?.name===s.name));};
    const visitLegs=(stop,w,at)=>{if(!w)return {legs:[],elapsed:0,walk:0};const meters=w.point?Math.ceil(distance(stop,w.point)*1.3):0;const duration=Math.ceil(meters/1.25),stay=w.stayMinutes*60,place=w.point||stop;const legs=[];if(meters)legs.push({type:'walk',from:stop,to:place,departure:at,arrival:at+duration,meters,approximate:true});if(w.point||stay||stops.get(w.stopId)?.name===stop.name)legs.push({type:'visit',from:place,to:place,departure:at+duration,arrival:at+duration+stay,minutes:w.stayMinutes,meters:0});if(meters)legs.push({type:'walk',from:place,to:stop,departure:at+duration+stay,arrival:at+2*duration+stay,meters,approximate:true});return {legs,elapsed:2*duration+stay,walk:2*meters};};
    const trips=timetable.filter(t=>{const route=routes.get(t.routeId);return t.stops.at(-1).arrival>=start&&t.stops[0].departure<=horizon&&c.allowedModes.includes(route.mode)&&!c.excludedLines.includes(route.name);});
    metrics.eligibleTrips=trips.length;const index=strategy==='indexed'?timetableIndex(trips):null;
    const requiredLines=[...new Set([...c.requiredLines,...(c.requiredLine?[c.requiredLine]:[])])];
    const modeNames=['bus','tram','trolleybus'],modeCaps=[c.maxBusRides,c.maxTramRides,c.maxTrolleybusRides],modeMinimums=[c.minBusRides,c.minTramRides,c.minTrolleybusRides].map((n,i)=>Math.max(n,Number(c.requiredModes.includes(modeNames[i]))));
    const candidates=(point)=> feed.stops.map(stop=>{const d=distance(point,stop);return {stop,meters:Math.ceil(d*1.3),time:walkSeconds(d)};}).filter(s=>s.meters<=c.maxWalk&&s.meters<=c.maxWalkLeg).sort((a,b)=>a.meters-b.meters).slice(0,16);
    const origins=candidates(q.from), destinations=candidates(q.to);
    const visitAccess=c.waypoints.reduce((sum,w)=>sum+(w.point?2*Math.min(...feed.stops.map(s=>Math.ceil(distance(s,w.point)*1.3))):0),0);if(visitAccess+(origins[0]?.meters??Infinity)+(destinations[0]?.meters??Infinity)>c.maxWalk)return [];

    let previous=new Map(), answers=[];
    const destinationById=new Map(destinations.map(d=>[d.stop.id,d]));
    // Every successful path must still pay for one destination access walk.
    // Reject labels that have already spent that reserved walking budget.
    const minimumDestinationWalk=Math.min(...destinations.map(d=>d.meters));
    const goalIndices=new Map();
    const compareGoals=(a,b)=>(c.objective==='leastWalking'?a.walk-b.walk:0)||(c.objective==='longest'?rideSeconds(b.legs)-rideSeconds(a.legs):c.arriveBy?b.startTime-a.startTime:0)||(c.preferLessWalking?(a.arrival+2*a.walk)-(b.arrival+2*b.walk):0)||a.arrival-b.arrival||a.walk-b.walk;
    const recordArrival=(id,label)=>{
      const d=destinationById.get(id);if(!d||!label.legs.some(l=>l.type==='ride')||!label.line||!label.via||(label.stage||0)!==c.waypoints.length||!meetsModes(label.legs,c)||label.walk+d.meters>c.maxWalk||label.at+d.time>horizon)return;
      const legs=d.meters?[...label.legs,{type:'walk',from:d.stop,to:q.to,departure:label.at,arrival:label.at+d.time,meters:d.meters,approximate:true}]:label.legs;
      const goal={arrival:label.at+d.time,startTime:label.startTime,walk:label.walk+d.meters,legs},key=legs.filter(l=>l.type==='ride').map(l=>l.route.id).join('|');
      const existing=goalIndices.get(key);if(existing!==undefined){if(compareGoals(goal,answers[existing])<0)answers[existing]=goal;return;}
      if(answers.length<128){goalIndices.set(key,answers.length);answers.push(goal);return;}
      let worst=0;for(let i=1;i<answers.length;i++)if(compareGoals(answers[i],answers[worst])>0)worst=i;
      if(compareGoals(goal,answers[worst])<0){const old=answers[worst].legs.filter(l=>l.type==='ride').map(l=>l.route.id).join('|');goalIndices.delete(old);goalIndices.set(key,worst);answers[worst]=goal;}
    };
    const modeState=legs=>{const counts=countsFor(legs);return modeNames.map((m,i)=>modeCaps[i]<c.maxTransfers+1?counts[m]:Math.min(counts[m],modeMinimums[i])).join(',');};
    const stateCache=new WeakMap();
    const state=l=>{const cached=stateCache.get(l);if(cached!==undefined)return cached;const key=`${Number(l.line)}:${Number(l.via)}:${l.stage||0}:${modeState(l.legs)}:${c.requiredLines.map(n=>Number(l.legs.some(leg=>leg.type==='ride'&&leg.route.name===n))).join('')}:${c.preferredLines.map(n=>Number(l.legs.some(leg=>leg.type==='ride'&&leg.route.name===n))).join('')}:${c.preferredModes.map(m=>Number(countsFor(l.legs)[m]>0)).join('')}`;stateCache.set(l,key);return key;};

    function add(map, id, label) {
      metrics.labelsConsidered++;
      if(label.walk+minimumDestinationWalk>c.maxWalk || label.at>horizon) return;
      const rides=ridesFor(label.legs),labelCounts=countsFor(label.legs),remaining=c.maxTransfers+1-rides.length;
      const missingLines=requiredLines.reduce((n,name)=>n+Number(!rides.some(leg=>leg.route.name===name)),0);
      const missingModes=modeNames.reduce((sum,mode,i)=>sum+Math.max(0,modeMinimums[i]-labelCounts[mode]),0);
      if(Math.max(missingLines,missingModes)>remaining)return;
      recordArrival(id,label);
      const list=map.get(id)||[];
      const sig=c.objective==='longest'?rides.map(l=>l.route.id).join('/'):rides.at(-1)?.route.id||'';
      const same=(l)=>state(l)===state(label)&&l.sig===sig;
      const group=list.filter(same);
      if(group.some(l=>l.at<=label.at && l.walk<=label.walk && (c.objective!=='longest'||rideSeconds(l.legs)>=rideSeconds(label.legs)) && (!c.arriveBy||l.startTime>=label.startTime)))return;
      const next=list.filter(l=>!(same(l) && l.at>=label.at && l.walk>=label.walk && (c.objective!=='longest'||rideSeconds(l.legs)<=rideSeconds(label.legs)) && (!c.arriveBy||l.startTime<=label.startTime)));
      next.push({...label,sig}); next.sort((a,b)=>(c.objective==='longest'?rideSeconds(b.legs)-rideSeconds(a.legs):c.arriveBy?(b.startTime||0)-(a.startTime||0):0)||a.at-b.at||a.walk-b.walk);
      // Keep state groups separate so hard constraints cannot be pruned by unconstrained paths.
      const counts=new Map(); map.set(id,next.filter(l=>{const key=state(l);const n=(counts.get(key)||0)+1;counts.set(key,n);if(n>(baselineOnly?2:8)){markLimited('state_label_cap');return false;}return true;}));
    }
    for(const o of origins) add(previous,o.stop.id,{at:start+o.time,stage:0,startTime:start,walk:o.meters,line:!c.requiredLine,via:!c.via,legs:o.meters?[{type:'walk',from:q.from,to:o.stop,departure:start,arrival:start+o.time,meters:o.meters,approximate:true}]:[]});
    for(let round=0;round<=c.maxTransfers&&previous.size;round++) {
      const current=new Map();
      metrics.rounds++;
      // Only trips boardable at a reached stop can contribute this round.
      // Preserve original timetable order, including overtaking trips.
      const candidates=index?[...new Set([...previous.keys()].flatMap(id=>index.get(id)||[]))].sort((a,b)=>a-b):null;
      for(const trip of candidates?candidates.map(i=>trips[i]):trips) {
        metrics.candidateTripScans++;
        if(++examined%100===0&&clock()-started>(diagnosticMode?250:autoMode?650:searchBudgetMs)){markLimited('time_budget');return finish(answers,true);}
        const route=routes.get(trip.routeId);
        // Mode and excluded-line eligibility was checked once before the rounds.
        let onboard=[];
        for(let i=0;i<trip.stops.length;i++) {
          metrics.stopCalls++;const call=trip.stops[i],stop=stops.get(call.stopId); if(!stop) continue;
          if(call.dropoff) for(const b of onboard) {
            if(call.arrival<=b.departure||i<=b.index)continue;
            const leg={type:'ride',tripId:trip.id,route,headsign:trip.headsign,from:b.stop,to:stop,departure:b.departure,arrival:call.arrival,realtime:!!(b.realtime||call.realtime),scheduledDeparture:b.scheduledDeparture,scheduledArrival:call.scheduledArrival??call.arrival,_trip:trip,fromIndex:b.index,toIndex:i};
            let stage=b.label.stage||0;
            let blocked=false;
            for(let passedIndex=b.index+1;c.waypoints.length&&passedIndex<=i;passedIndex++){const passed=trip.stops[passedIndex];if(visit(passed.stopId,stage)){const stay=c.waypoints[stage].stayMinutes;if((stay||c.waypoints[stage].point)&&passed.stopId!==call.stopId){blocked=true;break;}stage++;}}
            if(blocked)continue;
            const visitDetails=visitLegs(stop,stage>(b.label.stage||0)?c.waypoints[stage-1]:null,call.arrival);
            if(visitDetails.walk/2>c.maxWalkLeg)continue;const legs=[...b.label.legs,leg,...visitDetails.legs];
            add(current,stop.id,{at:call.arrival+visitDetails.elapsed,stage,startTime:b.label.startTime,walk:b.label.walk+visitDetails.walk,line:b.label.line||route.name===c.requiredLine,via:b.label.via,legs});
          }
          if(call.pickup && call.departure<=horizon) for(const label of previous.get(stop.id)||[]) {
            const rides=ridesFor(label.legs);
            const buffer=round>0?c.minTransferMinutes*60:0;
            if(round>0&&label.legs.at(-1)?.type==='walk'&&label.legs.at(-1)?.arrival>call.departure)continue;
            const counts=countsFor(label.legs),cap={bus:c.maxBusRides,tram:c.maxTramRides,trolleybus:c.maxTrolleybusRides};
            if(counts[route.mode]>=cap[route.mode]||(round>0&&call.departure-label.at>c.maxWaitMinutes*60))continue;
            if(c.objective==='longest'&&rides.some(l=>l.route.id===route.id))continue;
            if(label.at+buffer>call.departure || (rides.some(l=>l.tripId===trip.id) || (rides.at(-1)?.route.id===route.id&&!label.legs.slice(label.legs.lastIndexOf(rides.at(-1))+1).some(l=>l.type==='visit')))) continue;
            // via means the rider actually changes vehicles at this stop (or its same-name platform).
            const via=label.via || (round>0 && c.via && (stop.id===c.via || (stops.get(c.via)?.name===stop.name)));
            const candidate={...label,via};
            if(!round){candidate.startTime=call.departure-(label.at-start);candidate.legs=label.legs.map(l=>({...l,departure:l.departure+candidate.startTime-start,arrival:l.arrival+candidate.startTime-start}));}
            const same=b=>state(b.label)===state(candidate)&&b.label.sig===candidate.sig&&(!c.arriveBy||b.label.startTime===candidate.startTime);
            if(!onboard.some(b=>same(b)&&b.label.walk<=candidate.walk)) {onboard=onboard.filter(b=>!(same(b)&&b.label.walk>=candidate.walk));onboard.push({label:candidate,index:i,stop,departure:call.departure,scheduledDeparture:call.scheduledDeparture??call.departure,realtime:call.realtime});if(onboard.length>128){markLimited('onboard_cap');onboard.sort((a,b)=>(b.label.stage||0)-(a.label.stage||0)||Number(b.label.line)-Number(a.label.line)||(c.objective==='longest'?rideSeconds(b.label.legs)-rideSeconds(a.label.legs):c.arriveBy?b.label.startTime-a.label.startTime:0)||a.label.walk-b.label.walk);onboard=onboard.slice(0,96);}}
          }
        }
      }
      // A single approximate footpath between each pair of rides; never chain footpaths.
      // Snapshot label arrays before adding walks; never chain footpaths.
      const arrivals=[...current];
      for(const [id,labels] of arrivals) for(const label of labels) for(const n of neighbors.get(id)||[]) {
        if(n.meters>c.maxWalkLeg)continue;
        const duration=Math.ceil(n.meters/1.25);
        let stage=label.stage||0;const at=label.at+duration;const legs=[...label.legs,{type:'walk',from:stops.get(id),to:n.stop,departure:label.at,arrival:at,meters:n.meters,approximate:true}];let details={legs:[],elapsed:0,walk:0};if(visit(n.stop.id,stage)){details=visitLegs(n.stop,c.waypoints[stage],at);stage++;}if(details.walk/2>c.maxWalkLeg)continue;legs.push(...details.legs);add(current,n.stop.id,{...label,stage,at:at+details.elapsed,walk:label.walk+n.meters+details.walk,legs});
      }
      previous=current;
    }
    return finish(answers,searchLimited);
    function finish(answers,truncated){
    answers.sort((a,b)=>(c.objective==='longest'?rideSeconds(b.legs)-rideSeconds(a.legs):c.arriveBy?b.startTime-a.startTime:0)||a.arrival-b.arrival||a.walk-b.walk);
    const seen=new Set();
    return answers.filter(a=>{const key=a.legs.filter(l=>l.type==='ride').map(l=>l.route.id).join('|');if(seen.has(key))return false;seen.add(key);return true;}).map(a=>{
      const rides=a.legs.filter(l=>l.type==='ride'), walkSeconds=a.legs.filter(l=>l.type==='walk').reduce((n,l)=>n+l.arrival-l.departure,0),rideSeconds=rides.reduce((n,l)=>n+l.arrival-l.departure,0);
      return {...a,departure:rides[0]?.departure,requestedDeparture:c.arriveBy?a.startTime:q.time,totalSeconds:a.arrival-(c.arriveBy?a.startTime:q.time),visitSeconds:a.legs.filter(l=>l.type==='visit').reduce((n,l)=>n+l.arrival-l.departure,0),modeCounts:rideCounts(a.legs),searchTruncated:truncated,walkSeconds,rideSeconds,waitSeconds:a.arrival-(c.arriveBy?a.startTime:q.time)-walkSeconds-rideSeconds-a.legs.filter(l=>l.type==='visit').reduce((n,l)=>n+l.arrival-l.departure,0),transfers:rides.length-1,scheduled:!rides.some(l=>l.realtime)};
    });
    }
  }
  const planner={validate,plan(query,snapshot=null,now=Date.now()/1000) {
    const planStarted=performance.now(),q=validate(query),c=q.constraints;
    if(c.autoDuration&&c.objective==='longest'){
      const batches=[];autoMode=true;
      try{for(const budget of [45,90,120]){const result=planner.plan({...query,constraints:{...c,autoDuration:false,maxDuration:budget}},snapshot,now);batches.push({...result,options:result.options.slice(0,2).map(o=>({...o,budgetMinutes:budget}))});}}finally{autoMode=false;}
      const seen=new Set(),options=batches.flatMap(b=>b.options).filter(o=>{const key=o.legs.filter(l=>l.type==='ride').map(l=>l.tripId+':'+l.fromIndex+':'+l.toIndex).join('|');if(seen.has(key))return false;seen.add(key);return true;});
      return {...batches.at(-1),options,autoDuration:true,searchLimited:batches.some(b=>b.searchLimited),reason:options.length?null:batches.at(-1).reason};
    }
    const effective=applyTripUpdates(dayTrips(q.date),snapshot,now);
    const baseline=(c.limitExtraTime&&c.objective==='fastest'&&!c.arriveBy)?search(q,{...c,requiredLine:'',requiredLines:[],via:'',maxTransfers:3,maxWalk:2000},true,effective.trips):[];
    const fastest=baseline[0]?.arrival;
    let results=search(q,c,false,effective.trips).filter(a=>journeyMeetsRequirements(a,c,stops)).filter(a=>!c.limitExtraTime||c.objective!=='fastest'||c.arriveBy||c.requiredModes.length||c.minBusRides||c.minTramRides||c.minTrolleybusRides||c.waypoints.length||fastest===undefined||a.arrival<=fastest+c.extraMinutes*60);
    const accessLowerBound=[q.from,q.to].reduce((n,p)=>n+Math.min(...feed.stops.map(s=>Math.ceil(distance(p,s)*1.3))),0)+c.waypoints.reduce((n,w)=>n+(w.point?2*Math.min(...feed.stops.map(s=>Math.ceil(distance(w.point,s)*1.3))):0),0);
    if(!results.length&&c.waypoints.length&&!c.arriveBy&&accessLowerBound<=c.maxWalk){const composed=composeOrderedVisits({query:{...query,constraints:c},router:planner,stops,snapshot,now});if(composed.length)results=composed;searchLimited=true;}
    if(c.objective==='fastest'&&!c.arriveBy)results=results.filter(a=>!results.some(b=>b.transfers<a.transfers&&b.arrival<=a.arrival&&b.walk<=a.walk));
    results.sort((a,b)=>rankJourneys(a,b,c));
    // Soft walking uses a time-distance trade-off in rankJourneys. A hard
    // leastWalking objective remains lexicographic; do not make a preference
    // choose hours of detour to save a few metres.
    return {realtime:{appliedTrips:effective.appliedTrips,canceledTrips:effective.canceledTrips,headerTimestamp:effective.headerTimestamp},computedAt:new Date(now*1000).toISOString(),searchMetrics:{...metrics,elapsedMs:performance.now()-planStarted},objective:c.objective,arriveBy:c.arriveBy,searchLimited,options:results.slice(0,6).map(option=>({...option,legs:option.legs.map(leg=>{if(leg.type!=='ride'||!leg._trip)return leg;const {_trip,...publicLeg}=leg;leg={...publicLeg,calls:_trip.stops.slice(leg.fromIndex,leg.toIndex+1).map(s=>({name:stops.get(s.stopId)?.name||s.stopId,arrival:s.arrival,departure:s.departure,realtime:!!s.realtime,scheduledArrival:s.scheduledArrival??s.arrival})),coordinates:_trip.stops.slice(leg.fromIndex,leg.toIndex+1).map(s=>stops.get(s.stopId)).filter(Boolean).map(s=>[s.lon,s.lat])};const geometry=tripGeometries.get(leg.tripId);return geometry?{...leg,geometrySource:'OpenStreetMap',approximate:false,coordinates:slicePath(geometry.coordinates,geometry.stopProgress[leg.fromIndex],geometry.stopProgress[leg.toIndex])}:{...leg,approximate:true};})})),diagnostics:results.length?null:diagnoseNoTrip({q,c,stops:feed.stops,trips:effective.trips,routes,distance}),baselineArrival:fastest??null,date:q.date,meta:feed.meta,reason:results.length?null:!dayTrips(q.date).length?'No scheduled service is available for this date. Refresh the timetable or choose a covered date.':searchLimited?'The search reached its limit before finding a matching journey. Try a shorter time budget or fewer requirements.':'No matching journey found for this time and these requirements. Check another service day or relax a requirement.',limits:{horizonHours:4,walking:'Approximate straight-line links with a 30% distance allowance. Paths and crossings are not verified.',geometry:'Mapped road/track paths where a trip variant matches; labeled stop-to-stop fallback elsewhere.',search:'Bounded alternatives search; results are feasible scheduled journeys, not an exhaustive list.'}};
  }};
  planner.planRange=(query,{endTime='23:59',stepMinutes=30,maxAttempts=32}={},snapshot=null,now=Date.now()/1000)=>{
    const q=validate(query);if(q.constraints.arriveBy)throw Error('Departure ranges cannot also be arrive-by searches.');
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime)||!Number.isInteger(stepMinutes)||stepMinutes<1||!Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>48)throw Error('Invalid departure range.');
    const end=seconds(endTime+':00');if(end<q.time)throw Error('Departure range ends before it starts.');
    const attempts=[];let last;
    for(let time=q.time;time<=end&&attempts.length<maxAttempts;time+=stepMinutes*60){
      const at=[Math.floor(time/3600),Math.floor(time/60)%60,time%60].map(n=>String(n).padStart(2,'0')).join(':');
      last=planner.plan({...query,time:at},snapshot,now);attempts.push({time:at,found:last.options.length,searchLimited:last.searchLimited,metrics:last.searchMetrics});
      if(last.options.length)break;
    }
    return {...last,searchLimited:true,departureRange:{start:query.time,end:endTime,stepMinutes,attempts,exhaustive:false,meaning:'Bounded departure sampling, not an exhaustive profile query or proof of impossibility.'}};
  };
  planner.serviceOptions=query=>{
    validate(query);const started=performance.now(),alternatives=[];let checked=0,incomplete=false;
    const candidates=[];
    if(!query.constraints?.arriveBy){const t=seconds(query.time.length===5?query.time+':00':query.time)+7200;if(t<86400)candidates.push({date:query.date,time:`${String(Math.floor(t/3600)).padStart(2,'0')}:${String(Math.floor(t/60)%60).padStart(2,'0')}`,kind:'later'});}
    for(let i=1;i<=7;i++)candidates.push({date:dateOffset(query.date,i),time:query.time,kind:'future'});
    for(let i=1;i<=7;i++)candidates.push({date:dateOffset(query.date,-i),time:query.time,kind:'publishedPast'});
    const signatures=new Set();diagnosticMode=true;
    try{for(const candidate of candidates){
      const compact=candidate.date.replaceAll('-','');if(compact<feed.meta.startDate||compact>feed.meta.endDate)continue;
      if(performance.now()-started>3500){incomplete=true;break;}
      const signature=[...activeServices(feed,candidate.date)].sort().join('|')+'|'+candidate.time+'|'+candidate.kind;if(signatures.has(signature))continue;signatures.add(signature);checked++;
      const result=planner.plan({...query,date:candidate.date,time:candidate.time},null);incomplete||=result.searchLimited;
      if(result.options.length){const option=result.options[0];alternatives.push({...candidate,departure:option.departure,arrival:option.arrival,totalSeconds:option.totalSeconds,lines:option.legs.filter(l=>l.type==='ride').map(l=>l.route.name),basis:'published timetable, not observed operation'});if(candidate.kind==='future')break;}
    }}finally{diagnosticMode=false;}
    return {alternatives,checked,incomplete,coverage:{from:feed.meta.startDate,to:feed.meta.endDate},message:'Checked later today and representative service days within seven days either side, using the same trip requirements. Published past schedules are not predictions. No historical live archive is available.'};
  };
  return planner;
}
