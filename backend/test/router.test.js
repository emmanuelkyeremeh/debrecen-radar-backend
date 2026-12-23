import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRouter } from '../server/router.js';
import { activeServices, seconds, parseGtfs } from '../server/gtfs.js';
import { decodeVehicles } from '../server/live.js';
import { demoFeed } from '../server/demo.js';
import bindings from 'gtfs-realtime-bindings';
import { zipSync, strToU8 } from 'fflate';
const stops=[{id:'a',name:'Origin',lat:47.50,lon:21.60},{id:'b',name:'Interchange',lat:47.52,lon:21.62},{id:'c',name:'Destination',lat:47.54,lon:21.64},{id:'d',name:'Isolated',lat:47.60,lon:21.70}];
const routes=['A','B','C','D'].map(id=>({id,name:id,mode:'bus'}));
const trip=(id,routeId,calls)=>({id,routeId,serviceId:'weekday',stops:calls.map(([stopId,time],i)=>({stopId,arrival:seconds(time),departure:seconds(time),pickup:true,dropoff:true,sequence:i}))});
const feed={meta:{demo:true},stops,routes,trips:[trip('a','A',[['a','08:00:00'],['b','08:10:00']]),trip('b','B',[['b','08:12:00'],['c','08:20:00']]),trip('c','C',[['a','08:03:00'],['c','08:25:00']]),trip('d','D',[['a','08:01:00'],['c','08:28:00']])],dates:[{date:'20261224',serviceId:'weekday',type:2}],calendar:[{service_id:'weekday',start_date:'20260101',end_date:'20261231',monday:'1',tuesday:'1',wednesday:'1',thursday:'1',friday:'1',saturday:'0',sunday:'0'}]};
const router=createRouter(feed);
const query={from:'a',to:'c',date:'2026-12-23',time:'08:00',constraints:{maxWalk:0,maxTransfers:2,extraMinutes:10}};
test('returns distinct feasible options with correct durations and transfers',()=>{
 const {options}=router.plan(query);assert.equal(options.length,3);assert.equal(options[0].arrival,seconds('08:20:00'));assert.equal(options[0].transfers,1);assert.equal(options[0].rideSeconds,18*60);assert.equal(options[0].waitSeconds,2*60);
 for(const a of options){assert.equal(a.totalSeconds,a.walkSeconds+a.waitSeconds+a.rideSeconds);let last=seconds('08:00:00');for(const l of a.legs){assert.ok(l.departure>=last);assert.ok(l.arrival>=l.departure);last=l.arrival;}}
});
test('hard line requirement and direct-only constraint are respected',()=>{
 const a=router.plan({...query,constraints:{...query.constraints,requiredLine:'C',maxTransfers:0}}).options;assert.equal(a.length,1);assert.equal(a[0].legs[0].route.name,'C');
});
test('via requires an actual transfer, not riding through the stop',()=>{
 const a=router.plan({...query,constraints:{...query.constraints,via:'b'}}).options;assert.equal(a.length,1);assert.equal(a[0].transfers,1);assert.equal(a[0].legs[0].to.id,'b');
 assert.equal(router.plan({...query,constraints:{...query.constraints,via:'b',maxTransfers:0}}).options.length,0);
});
test('extra-time allowance is compared to the relaxed fastest baseline',()=>{
 assert.equal(router.plan({...query,constraints:{...query.constraints,requiredLine:'D',extraMinutes:5}}).options.length,0);
 assert.equal(router.plan({...query,constraints:{...query.constraints,requiredLine:'D',extraMinutes:10}}).options.length,1);
});
test('no route and removed service date are clear no-results',()=>{
 assert.equal(router.plan({...query,to:'d'}).options.length,0);assert.equal(router.plan({...query,date:'2026-12-24'}).options.length,0);assert.equal(router.plan({...query,date:'2027-01-03'}).options.length,0);
});
test('rejects invalid endpoints, dates and constraints',()=>{
 for(const q of [{...query,from:'invented'},{...query,date:'2026-02-31'},{...query,time:'27:00'},{...query,constraints:{maxTransfers:9}},{...query,constraints:{requiredLine:'fake'}},{...query,constraints:{maxWalk:-1}},{...query,constraints:{extraMinutes:11}},{...query,constraints:{preferLessWalking:'true'}}])assert.throws(()=>router.plan(q));
});
test('pin walking links are approximate and obey total walking limit',()=>{
 const from={lat:47.5005,lon:21.60,name:'Pin'};const a=router.plan({...query,from,time:'07:55',constraints:{...query.constraints,maxWalk:200}}).options;assert.ok(a.length);assert.equal(a[0].legs[0].type,'walk');assert.equal(a[0].legs[0].approximate,true);assert.ok(a[0].walk<=200);
 assert.equal(router.plan({...query,from,time:'07:55',constraints:{...query.constraints,maxWalk:0}}).options.length,0);
});
test('previous-day 24+ hour trips remain usable after midnight',()=>{
 const f={...feed,trips:[trip('night','C',[['a','24:05:00'],['c','24:25:00']])]};const r=createRouter(f);const a=r.plan({...query,date:'2026-12-24',time:'00:00'}).options;assert.equal(a.length,1);assert.equal(a[0].arrival,25*60);
});
test('calendar exceptions override weekly service',()=>{assert.equal(activeServices(feed,'2026-12-24').size,0);assert.ok(activeServices(feed,'2026-12-23').has('weekday'));});
test('pickup and dropoff restrictions prevent invalid journeys',()=>{
 const f=structuredClone(feed);f.trips.forEach(t=>t.stops[0].pickup=false);assert.equal(createRouter(f).plan(query).options.length,0);
});
test('live timestamps distinguish fresh, old, absent, future and unmatched positions',()=>{
 const FM=bindings.transit_realtime.FeedMessage;const now=1800000000;const msg={header:{gtfsRealtimeVersion:'2.0',timestamp:now},entity:[0,1,2,3].map(i=>({id:String(i),vehicle:{trip:{tripId:i===3?'missing':'c'},position:{latitude:47.53,longitude:21.62},...(i===2?{}:{timestamp:i===0?now-25:i===1?now-180:now+60})}}))};
 const a=decodeVehicles(FM.encode(FM.create(msg)).finish(),feed,now);assert.equal(a.vehicles.length,4);assert.equal(a.matched,3);assert.equal(a.vehicles[0].stale,false);assert.equal(a.vehicles[1].stale,true);assert.equal(a.vehicles[2].stale,true);assert.equal(a.vehicles[3].stale,true);
});
test('GTFS parser includes extended local bus type 704 and excludes rail',()=>{
 const files={'agency.txt':'agency_id,agency_name\ndkv,DKV\n','routes.txt':'route_id,agency_id,route_type,route_short_name\nb,dkv,704,10\nr,dkv,2,Rail\n','stops.txt':'stop_id,stop_name,stop_lat,stop_lon\na,Start,47.5,21.6\nc,End,47.54,21.64\n','trips.txt':'route_id,service_id,trip_id\nb,s,t\n','stop_times.txt':'trip_id,stop_id,arrival_time,departure_time,stop_sequence\nt,c,08:20:00,08:20:00,2\nt,a,08:00:00,08:00:00,1\n','calendar_dates.txt':'service_id,date,exception_type\ns,20261223,1\n'};
 const f=parseGtfs(zipSync(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,strToU8(v)]))));assert.equal(f.routes.length,1);assert.equal(f.routes[0].mode,'bus');assert.equal(f.trips[0].stops[0].stopId,'a');
});
test('synthetic fixture is explicitly marked and routes without credentials',()=>{const f=demoFeed();assert.equal(f.meta.demo,true);assert.ok(createRouter(f).plan({from:'station',to:'university',date:'2026-12-23',time:'12:00'}).options.length);});
test('vehicle details include route names and destination, preserving north and missing headings',()=>{
 const FM=bindings.transit_realtime.FeedMessage;
 const f={...feed,routes:feed.routes.map(r=>({...r,longName:'Origin – Destination'})),trips:feed.trips.map(t=>({...t,headsign:'Destination'}))};
 const msg={header:{gtfsRealtimeVersion:'2.0',timestamp:1800000000},entity:[0,1,2].map(i=>({id:String(i),vehicle:{trip:{tripId:'c'},vehicle:{label:'501'},position:{latitude:47.53,longitude:21.62,...(i===0?{bearing:0}:i===1?{bearing:125}:{})},timestamp:1800000000}}))};
 const {vehicles}=decodeVehicles(FM.encode(FM.create(msg)).finish(),f,1800000000);
 assert.equal(vehicles[0].headsign,'Destination');assert.equal(vehicles[0].routeName,'Origin – Destination');assert.equal(vehicles[0].route.name,'C');assert.equal(vehicles[0].label,'501');assert.equal(vehicles[0].reportedBearing,0);assert.equal(vehicles[0].bearingSource,'route');assert.equal(vehicles[1].bearing,125);assert.equal(vehicles[2].reportedBearing,null);assert.ok(Number.isFinite(vehicles[2].bearing));
});
test('unmatched trips infer a destination only from an unambiguous active direction',()=>{
 const FM=bindings.transit_realtime.FeedMessage;
 const base={...feed,trips:[{...feed.trips[0],routeId:'C',directionId:0,headsign:'Destination'},{...feed.trips[1],routeId:'C',directionId:1,headsign:'Origin'}]};
 const msg={header:{gtfsRealtimeVersion:'2.0'},entity:[{id:'unknown',vehicle:{trip:{tripId:'missing',routeId:'C',directionId:0,startDate:'20261223'},position:{latitude:47.53,longitude:21.62},timestamp:1800000000}}]};
 const bytes=FM.encode(FM.create(msg)).finish();const a=decodeVehicles(bytes,base,1800000000).vehicles[0];assert.equal(a.headsign,'Destination');assert.equal(a.destinationSource,'route-direction');assert.equal(a.matched,false);
 const ambiguous={...base,trips:[...base.trips,{...base.trips[0],id:'other',headsign:'Other terminus'}]};assert.equal(decodeVehicles(bytes,ambiguous,1800000000).vehicles[0].headsign,null);
});
test('trip detail calls retain intermediate stop names and scheduled times',()=>{
 const f={...feed,trips:[trip('through','C',[['a','08:00:00'],['b','08:10:00'],['c','08:20:00']])]};const option=createRouter(f).plan(query).options[0];assert.equal(option.legs[0].calls[1].name,'Interchange');assert.equal(option.legs[0].calls[1].arrival,seconds('08:10:00'));
});
