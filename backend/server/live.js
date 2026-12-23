import {constrainHeading} from '../../shared/route-geometry.js';
import {describeVehicleRoute} from './vehicle-route.js';
import {tripDirection,createDirectionTracker} from './direction.js';
import bindings from 'gtfs-realtime-bindings';
import { RT_BASE, activeServices } from './gtfs.js';
const FeedMessage=bindings.transit_realtime.FeedMessage;
export function decodeVehicles(bytes,feed,now=Date.now()/1000) {
  const message=FeedMessage.toObject(FeedMessage.decode(bytes),{longs:Number,enums:String});
  const trips=new Map(feed.trips.map(t=>[t.id,t]));const routes=new Map(feed.routes.map(r=>[r.id,r]));const stops=new Map(feed.stops.map(s=>[s.id,s]));
  const terminal=t=>t.headsign||stops.get(t.stops.at(-1)?.stopId)?.name||null;
  const headerTimestamp=Number(message.header.timestamp||0);
  const vehicles=(message.entity||[]).filter(e=>e.vehicle?.position).map(e=>{
    const v=e.vehicle,trip=trips.get(v.trip?.tripId),route=routes.get(trip?.routeId||v.trip?.routeId);
    let headsign=trip?terminal(trip):null,destinationSource=headsign?'trip':null;
    if(!headsign&&route&&Number.isInteger(v.trip?.directionId)) {
      const date=v.trip.startDate;const active=date&&/^\d{8}$/.test(date)?activeServices(feed,`${date.slice(0,4)}-${date.slice(4,6)}-${date.slice(6,8)}`):null;
      const candidates=feed.trips.filter(t=>t.routeId===route.id&&t.directionId===v.trip.directionId&&(!active||active.has(t.serviceId))&&(!v.stopId||t.stops.some(s=>s.stopId===v.stopId)));
      const names=[...new Set(candidates.map(terminal).filter(Boolean))];
      if(names.length===1){headsign=names[0];destinationSource='route-direction';}
    }
    const position={lat:v.position.latitude,lon:v.position.longitude};
    const reportedBearing=Number.isFinite(v.position.bearing)&&v.position.bearing>=0&&v.position.bearing<360?v.position.bearing:null;
    let directionTrip=trip,routeTrip=trip;
    if(!directionTrip&&route){const activeDate=v.trip?.startDate;const active=activeDate&&/^\d{8}$/.test(activeDate)?activeServices(feed,`${activeDate.slice(0,4)}-${activeDate.slice(4,6)}-${activeDate.slice(6,8)}`):null;
      const candidates=feed.trips.filter(t=>t.routeId===route.id&&(!Number.isInteger(v.trip?.directionId)||t.directionId===v.trip.directionId)&&(!active||active.has(t.serviceId))&&(!v.stopId||t.stops.some(s=>s.stopId===v.stopId)));
      if(candidates.length){const time=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Budapest',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(Number(v.timestamp||message.header.timestamp||Math.floor(now))*1000)).map(p=>[p.type,p.value]));const seconds=+time.hour*3600+ +time.minute*60+ +time.second;
        candidates.sort((a,b)=>{const call=t=>t.stops.find(s=>s.stopId===v.stopId)||t.stops[0];return Math.abs(call(a).arrival-seconds)-Math.abs(call(b).arrival-seconds);});directionTrip=candidates[0];if(new Set(candidates.map(t=>t.stops.map(s=>s.stopId).join('|'))).size===1)routeTrip=directionTrip;}
    }
    const tripRoute=describeVehicleRoute(routeTrip,stops,v,trip?'matched':'inferred');
    const routeBearing=tripRoute?.bearing??tripDirection(position,directionTrip,stops,v);
    // Zero is a valid north heading, but this feed frequently supplies it as a placeholder.
    const rawBearing=reportedBearing!==null&&reportedBearing!==0?reportedBearing:routeBearing??reportedBearing??0;
    const bearing=constrainHeading(rawBearing,routeBearing,tripRoute?.distanceToRoute??Infinity);
    const bearingSource=bearing!==rawBearing?'route':reportedBearing!==null&&reportedBearing!==0?'reported':routeBearing!==null?'route':reportedBearing!==null?'reported':'uncertain';
    const timestamp=Number(v.timestamp||0),ageSeconds=timestamp?Math.round(now-timestamp):null;
    return {id:e.id,label:v.vehicle?.label||v.vehicle?.id||e.id,tripId:v.trip?.tripId,route:route||null,matched:!!trip,lat:v.position.latitude,lon:v.position.longitude,headsign,destinationSource,routeName:route?.longName||null,tripRoute,bearing,bearingSource,reportedBearing,timestamp:timestamp||null,ageSeconds,stale:ageSeconds===null||ageSeconds>120||ageSeconds< -30};
  }).filter(v=>v.lat>47.3&&v.lat<47.8&&v.lon>21.3&&v.lon<22);
  const ages=vehicles.map(v=>v.ageSeconds).filter(v=>v!==null).sort((a,b)=>a-b);
  return {vehicles,headerTimestamp,headerAgeSeconds:headerTimestamp?Math.round(now-headerTimestamp):null,checkedAt:new Date(now*1000).toISOString(),matched:vehicles.filter(v=>v.matched).length,medianAgeSeconds:ages.length?ages[Math.floor(ages.length/2)]:null,stale:!headerTimestamp||now-headerTimestamp>120||now<headerTimestamp-30,source:RT_BASE+'vehicle-positions.pb'};
}
export function createLiveCache(feed,{enabled=true,fetcher=fetch,now=()=>Date.now(),decode=decodeVehicles,loadSnapshot=null,saveSnapshot=null}={}) {
  const directions=createDirectionTracker();
  let cache=null,lastAttempt=-Infinity,error=null,inflight=null,restore=null,failures=0,retryAfter=20000,lastSaved=-Infinity;
  function fail(message){error=message;failures++;retryAfter=Math.min(20000,2000*2**Math.min(failures-1,4));}
  function restoreOnce(){return restore??=(async()=>{if(!enabled||!loadSnapshot)return;try{const bytes=await loadSnapshot();if(!bytes)return;const saved=decode(bytes,feed,now()/1000),age=now()/1000-saved.headerTimestamp;if(saved.headerTimestamp&&age>=-30&&age<=900)cache=saved;}catch{/* A missing/invalid saved feed never prevents fresh requests. */}})();}
  function refresh(){
    if(inflight)return inflight;
    lastAttempt=now();
    inflight=Promise.resolve().then(async()=>{try{
      const response=await fetcher(RT_BASE+'vehicle-positions.pb',{headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw new Error(`Vehicle feed HTTP ${response.status}`);
      const bytes=new Uint8Array(await response.arrayBuffer()),next=decode(bytes,feed,now()/1000);
      // A transient empty provider response must not erase a recently received fleet.
      if(!next.vehicles.length&&cache?.vehicles.length&&now()/1000-cache.headerTimestamp<300){fail('Vehicle feed returned an empty snapshot.');return;}
      cache={...next,vehicles:next.vehicles.map(v=>directions.resolve(v))};error=null;failures=0;retryAfter=20000;
      if(saveSnapshot&&now()-lastSaved>=60000){lastSaved=now();try{await saveSnapshot(bytes);}catch{/* Persistence is optional; the live map remains usable. */}}
    }catch(e){fail(e.message);}}).finally(()=>{inflight=null;});return inflight;
  }
  return async()=>{
    await restoreOnce();
    if(enabled&&now()-lastAttempt>=retryAfter)refresh();
    // Every cold-start caller shares the first fetch, even during its retry cooldown.
    if(enabled&&!cache&&inflight)await inflight;
    const seconds=now()/1000;
    return {...(cache||{vehicles:[],headerTimestamp:null,checkedAt:null}),vehicles:(cache?.vehicles||[]).map(v=>{const ageSeconds=v.timestamp?Math.round(seconds-v.timestamp):null;return {...v,ageSeconds,stale:ageSeconds===null||ageSeconds>120||ageSeconds< -30};}),stale:!cache?.headerTimestamp||seconds-cache.headerTimestamp>120||seconds<cache.headerTimestamp-30,enabled,refreshing:!!inflight,error:enabled?error:'Live feed disabled. Scheduled routing remains available.'};
  };
}
