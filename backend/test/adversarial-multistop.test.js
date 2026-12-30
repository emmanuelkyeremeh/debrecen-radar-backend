import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRouter} from '../server/router.js';
import {failureFact} from '../server/failure-presentation.js';
const stop=(id,i)=>({id,name:id,lat:47.35+i*.035,lon:21.6});
const fixture=(stops,routes,trips)=>({meta:{startDate:'20260101',endDate:'20261231'},stops,routes:routes.map(id=>({id,name:id,mode:'bus'})),trips,dates:[],calendar:[{service_id:'daily',start_date:'20260101',end_date:'20261231',monday:'1',tuesday:'1',wednesday:'1',thursday:'1',friday:'1',saturday:'1',sunday:'1'}]});
const trip=(id,line,from,to,start,end)=>({id,routeId:line,serviceId:'daily',stops:[{stopId:from,arrival:start,departure:start,pickup:true,dropoff:true,sequence:0},{stopId:to,arrival:end,departure:end,pickup:true,dropoff:true,sequence:1}]});
const base={date:'2026-12-30',time:'08:00',constraints:{maxTransfers:2,maxBusRides:6,maxWalk:2000,maxWalkLeg:2000,maxDuration:240,limitExtraTime:false}};
// Independent witness is written in the fixture, not obtained from another router run.
for(const offset of [.0005,.003,.006])for(const stay of [0,5,15])test(`off-stop visit ${offset} degrees / ${stay} min permits a same-line return`,()=>{
 const stops=[stop('home',0),stop('venue-stop',1),stop('end',2)],venue={...stops[1],lat:stops[1].lat+offset,name:'Venue'};
 const f=fixture(stops,['out','finish','missing'],[trip('go','out','home','venue-stop',28800,29400),trip('return','out','venue-stop','home',33000,33600),trip('finish','finish','home','end',33900,34500)]);
 const q={...base,from:'home',to:'end',constraints:{...base.constraints,waypoints:[{point:venue,stayMinutes:stay}]}};
 const result=createRouter(f).plan(q);assert.ok(result.options.length,'known scheduled witness must be found');
 const o=result.options[0];assert.deepEqual(o.legs.filter(l=>l.type==='ride').map(l=>l.tripId),['go','return','finish']);
 const visit=o.legs.find(l=>l.type==='visit');assert.equal(visit.from.name,'Venue');assert.equal(visit.arrival-visit.departure,stay*60);assert.equal(o.arrival,34500);
 assert.ok(o.walk<=2000);assert.ok(o.legs.every((l,i,a)=>!i||l.departure>=a[i-1].arrival));
 assert.equal(createRouter(f).plan({...q,constraints:{...q.constraints,maxWalk:0}}).options.length,0,'explicit walking cap must remain hard');
 assert.equal(createRouter(f).plan({...q,constraints:{...q.constraints,maxTransfers:1}}).options.length,0,'explicit transfer cap must remain hard');
});
test('seven-ride witness is found; six-ride cap still rejects it',()=>{
 const stops=Array.from({length:8},(_,i)=>stop('p'+i,i)),routes=Array.from({length:7},(_,i)=>'r'+i),trips=routes.map((r,i)=>trip('t'+i,r,'p'+i,'p'+(i+1),28800+i*900,29400+i*900));
 const router=createRouter(fixture(stops,routes,trips)),q={...base,from:'p0',to:'p7',constraints:{...base.constraints,maxTransfers:8,maxBusRides:9,maxWalk:0,waypoints:[{stopId:'p2',stayMinutes:0},{stopId:'p5',stayMinutes:0}]}};
 const r=router.plan(q);assert.ok(r.options.length);assert.equal(r.options[0].legs.filter(l=>l.type==='ride').length,7);assert.equal(r.options[0].arrival,34800);
 assert.equal(router.plan({...q,constraints:{...q.constraints,maxTransfers:5}}).options.length,0);
});
test('failure explains whole-trip limits, preserves visits and offers an actionable question',()=>{
 const query={from:{name:'Home'},to:{name:'University'},constraints:{...base.constraints,maxWalk:800,waypoints:[{point:{name:'Airport'},stayMinutes:0},{point:{name:'Factory'},stayMinutes:0}]}};
 const text=failureFact({options:[],diagnostics:{}},query,[{changes:{maxWalk:2000},options:[]}]);
 assert.deepEqual(query.constraints.waypoints.map(w=>w.point.name),['Airport','Factory']);assert.ok(text.length<600);assert.match(text,/keeps all your requested visits/);assert.match(text,/2000 m/);assert.match(text,/different departure time/);assert.match(text,/\?$/);assert.doesNotMatch(text,/not reachable|thorough search|do not isolate/);
});

