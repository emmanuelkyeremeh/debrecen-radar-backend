import test from 'node:test';import assert from 'node:assert/strict';
import {diagnoseNoTrip} from '../server/no-trip-diagnostics.js';
import {createRouter,distance} from '../server/router.js';
import {journeyMeetsRequirements} from '../server/journey-verification.js';
import {advancedDefaults} from '../server/preferences.js';
const stops=[{id:'a',name:'Start stop',lat:47.5,lon:21.6},{id:'b',name:'End stop',lat:47.55,lon:21.65}];
const q={from:{lat:47.503,lon:21.6},to:{lat:47.553,lon:21.65},time:36000};
test('failure evidence distinguishes total walking from absent origin departures',()=>{
 let c={...advancedDefaults,maxWalk:800};let d=diagnoseNoTrip({q,c,stops,trips:[],routes:new Map(),distance});assert.equal(d.code,'walking_limit');assert.ok(d.minimumEndpointWalk>800);
 c={...c,maxWalk:2000};d=diagnoseNoTrip({q,c,stops,trips:[],routes:new Map(),distance});assert.equal(d.code,'no_origin_departure');assert.equal(d.nextDeparture,null);
});
test('both required tram lines cannot be satisfied by two rides on the same line',()=>{
 const c={...advancedDefaults,requiredLines:['1','2'],maxTransfers:5,maxWalk:800};const leg=name=>({type:'ride',route:{mode:'tram',name},departure:0,arrival:60});const journey={legs:[leg('1'),leg('1')],walk:0,arrival:120,startTime:0};assert.equal(journeyMeetsRequirements(journey,c,new Map()),false);journey.legs=[leg('1'),leg('2')];assert.equal(journeyMeetsRequirements(journey,c,new Map()),true);
});
import {createInterpreter} from '../server/ai.js';
test('both trams means distinct timetable lines, not two rides or an invented tour',async()=>{
 const feed={routes:[{id:'one',name:'1',mode:'tram'},{id:'two',name:'2',mode:'tram'}],stops:[{id:'a',name:'Alpha'},{id:'b',name:'Beta'}]};
 const text="I want to ride both trams before getting to Beta. I'm currently at Alpha";
 const interpret=createInterpreter({env:{CLOUDFLARE_ACCOUNT_ID:'test',CLOUDFLARE_WORKERS_AI_TOKEN:'test'},searchPlaces:async()=>({places:[]}),fetcher:async(url,init)=>{
 const name=JSON.parse(init.body).response_format.json_schema.name;
 const rides=[{mode:'tram',comparison:'exactly',count:2,quote:'both trams'}];
 const response=name==='transport_check'?{rides,modes:[]}:{places:[{role:'from',query:'Alpha',quote:'currently at Alpha',stayMinutes:0},{role:'to',query:'Beta',quote:'getting to Beta',stayMinutes:0}],rides,modes:[],rules:[{field:'objective',value:'longest',quote:'ride both trams'}],clear:[],reset:false};return {ok:true,json:async()=>({result:{response}})};
 }});const r=await interpret(text,feed);assert.deepEqual(r.constraints.requiredLines,['1','2']);assert.equal(r.constraints.objective,undefined);assert.equal(r.constraints.maxTramRides,undefined);assert.equal(r.constraints.minTramRides,undefined);assert.equal(r.conversation.intent.maxTransfers,undefined);assert.equal(r.ready,true);
});
