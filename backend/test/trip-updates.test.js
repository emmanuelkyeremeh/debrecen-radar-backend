import {test} from 'node:test';
import assert from 'node:assert/strict';
import bindings from 'gtfs-realtime-bindings';
import {createRouter} from '../server/router.js';
import {seconds} from '../server/gtfs.js';
import {decodeTripUpdates,serviceEpoch} from '../server/trip-updates.js';
const stops=[{id:'a',name:'Origin',lat:47.50,lon:21.60},{id:'b',name:'Interchange',lat:47.52,lon:21.62},{id:'c',name:'Destination',lat:47.54,lon:21.64}];
const routes=['A','B','C'].map(id=>({id,name:id,mode:'bus'}));
const trip=(id,routeId,calls)=>({id,routeId,serviceId:'daily',stops:calls.map(([stopId,time],i)=>({stopId,arrival:seconds(time),departure:seconds(time),pickup:true,dropoff:true,sequence:i+1}))});
const feed={meta:{demo:true},stops,routes,trips:[trip('a','A',[['a','08:00:00'],['b','08:10:00']]),trip('b','B',[['b','08:12:00'],['c','08:20:00']]),trip('c','C',[['a','08:03:00'],['c','08:25:00']])],dates:[],calendar:[{service_id:'daily',start_date:'20260101',end_date:'20261231',monday:'1',tuesday:'1',wednesday:'1',thursday:'1',friday:'1',saturday:'1',sunday:'1'}]};
const now=serviceEpoch('20261223')+8*3600;
const query={from:'a',to:'c',date:'2026-12-23',time:'08:00',constraints:{maxWalk:0,maxTransfers:2,extraMinutes:10}};
const snapshot=(updates,header=now)=>({headerTimestamp:header,updates:updates.map(u=>({date:'20261223',timestamp:header,relationship:'SCHEDULED',stops:[],...u})),stale:false});
test('delay updates can invalidate a previously feasible transfer and change the best option',()=>{
 const router=createRouter(feed);assert.equal(router.plan(query).options[0].arrival,seconds('08:20:00'));
 const result=router.plan(query,snapshot([{tripId:'a',delay:300}]),now);assert.equal(result.options[0].arrival,seconds('08:25:00'));assert.ok(result.options.every(o=>!o.legs.some(l=>l.tripId==='a')));assert.equal(result.realtime.appliedTrips,1);
});
test('live times carry original scheduled times and update duration accounting',()=>{
 const q={...query,constraints:{...query.constraints,requiredLine:'C'}};const result=createRouter(feed).plan(q,snapshot([{tripId:'c',delay:240}]),now);const option=result.options[0];assert.equal(option.scheduled,false);assert.equal(option.departure,seconds('08:07:00'));assert.equal(option.arrival,seconds('08:29:00'));assert.equal(option.legs[0].scheduledArrival,seconds('08:25:00'));assert.equal(option.totalSeconds,option.waitSeconds+option.rideSeconds+option.walkSeconds);
});
test('canceled services and skipped boarding stops cannot be offered',()=>{
 const q={...query,constraints:{...query.constraints,requiredLine:'C'}};const router=createRouter(feed);
 assert.equal(router.plan(q,snapshot([{tripId:'c',relationship:'CANCELED'}]),now).options.length,0);
 assert.equal(router.plan(q,snapshot([{tripId:'c',stops:[{stopSequence:1,stopId:'a',scheduleRelationship:'SKIPPED'}]}]),now).options.length,0);
});
test('stale, future-dated, wrongly dated and mismatched stop updates are not applied',()=>{
 const q={...query,constraints:{...query.constraints,requiredLine:'C'}};const router=createRouter(feed);
 for(const snap of [snapshot([{tripId:'c',delay:240}],now-121),snapshot([{tripId:'c',delay:240}],now+31),snapshot([{tripId:'c',date:'20261222',delay:240}]),snapshot([{tripId:'c',timestamp:now-121,delay:240}]),snapshot([{tripId:'c',stops:[{stopSequence:1,stopId:'wrong',departure:{delay:240}}]}])]){const result=router.plan(q,snap,now);assert.equal(result.options[0].scheduled,true);assert.equal(result.options[0].arrival,seconds('08:25:00'));}
});
test('absolute timestamps override delay fields; NO_DATA stops delay propagation',()=>{
 const router=createRouter(feed);const q={...query,constraints:{...query.constraints,requiredLine:'C'}};
 const live=router.plan(q,snapshot([{tripId:'c',stops:[{stopSequence:1,stopId:'a',departure:{time:now+8*60,delay:1}}]}]),now).options[0];assert.equal(live.departure,seconds('08:08:00'));assert.equal(live.arrival,seconds('08:30:00'));
 const reset=router.plan(q,snapshot([{tripId:'c',stops:[{stopSequence:1,stopId:'a',departure:{delay:60}},{stopSequence:2,stopId:'c',scheduleRelationship:'NO_DATA'}]}]),now).options[0];assert.equal(reset.departure,seconds('08:04:00'));assert.equal(reset.arrival,seconds('08:25:00'));
});
test('overnight updates match the original service date',()=>{
 const f={...feed,trips:[trip('night','C',[['a','24:05:00'],['c','24:25:00']])]};const clock=serviceEpoch('20261224');const result=createRouter(f).plan({...query,date:'2026-12-24',time:'00:00'},snapshot([{tripId:'night',delay:60,timestamp:clock}],clock),clock);assert.equal(result.options[0].arrival,26*60);assert.equal(result.options[0].scheduled,false);
});
test('protobuf decoder ignores unknown trips and differential messages',()=>{
 const FM=bindings.transit_realtime.FeedMessage;const msg={header:{gtfsRealtimeVersion:'2.0',timestamp:now},entity:[{id:'c',tripUpdate:{trip:{tripId:'c',startDate:'20261223'},delay:120,timestamp:now}},{id:'unknown',tripUpdate:{trip:{tripId:'unknown',startDate:'20261223'},delay:120,timestamp:now}}]};
 const decode=m=>decodeTripUpdates(FM.encode(FM.create(m)).finish(),feed,now);assert.equal(decode(msg).updates.length,1);msg.header.incrementality=1;assert.equal(decode(msg).stale,true);assert.equal(decode(msg).updates.length,0);
});
test('leave-now searches use seconds so already departed connections disappear',()=>{
 const result=createRouter(feed).plan({...query,time:'08:00:30'});assert.equal(result.options[0].arrival,seconds('08:25:00'));assert.ok(result.options.every(o=>o.legs[0].departure>=seconds('08:00:30')));
});
test('invalid forecasts cannot restore a stop marked skipped',()=>{
 const q={...query,constraints:{...query.constraints,requiredLine:'C'}};const snap=snapshot([{tripId:'c',stops:[{stopSequence:1,stopId:'a',scheduleRelationship:'SKIPPED'},{stopSequence:2,stopId:'c',arrival:{delay:-3600}}]}]);assert.equal(createRouter(feed).plan(q,snap,now).options.length,0);
});
