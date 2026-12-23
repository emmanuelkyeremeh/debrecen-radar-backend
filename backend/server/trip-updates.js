import bindings from 'gtfs-realtime-bindings';
import {RT_BASE} from './gtfs.js';
const FM=bindings.transit_realtime.FeedMessage;
export const freshTimestamp=(timestamp,now)=>Number.isFinite(timestamp)&&timestamp>0&&now-timestamp<=120&&now-timestamp>=-30;
export function decodeTripUpdates(bytes,feed,now=Date.now()/1000){
 const msg=FM.toObject(FM.decode(bytes),{longs:Number,enums:String});
 const headerTimestamp=Number(msg.header?.timestamp||0),ids=new Set(feed.trips.map(t=>t.id));
 // This cache consumes full snapshots only; differential messages need a separate state machine.
 const full=msg.header?.incrementality!=='DIFFERENTIAL';
 const updates=full?(msg.entity||[]).filter(e=>e.tripUpdate&&!e.isDeleted).map(e=>{const u=e.tripUpdate;return {tripId:u.trip?.tripId,date:u.trip?.startDate,timestamp:Number(u.timestamp||headerTimestamp),relationship:u.trip?.scheduleRelationship||'SCHEDULED',delay:u.delay,stops:u.stopTimeUpdate||[]};}).filter(u=>ids.has(u.tripId)&&/^\d{8}$/.test(u.date||'')):[];
 return {headerTimestamp,updates,stale:!full||!freshTimestamp(headerTimestamp,now),checkedAt:new Date(now*1000).toISOString()};
}
// GTFS service times are measured from local noon minus 12 hours, including DST days.
export function serviceEpoch(date){
 const y=Number(date.slice(0,4)),m=Number(date.slice(4,6))-1,d=Number(date.slice(6,8));const guess=Date.UTC(y,m,d,12);
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Budapest',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(guess)).map(p=>[p.type,p.value]));
 const represented=Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute,+parts.second);
 return (guess-(represented-guess))/1000-43200;
}
export function applyTripUpdates(trips,snapshot,now=Date.now()/1000){
 if(!snapshot||snapshot.stale||!freshTimestamp(snapshot.headerTimestamp,now))return {trips,appliedTrips:0,canceledTrips:0,headerTimestamp:null};
 const updates=new Map(snapshot.updates.filter(u=>freshTimestamp(u.timestamp,now)).map(u=>[u.tripId+'|'+u.date,u]));let appliedTrips=0,canceledTrips=0;
 const result=[];
 for(const trip of trips){
  const update=updates.get(trip.id+'|'+trip.serviceDate);if(!update){result.push(trip);continue;}
  if(update.relationship==='CANCELED'||update.relationship==='DELETED'){canceledTrips++;continue;}
  if(update.relationship!=='SCHEDULED'){result.push(trip);continue;}
  const offset=trip.dayOffset*86400,epoch=serviceEpoch(trip.serviceDate);
  const bySequence=new Map(update.stops.filter(s=>Number.isInteger(s.stopSequence)).map(s=>[s.stopSequence,s]));
  const uniqueIds=new Map();for(const stop of trip.stops)uniqueIds.set(stop.stopId,(uniqueIds.get(stop.stopId)||0)+1);
  const byId=new Map(update.stops.filter(s=>!Number.isInteger(s.stopSequence)&&uniqueIds.get(s.stopId)===1).map(s=>[s.stopId,s]));
  const validDelay=n=>Number.isFinite(n)&&Math.abs(n)<=21600;
  let delay=validDelay(update.delay)?update.delay:null,used=false;
  const stops=trip.stops.map(call=>{
   const s=bySequence.get(call.sequence)||byId.get(call.stopId);
   if(s?.stopId&&s.stopId!==call.stopId)return {...call};
   if(s?.scheduleRelationship==='NO_DATA'){delay=null;return {...call};}
   const eventDelay=(event,scheduled)=>Number.isFinite(event?.time)?Number(event.time)-(epoch+scheduled-offset):validDelay(event?.delay)?event.delay:null;
   const arrivalDelay=eventDelay(s?.arrival,call.arrival),departureDelay=eventDelay(s?.departure,call.departure);
   const a=validDelay(arrivalDelay)?arrivalDelay:validDelay(departureDelay)?departureDelay:delay;
   const d=validDelay(departureDelay)?departureDelay:a;
   if(s?.scheduleRelationship==='SKIPPED'){used=true;return {...call,pickup:false,dropoff:false};}
   if(validDelay(d))delay=d;
   if(!validDelay(a)&&!validDelay(d))return {...call};used=true;
   return {...call,scheduledArrival:call.arrival,scheduledDeparture:call.departure,arrival:call.arrival+(a??0),departure:call.departure+(d??0),realtime:true};
  });
  // Broken forecasts must not create time travel or impossible transfers.
  const monotonic=stops.every((s,i)=>s.departure>=s.arrival&&(i===0||s.arrival>=stops[i-1].departure));
  if(used&&monotonic){result.push({...trip,stops,realtime:true});appliedTrips++;}else {const skipped=new Set(stops.filter(s=>!s.pickup&&!s.dropoff).map(s=>s.sequence));result.push(skipped.size?{...trip,stops:trip.stops.map(s=>skipped.has(s.sequence)?{...s,pickup:false,dropoff:false}:s)}:trip);}
 }
 return {trips:result,appliedTrips,canceledTrips,headerTimestamp:snapshot.headerTimestamp};
}
export function createTripUpdateCache(feed,{enabled=true,fetcher=fetch}={}){
 let snapshot=null,last=0,pending=null;
 async function refresh(){last=Date.now();try{const r=await fetcher(RT_BASE+'trip-updates.pb',{headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(7000)});if(!r.ok)throw new Error('Trip updates unavailable');snapshot=decodeTripUpdates(new Uint8Array(await r.arrayBuffer()),feed);}catch{/* Keep the last snapshot; freshness is checked again by the router. */}}
 return async()=>{if(enabled&&Date.now()-last>=20000){if(!pending)pending=refresh().finally(()=>pending=null);await pending;}return enabled?snapshot:null;};
}
