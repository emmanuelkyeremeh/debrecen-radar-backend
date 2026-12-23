import {slicePath} from '../../shared/path-geometry.js';
import {applyTripUpdates} from './trip-updates.js';
import { activeServices, seconds } from './gtfs.js';
export const distance = (a,b) => { const rad = Math.PI/180; const x=(b.lon-a.lon)*rad*Math.cos((a.lat+b.lat)/2*rad), y=(b.lat-a.lat)*rad; return Math.hypot(x,y)*6371000; };
const walkSeconds = meters => Math.ceil(meters * 1.3 / 1.25); // detour allowance, still approximate
const dateOffset = (date, offset) => new Date(Date.parse(date+'T12:00:00Z')+offset*86400000).toISOString().slice(0,10);
export function createRouter(feed) {
  const tripGeometries=new Map(feed.trips.filter(t=>t.geometry).map(t=>[t.id,t]));
  const stops = new Map(feed.stops.map(s=>[s.id,s]));
  const routes = new Map(feed.routes.map(r=>[r.id,r]));
  const neighbors = new Map(feed.stops.map(s=>[s.id,feed.stops.filter(t=>t.id!==s.id && distance(s,t)<=250).map(t=>({stop:t,meters:Math.ceil(distance(s,t)*1.3)}))]));
  const days = new Map();
  function dayTrips(date) {
    if (days.has(date)) return days.get(date);
    const trips=[];
    for (const offset of [-1,0,1]) {
      const active=activeServices(feed,dateOffset(date,offset));
      for (const t of feed.trips) if (active.has(t.serviceId) && t.stops.length>1) trips.push({...t,key:t.id+':'+offset,serviceDate:dateOffset(date,offset).replaceAll('-',''),dayOffset:offset,stops:t.stops.map(s=>({...s,arrival:s.arrival+offset*86400,departure:s.departure+offset*86400}))});
    }
    trips.sort((a,b)=>a.stops[0].departure-b.stops[0].departure);
    if (days.size>4) days.clear(); days.set(date,trips); return trips;
  }
  function endpoint(value) {
    if (typeof value==='string' && stops.has(value)) return {...stops.get(value),exact:true};
    if (value && Number.isFinite(value.lat) && Number.isFinite(value.lon) && value.lat>=47.3 && value.lat<=47.8 && value.lon>=21.3 && value.lon<=22) return {lat:value.lat,lon:value.lon,name:String(value.name||'Map pin').slice(0,100)};
    throw new Error('Choose a DKV stop or a map pin in the Debrecen area.');
  }
  function validate(q) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(q.date||'') || Number.isNaN(Date.parse(q.date)) || new Date(q.date).toISOString().slice(0,10)!==q.date) throw new Error('Choose a valid service date.');
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(q.time||'')) throw new Error('Choose a departure time.');
    const c={maxTransfers:2,maxWalk:800,extraMinutes:10,requiredLine:'',via:'',preferLessWalking:false,...q.constraints};
    if (!Number.isInteger(c.maxTransfers)||c.maxTransfers<0||c.maxTransfers>3) throw new Error('Transfers must be between 0 and 3.');
    if (!Number.isFinite(c.maxWalk)||c.maxWalk<0||c.maxWalk>2000) throw new Error('Walking limit must be 0–2000 metres.');
    if (!Number.isFinite(c.extraMinutes)||c.extraMinutes<0||c.extraMinutes>10) throw new Error('Extra time must be 0–10 minutes.');
    if(typeof c.preferLessWalking!=='boolean') throw new Error('Invalid walking preference.');
    if (typeof c.requiredLine!=='string'||(c.requiredLine && !feed.routes.some(r=>r.name===c.requiredLine))) throw new Error('Choose a line from this feed.');
    if (typeof c.via!=='string'||(c.via && !stops.has(c.via))) throw new Error('Choose a transfer stop from this feed.');
    return {from:endpoint(q.from),to:endpoint(q.to),date:q.date,time:seconds(q.time.length===5?q.time+':00':q.time),constraints:c};
  }
  function search(q,c,baselineOnly=false,timetable=dayTrips(q.date)) {
    const horizon=q.time+4*3600;
    const trips=timetable.filter(t=>t.stops.at(-1).arrival>=q.time && t.stops[0].departure<=horizon);
    const candidates=(point)=> feed.stops.map(stop=>{const d=distance(point,stop);return {stop,meters:Math.ceil(d*1.3),time:walkSeconds(d)};}).filter(s=>s.meters<=c.maxWalk).sort((a,b)=>a.meters-b.meters).slice(0,16);
    const origins=candidates(q.from), destinations=candidates(q.to);
    let previous=new Map(), answers=[];
    function add(map, id, label) {
      if(label.walk>c.maxWalk || label.at>horizon) return;
      const list=map.get(id)||[];
      const sig=label.legs.filter(l=>l.type==='ride').map(l=>l.route.id).join('/');
      const group=list.filter(l=>l.line===label.line && l.via===label.via && l.sig===sig);
      if(group.some(l=>l.at<=label.at && l.walk<=label.walk)) return;
      const next=list.filter(l=>!(l.line===label.line && l.via===label.via && l.sig===sig && l.at>=label.at && l.walk>=label.walk));
      next.push({...label,sig}); next.sort((a,b)=>a.at-b.at || a.walk-b.walk);
      // Keep state groups separate so hard constraints cannot be pruned by unconstrained paths.
      const counts=new Map(); map.set(id,next.filter(l=>{const key=Number(l.line)+':'+Number(l.via);const n=(counts.get(key)||0)+1;counts.set(key,n);return n<=(baselineOnly?2:6);}));
    }
    for(const o of origins) add(previous,o.stop.id,{at:q.time+o.time,walk:o.meters,line:!c.requiredLine,via:!c.via,legs:o.meters?[{type:'walk',from:q.from,to:o.stop,departure:q.time,arrival:q.time+o.time,meters:o.meters,approximate:true}]:[]});
    for(let round=0;round<=c.maxTransfers;round++) {
      const current=new Map();
      for(const trip of trips) {
        const route=routes.get(trip.routeId);
        let onboard=[];
        for(let i=0;i<trip.stops.length;i++) {
          const call=trip.stops[i],stop=stops.get(call.stopId); if(!stop) continue;
          if(call.dropoff) for(const b of onboard) {
            if(call.arrival<b.departure) continue;
            const leg={type:'ride',tripId:trip.id,route,headsign:trip.headsign,from:b.stop,to:stop,departure:b.departure,arrival:call.arrival,realtime:!!(b.realtime||call.realtime),scheduledDeparture:b.scheduledDeparture,scheduledArrival:call.scheduledArrival??call.arrival,calls:trip.stops.slice(b.index,i+1).map(s=>({name:stops.get(s.stopId)?.name||s.stopId,arrival:s.arrival,departure:s.departure,realtime:!!s.realtime,scheduledArrival:s.scheduledArrival??s.arrival})),fromIndex:b.index,toIndex:i,coordinates:trip.stops.slice(b.index,i+1).map(s=>stops.get(s.stopId)).filter(Boolean).map(s=>[s.lon,s.lat])};
            add(current,stop.id,{at:call.arrival,walk:b.label.walk,line:b.label.line||route.name===c.requiredLine,via:b.label.via,legs:[...b.label.legs,leg]});
          }
          if(call.pickup && call.departure<=horizon) for(const label of previous.get(stop.id)||[]) {
            const rides=label.legs.filter(l=>l.type==='ride');
            const buffer=round>0?60:0;
            if(label.at+buffer>call.departure || (rides.some(l=>l.tripId===trip.id) || rides.at(-1)?.route.id===route.id)) continue;
            // via means the rider actually changes vehicles at this stop (or its same-name platform).
            const via=label.via || (round>0 && c.via && (stop.id===c.via || (stops.get(c.via)?.name===stop.name)));
            const candidate={...label,via};
            const same=b=>b.label.line===candidate.line && b.label.via===candidate.via && b.label.sig===candidate.sig;
            if(!onboard.some(b=>same(b)&&b.label.walk<=candidate.walk)) {onboard=onboard.filter(b=>!(same(b)&&b.label.walk>=candidate.walk));onboard.push({label:candidate,index:i,stop,departure:call.departure,scheduledDeparture:call.scheduledDeparture??call.departure,realtime:call.realtime});}
          }
        }
      }
      // A single approximate footpath between each pair of rides; never chain footpaths.
      const arrivals=[...current].flatMap(([id,labels])=>labels.map(label=>({id,label})));
      for(const {id,label} of arrivals) for(const n of neighbors.get(id)||[]) {
        const duration=Math.ceil(n.meters/1.25);
        add(current,n.stop.id,{...label,at:label.at+duration,walk:label.walk+n.meters,legs:[...label.legs,{type:'walk',from:stops.get(id),to:n.stop,departure:label.at,arrival:label.at+duration,meters:n.meters,approximate:true}]});
      }
      for(const d of destinations) for(const label of current.get(d.stop.id)||[]) if(label.line && label.via && label.walk+d.meters<=c.maxWalk) {
        const legs=d.meters?[...label.legs,{type:'walk',from:d.stop,to:q.to,departure:label.at,arrival:label.at+d.time,meters:d.meters,approximate:true}]:label.legs;
        answers.push({arrival:label.at+d.time,walk:label.walk+d.meters,legs});
      }
      previous=current;
    }
    answers.sort((a,b)=>a.arrival-b.arrival||a.walk-b.walk);
    const seen=new Set();
    return answers.filter(a=>{const key=a.legs.filter(l=>l.type==='ride').map(l=>l.route.id).join('|');if(seen.has(key))return false;seen.add(key);return true;}).map(a=>{
      const rides=a.legs.filter(l=>l.type==='ride'), walkSeconds=a.legs.filter(l=>l.type==='walk').reduce((n,l)=>n+l.arrival-l.departure,0),rideSeconds=rides.reduce((n,l)=>n+l.arrival-l.departure,0);
      return {...a,departure:rides[0]?.departure,requestedDeparture:q.time,totalSeconds:a.arrival-q.time,walkSeconds,rideSeconds,waitSeconds:a.arrival-q.time-walkSeconds-rideSeconds,transfers:rides.length-1,scheduled:!rides.some(l=>l.realtime)};
    });
  }
  return {validate,plan(query,snapshot=null,now=Date.now()/1000) {
    const q=validate(query),c=q.constraints;
    const effective=applyTripUpdates(dayTrips(q.date),snapshot,now);
    const baseline=search(q,{...c,requiredLine:'',via:'',maxTransfers:3,maxWalk:2000},true,effective.trips);
    const fastest=baseline[0]?.arrival;
    let results=search(q,c,false,effective.trips).filter(a=>fastest===undefined||a.arrival<=fastest+c.extraMinutes*60);
    results=results.filter(a=>!results.some(b=>b.transfers<a.transfers&&b.arrival<=a.arrival&&b.walk<=a.walk));
    results.sort((a,b)=>a.arrival-b.arrival||a.transfers-b.transfers||a.walk-b.walk);
    if(c.preferLessWalking)results.sort((a,b)=>a.walk-b.walk||a.arrival-b.arrival);
    return {realtime:{appliedTrips:effective.appliedTrips,canceledTrips:effective.canceledTrips,headerTimestamp:effective.headerTimestamp},computedAt:new Date(now*1000).toISOString(),options:results.slice(0,6).map(option=>({...option,legs:option.legs.map(leg=>{if(leg.type!=='ride')return leg;const geometry=tripGeometries.get(leg.tripId)?.geometry;return geometry?{...leg,geometrySource:'OpenStreetMap',approximate:false,coordinates:slicePath(geometry.coordinates,geometry.stopProgress[leg.fromIndex],geometry.stopProgress[leg.toIndex])}:{...leg,approximate:true};})})),baselineArrival:fastest??null,date:q.date,meta:feed.meta,reason:results.length?null:!dayTrips(q.date).length?'No scheduled service is available for this date. Refresh the timetable or choose a covered date.':'No trips match your preferences in the next four hours. Try a different departure time, allow more walking, or change your line and transfer preferences.',limits:{horizonHours:4,walking:'Approximate straight-line links with a 30% distance allowance. Paths and crossings are not verified.',geometry:'Mapped road/track paths where a trip variant matches; labeled stop-to-stop fallback elsewhere.',search:'Bounded alternatives search; results are feasible scheduled journeys, not an exhaustive list.'}};
  }};
}
