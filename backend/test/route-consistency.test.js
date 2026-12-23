import {test} from 'node:test';
import assert from 'node:assert/strict';
import {describeVehicleRoute} from '../server/vehicle-route.js';
import {createDirectionTracker} from '../server/direction.js';
import {matchRouteProgress,angleDifference} from '../../shared/route-geometry.js';
import {splitVehicleRoute} from '../../frontend/src/map-utils.js';
const stops=[{id:'a',name:'Previous',lat:47.532,lon:21.633},{id:'b',name:'Bercsényi utca',lat:47.5364,lon:21.637},{id:'c',name:'Árpád tér',lat:47.5388,lon:21.6389},{id:'d',name:'Laktanya utca',lat:47.5413,lon:21.6409}];
const trip={id:'24-outbound',stops:stops.map((s,i)=>({stopId:s.id,sequence:i+1,arrival:48000+i*120}))};
const map=new Map(stops.map(s=>[s.id,s]));
test('a lagging Bercsenyi stop reference advances onto the outgoing segment',()=>{
 const p={lat:47.537,lon:21.6375};const route=describeVehicleRoute(trip,map,{stopId:'b',currentStatus:'IN_TRANSIT_TO',position:{latitude:p.lat,longitude:p.lon}});assert.equal(route.segmentIndex,1);const split=splitVehicleRoute(route,p);assert.equal(split.remaining[1][0],stops[2].lon);assert.equal(split.remaining[1][1],stops[2].lat);assert.ok(split.remaining[1][1]>split.remaining[0][1]);
});
test('off-chord GPS points do not create a V through the previous stop',()=>{
 const p={lat:47.537,lon:21.638};const route=describeVehicleRoute(trip,map,{stopId:'b',position:{latitude:p.lat,longitude:p.lon}});const split=splitVehicleRoute(route,p);assert.equal(route.segmentIndex,1);assert.deepEqual(split.completed.at(-1),split.remaining[0]);assert.notDeepEqual(split.remaining[0],[p.lon,p.lat]);assert.equal(split.remaining[1][1],stops[2].lat);assert.ok(split.connector.length===2);
});
test('reverse GPS drift cannot point an on-route vehicle against the known trip',()=>{
 const tracker=createDirectionTracker();const start={lat:47.5372,lon:21.63765,id:'3',tripId:'3-out',timestamp:1000,bearing:30,bearingSource:'route'};
 const end={...start,lat:47.5371,lon:21.63757,timestamp:1020};const route=describeVehicleRoute(trip,map,{stopId:'b',position:{latitude:end.lat,longitude:end.lon}});tracker.resolve({...start,tripRoute:route});const result=tracker.resolve({...end,tripRoute:route});assert.equal(result.bearingSource,'route');assert.ok(angleDifference(result.bearing,route.bearing)<1);
});
test('heading history resets when a vehicle begins a different trip',()=>{
 const tracker=createDirectionTracker();tracker.resolve({id:'bus',tripId:'old',timestamp:1000,lat:47.53,lon:21.62,bearing:180,bearingSource:'reported'});const v=tracker.resolve({id:'bus',tripId:'new',timestamp:1020,lat:47.529,lon:21.62,bearing:20,bearingSource:'route'});assert.equal(v.bearing,20);assert.equal(v.bearingSource,'route');
});
test('loop topology breaks a geographic tie without reversing the chosen trip leg',()=>{
 const loop=[stops[0],stops[1],stops[2],stops[1],stops[0]];const p={lat:47.537,lon:21.6375};const outward=matchRouteProgress(loop,p,{hintIndex:1}),inward=matchRouteProgress(loop,p,{hintIndex:2});assert.equal(outward.segmentIndex,1);assert.equal(inward.segmentIndex,2);assert.ok(angleDifference(outward.bearing,inward.bearing)>170);
});
