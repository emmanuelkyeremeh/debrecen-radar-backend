import {projectPath} from '../../shared/path-geometry.js';
import {metresBetween,matchRouteProgress} from '../../shared/route-geometry.js';
import {serviceEpoch} from './trip-updates.js';
export function describeVehicleRoute(trip,stops,context,source='matched'){
 if(!trip)return null;
 const calls=trip.stops.map(call=>{const stop=stops.get(call.stopId);return stop?{id:stop.id,name:stop.name,lat:stop.lat,lon:stop.lon,sequence:call.sequence,arrival:call.arrival}:null;}).filter(Boolean);
 if(calls.length<2)return null;
 let targetIndex=Number.isInteger(context.currentStopSequence)?calls.findIndex(s=>s.sequence===context.currentStopSequence&&(!context.stopId||s.id===context.stopId)):-1;
 if(targetIndex<0&&context.stopId){const matches=calls.map((s,i)=>s.id===context.stopId?i:-1).filter(i=>i>=0);
  if(matches.length===1)targetIndex=matches[0];
  else if(matches.length>1&&context.timestamp&&/^\d{8}$/.test(context.trip?.startDate||'')){const seconds=Number(context.timestamp)-serviceEpoch(context.trip.startDate);targetIndex=matches.sort((a,b)=>Math.abs(calls[a].arrival-seconds)-Math.abs(calls[b].arrival-seconds))[0];}
 }
 const position={lat:context.position.latitude,lon:context.position.longitude};
 const atStop=targetIndex>=0&&context.currentStatus==='STOPPED_AT'&&metresBetween(position,calls[targetIndex])<=30;
 const hintIndex=targetIndex<0?null:atStop?Math.min(targetIndex,calls.length-2):Math.max(0,targetIndex-1);
 const match=matchRouteProgress(calls,position,{hintIndex});if(!match)return null;
 const {segmentIndex,fraction,rawFraction}=match;
 const geometry=trip.geometry;const road=geometry?projectPath(geometry.coordinates,position,{hintProgress:(geometry.stopProgress[segmentIndex]+geometry.stopProgress[segmentIndex+1])/2,minProgress:Math.max(0,geometry.stopProgress[Math.max(0,segmentIndex-1)]-40),maxProgress:geometry.stopProgress[Math.min(calls.length-1,segmentIndex+3)]+40}):null;
 const complete=atStop&&targetIndex===calls.length-1;
 const notStarted=!complete&&targetIndex===0&&!atStop&&segmentIndex===0&&rawFraction<0;

 return {tripId:trip.id,source,approximate:!geometry,geometry:geometry||null,progressSource:targetIndex>=0?'reported-stop':'nearest-segment',segmentIndex,fraction,projection:road?.point||match.point,bearing:road?.bearing??match.bearing,distanceToRoute:road?.distance??match.distance,progressMetres:road?.progressMetres??match.progressMetres,complete,notStarted,stops:calls.map(({arrival,...s})=>s)};
}
