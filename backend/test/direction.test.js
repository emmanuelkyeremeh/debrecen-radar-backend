import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bearingBetween,tripDirection,createDirectionTracker} from '../server/direction.js';
import {movementBearing} from '../../frontend/src/map-utils.js';
const origin={lat:47.53,lon:21.62};
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1,`${actual} should be near ${expected}`);
test('measured bearings distinguish east, west, north and south',()=>{
 close(bearingBetween(origin,{...origin,lon:21.621}),90);close(bearingBetween(origin,{...origin,lon:21.619}),270);close(bearingBetween(origin,{...origin,lat:47.531}),0);close(bearingBetween(origin,{...origin,lat:47.529}),180);
});
test('23Y moving left to right overrides an incorrect zero-degree report',()=>{
 const tracker=createDirectionTracker();tracker.resolve({...origin,id:'23Y',timestamp:1000,bearing:0,bearingSource:'reported',stale:false});const v={...origin,lon:21.621,id:'23Y',timestamp:1020,bearing:0,bearingSource:'reported',stale:false};const result=tracker.resolve(v);close(result.bearing,90);assert.equal(result.bearingSource,'movement');close(movementBearing({...origin,timestamp:1000},v),90);
});
test('repeated snapshots and small GPS jitter retain the established direction',()=>{
 const tracker=createDirectionTracker();tracker.resolve({...origin,id:'v',timestamp:1000,bearing:0,stale:false});const east={...origin,lon:21.621,id:'v',timestamp:1020,bearing:0,stale:false};tracker.resolve(east);close(tracker.resolve(east).bearing,90);close(tracker.resolve({...east,lon:21.621001,timestamp:1040}).bearing,90);
});
test('out-of-order samples and implausible jumps are not movement evidence',()=>{
 assert.equal(movementBearing({...origin,timestamp:1020},{...origin,lon:21.621,timestamp:1000}),null);assert.equal(movementBearing({...origin,timestamp:1000},{...origin,lon:22,timestamp:1001}),null);
 const tracker=createDirectionTracker();tracker.resolve({...origin,id:'v',timestamp:1000,bearing:45,bearingSource:'route',stale:false});assert.equal(tracker.resolve({...origin,lon:22,id:'v',timestamp:1001,bearing:120,bearingSource:'route',stale:false}).bearing,120);
});
test('stop-order fallback uses the local segment instead of aiming at the terminus',()=>{
 const stops=new Map([['a',origin],['b',{...origin,lon:21.63}],['c',{lat:47.6,lon:21.63}]]);const trip={stops:[{stopId:'a',sequence:1},{stopId:'b',sequence:2},{stopId:'c',sequence:3}]};close(tripDirection(origin,trip,stops,{currentStopSequence:2,stopId:'b',currentStatus:'IN_TRANSIT_TO'}),90);close(tripDirection(stops.get('b'),trip,stops,{stopId:'b',currentStatus:'STOPPED_AT'}),0);
});
test('an arrow heading remains defined when only fallback information is available',()=>{
 const result=createDirectionTracker().resolve({...origin,id:'unknown',timestamp:1000,stale:false});assert.ok(Number.isFinite(result.bearing));assert.equal(result.bearingSource,'uncertain');
});
test('older reports cannot rotate a vehicle away from its established movement',()=>{
 const tracker=createDirectionTracker();tracker.resolve({...origin,id:'v',timestamp:1000,bearing:0});tracker.resolve({...origin,lon:21.621,id:'v',timestamp:1020,bearing:0});close(tracker.resolve({...origin,id:'v',timestamp:990,bearing:180,bearingSource:'reported'}).bearing,90);
});
test('an inaccurate stopped status cannot point a moving bus toward the following turn',()=>{
 const stops=new Map([['a',origin],['b',{...origin,lon:21.63}],['c',{lat:47.6,lon:21.63}]]);const trip={stops:[{stopId:'a',sequence:1},{stopId:'b',sequence:2},{stopId:'c',sequence:3}]};close(tripDirection(origin,trip,stops,{stopId:'b',currentStatus:'STOPPED_AT'}),90);
});
