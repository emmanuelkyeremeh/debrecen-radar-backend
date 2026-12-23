import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {preparePath,pointAlong,slicePath,alignStops,matchVehiclePath} from '../../shared/path-geometry.js';
import {bearingBetween,metresBetween} from '../../shared/route-geometry.js';
import {interpolatePosition,screenHeading,displayVehiclePosition,splitVehicleRoute} from '../../frontend/src/map-utils.js';
import {relationPath,attachAlignments,alignmentKey} from '../server/alignments.js';
const coordinates=[[21.6,47.5],[21.601,47.5],[21.601,47.501]];
const stops=[{id:'a',lon:21.6,lat:47.5},{id:'b',lon:21.601,lat:47.501}];
const total=preparePath(coordinates).total;
function vehicle(progress, timestamp=100){const p=pointAlong(coordinates,progress);return {id:'v',tripId:'t',timestamp,lat:p.lat,lon:p.lon,tripRoute:{segmentIndex:0,geometry:{id:'test',coordinates,stopProgress:[0,total]},stops}};}
test('path interpolation follows a right-angle road rather than cutting across the corner',()=>{
 const a=vehicle(0),b=vehicle(total,120),mid=interpolatePosition(a,b,.5);assert.ok(mid.lat===47.5||mid.lon===21.601);assert.ok(metresBetween(mid,pointAlong(coordinates,total/2))<.01);assert.ok(Number.isFinite(mid.pathBearing));
});
test('route slicing retains the intervening bend and produces a continuous completed/ahead split',()=>{
 const v=vehicle(total/2),split=splitVehicleRoute(v.tripRoute,v);assert.deepEqual(split.completed.at(-1),split.remaining[0]);assert.ok(split.completed.some(c=>c[0]===21.601&&c[1]===47.5)||split.remaining.some(c=>c[0]===21.601&&c[1]===47.5));assert.equal(slicePath(coordinates,10,total-10).length,3);
});
test('opposite-direction stops cannot match the outbound path simply because they are nearby',()=>{
 assert.ok(alignStops(coordinates,stops));assert.equal(alignStops(coordinates,[...stops].reverse()),null);
});
test('ordered loop stops retain a full traversal instead of collapsing repeated termini',()=>{
 const loop=[...coordinates,[21.6,47.501],[21.6,47.5]],points=loop.map(([lon,lat])=>({lon,lat})),match=alignStops(loop,points);assert.ok(match);assert.ok(match.stopProgress.at(-1)>250);assert.equal(match.stopProgress[0],0);
});
test('off-route GPS and a changed trip do not animate along an unrelated path',()=>{
 const a=vehicle(0),b=vehicle(total,120);b.lat+=.01;assert.equal(displayVehiclePosition(b),b);const p=interpolatePosition(a,b,.5);assert.equal(p.pathBearing,undefined);const c={...vehicle(total,120),tripId:'different'};assert.equal(interpolatePosition(a,c,.5).pathBearing,undefined);
});
test('near-path display matching is stable for repeat reports and retains the timestamp',()=>{
 const v={...vehicle(total/2),lon:21.6011};const a=displayVehiclePosition(v),b=displayVehiclePosition(v);assert.deepEqual(a,b);assert.equal(a.timestamp,v.timestamp);assert.ok(metresBetween(a,v)<30);assert.ok(matchVehiclePath(v.tripRoute,a).distance<.1);
});
test('pitched and rotated arrows follow the projected local tangent, not geographic north',()=>{
 const p={lon:21.6,lat:47.5};const projection=([lon,lat])=>({x:(lon-p.lon)*Math.cos(p.lat*Math.PI/180),y:-(lat-p.lat)*.5});assert.ok(Math.abs(screenHeading(p,45,projection)-63.435)<.02);
 const rotated=([lon,lat])=>({x:lat-p.lat,y:lon-p.lon});assert.ok(Math.abs(screenHeading(p,0,rotated)-90)<.01);
});
test('a disconnected route relation is rejected instead of inventing a straight bridge',()=>{
 const data={elements:[{type:'node',id:1,lon:21.6,lat:47.5},{type:'node',id:2,lon:21.601,lat:47.5},{type:'node',id:3,lon:21.602,lat:47.5},{type:'node',id:4,lon:21.603,lat:47.5},{type:'way',id:10,nodes:[1,2]},{type:'way',id:11,nodes:[3,4]},{type:'relation',id:20,tags:{ref:'1',route:'bus'},members:[{type:'way',ref:10,role:''},{type:'way',ref:11,role:''}]}]};assert.equal(relationPath(data,20),null);
});
test('alignment attachment uses the complete stop pattern, preventing stale timetable reuse',()=>{
 const route={id:'r',name:'1',mode:'bus'},trip={id:'t',routeId:'r',stops:stops.map(s=>({stopId:s.id}))},feed={meta:{},routes:[route],trips:[trip]},catalog={paths:[{id:'x',coordinates}],patterns:{[alignmentKey(route,trip)]:{pathId:'x',stopProgress:[0,total]}}};assert.equal(attachAlignments(feed,catalog),1);assert.equal(trip.geometry.id,'osm:x');const changed={meta:{},routes:[route],trips:[{...trip,geometry:undefined,stops:[{stopId:'different'},{stopId:'b'}]}]};assert.equal(attachAlignments(changed,catalog),0);
});
test('bundled OSM paths are finite, continuous coordinate sequences with monotonic stop progress',async()=>{
 const catalog=JSON.parse(await readFile(fileURLToPath(new URL('../geometry/osm-routes.json',import.meta.url))));const paths=new Map(catalog.paths.map(p=>[p.id,p]));assert.ok(paths.size>=4);
 for(const path of paths.values())for(const c of path.coordinates){assert.equal(c.length,2);assert.ok(c.every(Number.isFinite));assert.ok(c[0]>21&&c[0]<22.5&&c[1]>47&&c[1]<48);}
 for(const match of Object.values(catalog.patterns)){const total=preparePath(paths.get(match.pathId).coordinates).total;assert.ok(match.stopProgress[0]>=0);assert.ok(match.stopProgress.at(-1)<=total+.01);assert.ok(match.stopProgress.every((p,i)=>i===0||p>=match.stopProgress[i-1]));}
});

test('mapped journey legs retain road bends without changing timetable feasibility or times',async()=>{
 const {createRouter}=await import('../server/router.js');
 const trip={id:'t',routeId:'r',serviceId:'s',stops:stops.map((s,i)=>({stopId:s.id,sequence:i,arrival:28800+i*600,departure:28800+i*600,pickup:true,dropoff:true}))};
 const feed={meta:{},stops,routes:[{id:'r',name:'1',mode:'bus'}],trips:[trip],dates:[{date:'20261223',serviceId:'s',type:1}],calendar:[]};
 const q={from:'a',to:'b',date:'2026-12-23',time:'08:00',constraints:{maxWalk:0,maxTransfers:0}};
 const plain=createRouter(feed).plan(q).options[0];trip.geometry={id:'test',coordinates,stopProgress:[0,total]};const mapped=createRouter(feed).plan(q).options[0];
 assert.equal(mapped.arrival,plain.arrival);assert.equal(mapped.totalSeconds,plain.totalSeconds);assert.equal(mapped.legs[0].approximate,false);assert.equal(mapped.legs[0].geometrySource,'OpenStreetMap');assert.deepEqual(mapped.legs[0].coordinates,coordinates);assert.equal(plain.legs[0].approximate,true);
});
