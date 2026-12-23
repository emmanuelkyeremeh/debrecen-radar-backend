import {metresBetween,bearingBetween,matchRouteProgress,constrainHeading} from '../../shared/route-geometry.js';
export {metresBetween,bearingBetween};
export function tripDirection(position,trip,stops,context={}){
 const calls=(trip?.stops||[]).map(s=>({...stops.get(s.stopId),id:s.stopId,sequence:s.sequence})).filter(s=>Number.isFinite(s.lat)&&Number.isFinite(s.lon));if(calls.length<2)return null;
 let index=Number.isInteger(context.currentStopSequence)?calls.findIndex(s=>s.sequence===context.currentStopSequence&&(!context.stopId||s.id===context.stopId)):-1;
 if(index<0&&context.stopId)index=calls.findIndex(s=>s.id===context.stopId);
 const atStop=index>=0&&context.currentStatus==='STOPPED_AT'&&metresBetween(position,calls[index])<=25;
 const hintIndex=index<0?null:atStop?Math.min(index,calls.length-2):Math.max(0,index-1);
 return matchRouteProgress(calls,position,{hintIndex})?.bearing??null;
}
export function createDirectionTracker(){const previous=new Map();return {resolve(vehicle){
 const prior=previous.get(vehicle.id),before=prior?.tripId===vehicle.tripId?prior:null,dt=vehicle.timestamp-(before?.timestamp||0);let bearing=vehicle.bearing??before?.bearing??0,source=vehicle.bearingSource||before?.bearingSource||'uncertain';
 if(before&&dt>0&&dt<=180){const distance=metresBetween(before,vehicle);if(distance>=8&&distance<=dt*45+20){const measured=bearingBetween(before,vehicle);bearing=constrainHeading(measured,vehicle.tripRoute?.bearing,vehicle.tripRoute?.distanceToRoute??Infinity);source=bearing===measured?'movement':'route';}else if(distance<8&&before.bearingSource==='movement'){bearing=constrainHeading(before.bearing,vehicle.tripRoute?.bearing,vehicle.tripRoute?.distanceToRoute??Infinity);source=bearing===before.bearing?'movement':'route';}}
 else if(before&&vehicle.timestamp<=before.timestamp){bearing=before.bearing;source=before.bearingSource;}
 const result={...vehicle,bearing,bearingSource:source};if(!before||vehicle.timestamp>=before.timestamp)previous.set(vehicle.id,result);if(previous.size>1000)previous.delete(previous.keys().next().value);return result;
 }};}
