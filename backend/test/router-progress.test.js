import test from 'node:test';import assert from 'node:assert/strict';import {createRouter} from '../server/router.js';
const stops=['A','B','D','X'].map((id,i)=>({id,name:id,lat:47.5+i*.02,lon:21.6}));
const trip=(id,routeId,a,b,departure,arrival)=>({id,routeId,serviceId:'daily',stops:[{stopId:a,arrival:departure,departure,pickup:true,dropoff:true},{stopId:b,arrival,departure:arrival,pickup:true,dropoff:true}]});
function fixture(){return {meta:{startDate:'20261201',endDate:'20261231',demo:true},stops,routes:[{id:'one',name:'1',mode:'tram'},{id:'two',name:'2',mode:'tram'},{id:'bus',name:'99',mode:'bus'}],trips:[trip('first','one','A','B',28800,29400),trip('second','two','B','D',29520,30000),...Array.from({length:200},(_,i)=>trip('unused'+i,'bus','X','D',31200,31800))],dates:[],calendar:[{service_id:'daily',start_date:'20261201',end_date:'20261231',monday:'1',tuesday:'1',wednesday:'1',thursday:'1',friday:'1',saturday:'1',sunday:'1'}]};}
const query={from:'A',to:'D',date:'2026-12-26',time:'08:00',constraints:{requiredLines:['1','2'],minTramRides:2,maxWalk:0,maxTransfers:1}};
test('completed journeys survive a computation cutoff midway through a scan',()=>{
 let reads=0;const router=createRouter(fixture(),{strategy:'scan',clock:()=>++reads>=4?2000:0});const result=router.plan(query);assert.equal(result.searchLimited,true);assert.ok(result.options.length);for(const option of result.options){assert.deepEqual(option.legs.filter(l=>l.type==='ride').map(l=>l.route.name),['1','2']);assert.equal(option.walk,0);assert.equal(option.transfers,1);}
});
test('remaining-boarding pruning cannot satisfy two mandatory lines with one vehicle',()=>{
 const result=createRouter(fixture()).plan({...query,constraints:{...query.constraints,maxTransfers:0}});assert.equal(result.options.length,0);assert.equal(result.searchLimited,false);
});
test('destination walking reservation preserves feasible final walks and rejects overspent budgets',()=>{
 const feed=fixture(),router=createRouter(feed),to={...stops[2],lat:stops[2].lat+.001};
 const constraints={...query.constraints,maxWalk:200};
 const feasible=router.plan({...query,to,constraints});
 assert.ok(feasible.options.length);assert.ok(feasible.options.every(o=>o.walk>100&&o.walk<=200));
 const from={...stops[0],lat:stops[0].lat-.001};
 const blocked=router.plan({...query,from,to,constraints});assert.equal(blocked.options.length,0);assert.equal(blocked.searchLimited,false);
});

test('index skips unreachable trips without losing the two mandatory lines',()=>{
 const scan=createRouter(fixture(),{strategy:'scan',clock:()=>0}).plan(query);
 const indexed=createRouter(fixture(),{clock:()=>0}).plan(query);
 assert.deepEqual(indexed.options,scan.options);
 assert.ok(indexed.searchMetrics.candidateTripScans<scan.searchMetrics.candidateTripScans/10);
 assert.equal(indexed.searchLimited,false);
});
test('flexible departure sampling finds a known later journey and reports coverage honestly',()=>{
 const feed=fixture();feed.trips=feed.trips.map(t=>({...t,stops:t.stops.map(s=>({...s,arrival:s.arrival+18000,departure:s.departure+18000}))}));
 const router=createRouter(feed,{clock:()=>0});assert.equal(router.plan(query).options.length,0);
 const result=router.planRange(query,{stepMinutes:120,maxAttempts:8});
 assert.ok(result.options.length);assert.equal(result.departureRange.exhaustive,false);assert.equal(result.searchLimited,true);
 assert.deepEqual(result.options[0].legs.filter(l=>l.type==='ride').map(l=>l.route.name),['1','2']);
 assert.throws(()=>router.planRange(query,{endTime:'07:00'}),/before/);
});