import {composeOrderedVisits} from '../server/ordered-visits.js';
for(const rule of ['valid','walking','transfers','deadline','excluded','required','wait'])test(`composed itinerary preserves global ${rule} requirements`,()=>{
 const stops=[stop('home',0),stop('venue',1),stop('end',2)],f=fixture(stops,['out','finish','missing'],[trip('go','out','home','venue',28800,29400),trip('return','out','venue','home',33000,33600),trip('finish','finish','home','end',33900,34500)]),router=createRouter(f);
 const constraints={...base.constraints,waypoints:[{point:{...stops[1],lat:stops[1].lat+.003,name:'Actual venue'},stayMinutes:5}]};
 if(rule==='walking')constraints.maxWalk=500;if(rule==='transfers')constraints.maxTransfers=1;if(rule==='deadline')constraints.maxDuration=60;if(rule==='excluded')constraints.excludedLines=['out'];if(rule==='required')constraints.requiredLines=['missing'];if(rule==='wait')constraints.maxWaitMinutes=10;
 const options=composeOrderedVisits({query:{...base,from:'home',to:'end',constraints:router.validate({...base,from:'home',to:'end',constraints}).constraints},router,stops:new Map(stops.map(s=>[s.id,s])),snapshot:null,now:Date.parse('2026-12-30T07:00:00Z')/1000});
 if(rule==='valid'){assert.ok(options.length);assert.equal(options[0].arrival,34500);assert.equal(options[0].visitSeconds,300);}else assert.equal(options.length,0);
});

import {readFileSync} from 'node:fs';
test('frozen real seven-ride airport/BMW witness keeps both actual venue points and global limits',()=>{
 const {feed,points,witness}=JSON.parse(readFileSync(new URL('./fixtures/multistop-witness.json',import.meta.url)));
 assert.equal(witness.flatMap(w=>w.rides).length,7);assert.equal(witness.at(-1).arrival,45542);
 const router=createRouter(feed),q={...base,from:points[0],to:points[3],time:'09:46:12',constraints:{...base.constraints,maxTransfers:8,maxBusRides:9,waypoints:points.slice(1,3).map(point=>({point,stayMinutes:0}))}};
 const result=router.plan(q);assert.ok(result.options.length,'published witness must be found in the frozen subset');
 for(const o of result.options){assert.ok(o.walk<=2000);assert.ok(o.transfers<=8);assert.ok(o.totalSeconds<=14400);assert.deepEqual(o.legs.filter(l=>l.type==='visit').map(l=>l.from.name),['Airport terminal','BMW factory']);}
 assert.equal(router.plan({...q,constraints:{...q.constraints,maxWalk:800}}).options.length,0);
});
test('measured visit walking shortfall offers a higher allowance without applying it',()=>{
 const query={constraints:{maxWalk:800,maxTransfers:8,maxDuration:240,waypoints:[{point:{name:'Airport'}},{point:{name:'Factory'}}]}};
 const result={options:[],diagnostics:{code:'visit_walking_limit',minimumVisitAccessWalk:1500,minimumEndpointWalk:214}};
 const text=failureFact(result,query);assert.match(text,/comfortable with up to 2000 m/);assert.match(text,/keeping every visit/);assert.equal(query.constraints.maxWalk,800);
});
test('passing a zero-stay stop on board never labels the later alighting stop as that visit',()=>{
 const stops=[stop('origin',0),stop('requested-pass-through',1),stop('destination',2)],t=trip('through','one','origin','destination',28800,30000);t.stops.splice(1,0,{stopId:'requested-pass-through',arrival:29400,departure:29400,pickup:true,dropoff:true,sequence:1});
 const router=createRouter(fixture(stops,['one'],[t])),r=router.plan({...base,from:'origin',to:'destination',constraints:{...base.constraints,maxWalk:0,maxTransfers:0,waypoints:[{stopId:'requested-pass-through',stayMinutes:0}]}});
 assert.ok(r.options.length);assert.equal(r.options[0].legs.filter(l=>l.type==='ride').length,1);assert.ok(r.options[0].legs.find(l=>l.type==='ride').calls.some(c=>c.name==='requested-pass-through'));assert.ok(r.options[0].legs.filter(l=>l.type==='visit').every(l=>l.from.name==='requested-pass-through'));
});
