import {test} from 'node:test';
import assert from 'node:assert/strict';
import {describeVehicleRoute} from '../server/vehicle-route.js';
import {splitVehicleRoute,vehicleRouteGeoJSON} from '../../frontend/src/map-utils.js';
const stops=new Map([['a',{id:'a',name:'Start',lat:47.50,lon:21.60}],['b',{id:'b',name:'Middle',lat:47.51,lon:21.61}],['c',{id:'c',name:'Terminus',lat:47.52,lon:21.62}]]);
const trip={id:'trip',stops:[{stopId:'a',sequence:1,arrival:28800},{stopId:'b',sequence:2,arrival:29400},{stopId:'c',sequence:3,arrival:30000}]};
const context={position:{latitude:47.505,longitude:21.605},currentStopSequence:2,stopId:'b',currentStatus:'IN_TRANSIT_TO'};
test('vehicle route includes its full ordered stops and splits at the moving vehicle',()=>{
 const route=describeVehicleRoute(trip,stops,context);assert.equal(route.segmentIndex,0);assert.equal(route.source,'matched');assert.deepEqual(route.stops.map(s=>s.id),['a','b','c']);const split=splitVehicleRoute(route,{lat:47.505,lon:21.605});assert.deepEqual(split.completed.map(p=>p.map(x=>+x.toFixed(8))),[[21.60,47.50],[21.605,47.505]]);assert.deepEqual(split.remaining.map(p=>p.map(x=>+x.toFixed(8))),[[21.605,47.505],[21.61,47.51],[21.62,47.52]]);assert.equal(split.remainingStops,2);
});
test('stopped-at middle moves that stop to the completed section',()=>{
 const route=describeVehicleRoute(trip,stops,{...context,position:{latitude:47.51,longitude:21.61},currentStatus:'STOPPED_AT'});assert.equal(route.segmentIndex,1);assert.equal(splitVehicleRoute(route,stops.get('b')).remainingStops,1);
});
test('a spurious stopped status does not mark a distant next stop completed',()=>{
 const route=describeVehicleRoute(trip,stops,{...context,currentStatus:'STOPPED_AT'});assert.equal(route.segmentIndex,0);
});
test('terminus completion and approaching the first stop are distinguished',()=>{
 const end=describeVehicleRoute(trip,stops,{position:{latitude:47.52,longitude:21.62},stopId:'c',currentStatus:'STOPPED_AT'});assert.equal(end.complete,true);assert.equal(splitVehicleRoute(end,stops.get('c')).remaining.length,0);
 const start=describeVehicleRoute(trip,stops,{position:{latitude:47.499,longitude:21.599},stopId:'a',currentStatus:'IN_TRANSIT_TO'});assert.equal(start.notStarted,true);assert.equal(splitVehicleRoute(start,{lat:47.499,lon:21.599}).completed.length,0);
});
test('repeated stops on a loop use stop sequence rather than the first matching ID',()=>{
 const loop={id:'loop',stops:[trip.stops[0],trip.stops[1],{...trip.stops[0],sequence:3,arrival:30000},{...trip.stops[2],sequence:4,arrival:30600}]};const route=describeVehicleRoute(loop,stops,{...context,currentStopSequence:3,stopId:'a'});assert.equal(route.segmentIndex,1);assert.deepEqual(route.stops.map(s=>s.id),['a','b','a','c']);
});
test('missing stop metadata uses the closest ordered segment and labels inference',()=>{
 const route=describeVehicleRoute(trip,stops,{position:{latitude:47.515,longitude:21.615}},'inferred');assert.equal(route.segmentIndex,1);assert.equal(route.progressSource,'nearest-segment');assert.equal(route.source,'inferred');assert.equal(route.approximate,true);
});
test('route GeoJSON includes separate completed/ahead lines and progress stops',()=>{
 const tripRoute=describeVehicleRoute(trip,stops,context);const data=vehicleRouteGeoJSON({tripRoute,lat:47.505,lon:21.605});assert.equal(data.features.filter(f=>f.geometry.type==='LineString').length,2);assert.equal(data.features.filter(f=>f.geometry.type==='Point').length,3);assert.equal(data.features.filter(f=>f.geometry.type==='Point'&&f.properties.part==='completed').length,1);assert.deepEqual(vehicleRouteGeoJSON(null),{type:'FeatureCollection',features:[]});assert.equal(describeVehicleRoute(null,stops,context),null);
});
