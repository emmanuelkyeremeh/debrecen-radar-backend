import test from 'node:test';
import assert from 'node:assert/strict';
import {createInterpreter} from '../server/ai.js';
import {createPlaceSearch} from '../server/places.js';
import {mergeIntent} from '../server/conversation-state.js';
import {journeyMeetsRequirements} from '../server/journey-verification.js';
import {advancedDefaults} from '../server/preferences.js';
const feed={stops:[{id:'a',name:'Debrecen, Nagyállomás'},{id:'b',name:'Debrecen, Egyetem'},{id:'c',name:'Debrecen, Segner tér'}],routes:[{name:'1'}]};
const env={CLOUDFLARE_ACCOUNT_ID:'account',CLOUDFLARE_WORKERS_AI_TOKEN:'test-token'};
function fixture(replies){let calls=0,last;const interpret=createInterpreter({pipeline:'legacy',env,searchPlaces:createPlaceSearch({fetcher:()=>{throw Error('offline');}}),fetcher:async(url,init)=>{
 const body=JSON.parse(init.body),text=body.messages.at(-1).content;
 if(body.response_format.json_schema.name==='intent_review')return {ok:true,json:async()=>({result:{response:{unsupported:last?.unsupported||null,arriveBy:null,onlyModes:null,transferLimit:null,preferFewestTransfers:null,visitChecks:(last?.visits||[]).map((_,index)=>({index,requested:true,evidence:text.slice(0,600)})),evidence:last?.unsupported?text.slice(0,600):null}}})};
 last=replies[calls++];return {ok:true,json:async()=>({result:{response:last}})};
 }});return {interpret,count:()=>calls};}
test('missing origin asks one question and a bare place answer retains transport requirements without another AI call',async()=>{
 const f=fixture([{toQuery:'Egyetem',requiredModes:['tram']}]);
 const first=await f.interpret('Please get me to Egyetem with at least one tram',feed);
 assert.equal(first.clarification.field,'from');assert.equal(first.from,undefined);
 const second=await f.interpret('Campus Hotel',feed,first.conversation);
 assert.equal(second.from.name,'Campus Hotel');assert.equal(second.to,'b');assert.deepEqual(second.constraints.requiredModes,['tram']);assert.equal(second.ready,true);assert.equal(f.count(),1);
});
test('missing destination can be completed while retaining the known origin and walking cap',async()=>{
 const f=fixture([{fromQuery:'Campus Hotel',fromEvidence:'I am at Campus Hotel',maxWalk:500}]);
 const first=await f.interpret('I am at Campus Hotel. Keep walking below 500 metres.',feed);
 assert.equal(first.clarification.field,'to');
 const second=await f.interpret('the railway station',feed,first.conversation);
 assert.equal(second.to,'a');assert.equal(second.from.name,'Campus Hotel');assert.equal(second.constraints.maxWalk,500);assert.equal(second.ready,true);assert.equal(f.count(),1);
});
test('an unresolved destination is repairable without losing an earlier mode requirement',async()=>{
 const f=fixture([{fromQuery:'Campus Hotel',fromEvidence:'I am at Campus Hotel',toQuery:'Nowhere Place',minTramRides:1}]);
 const first=await f.interpret('I am at Campus Hotel and want Nowhere Place with a tram',feed);
 assert.equal(first.clarification.field,'to');
 const second=await f.interpret('Egyetem',feed,first.conversation);
 assert.equal(second.to,'b');assert.equal(second.constraints.minTramRides,1);assert.equal(second.choices.length,0);
});
test('semantic edits preserve untouched requirements and explicit cancellations remove old requirements',()=>{
 const previous={fromQuery:'Campus Hotel',toQuery:'Egyetem',requiredModes:['tram'],minTramRides:1,maxWalk:500};
 const changed=mergeIntent(previous,{toQuery:'Nagyállomás'});assert.equal(changed.maxWalk,500);assert.equal(changed.minTramRides,1);
 const canceled=mergeIntent(previous,{allowedModes:['bus','trolleybus']});assert.deepEqual(canceled.requiredModes,[]);assert.equal(canceled.minTramRides,undefined);assert.equal(canceled.maxWalk,500);
 assert.deepEqual(mergeIntent(previous,{resetTrip:true,fromQuery:'Egyetem',toQuery:'Segner tér'}),{fromQuery:'Egyetem',toQuery:'Segner tér'});
 assert.equal(mergeIntent(previous,{clearFields:['maxWalk']}).maxWalk,undefined);
});
test('contradictory explicit requirements ask for repair rather than starting an impossible search',async()=>{
 const f=fixture([{allowedModes:['bus'],requiredModes:['tram']}]);const r=await f.interpret('Only buses but I must take a tram',feed);
 assert.equal(r.ready,false);assert.equal(r.clarification.field,'requirements');
});
test('conversational prose cannot trigger the old tour keyword override',async()=>{
 const f=fixture([{objective:'fastest'},{objective:'fastest'}]);
 for(const text of ['A detour is okay but find the quickest trip','No sightseeing stops needed'])assert.equal((await f.interpret(text,feed)).constraints.objective,'fastest');
});
test('context-sensitive identical replies do not share an inappropriate cache entry',async()=>{
 const f=fixture([{maxWalk:500},{maxWalk:500}]);
 for(const toQuery of ['Egyetem','Nagyállomás'])await f.interpret('Please walk less than before',feed,{intent:{toQuery}});
 assert.equal(f.count(),2);
});
test('all intermediate stops remain a single ordered list in the interpreted trip',async()=>{
 const f=fixture([{fromQuery:'Nagyállomás',toQuery:'Campus Hotel',visits:[{query:'Egyetem',stayMinutes:15},{query:'Segner tér',stayMinutes:0}]}]);
 const r=await f.interpret('From Nagyállomás to Campus Hotel, visit Egyetem for 15 minutes then Segner tér',feed);
 assert.deepEqual(r.constraints.waypoints,[{stopId:'b',stayMinutes:15},{stopId:'c',stayMinutes:0}]);assert.equal(r.ready,true);
});
test('postconditions reject a missing or misordered pass-through even if a search label claimed success',()=>{
 const stops=new Map(feed.stops.map(s=>[s.id,s])),route={name:'1',mode:'tram'};
 const ride=(a,b,t)=>({type:'ride',route,from:stops.get(a),to:stops.get(b),departure:t,arrival:t+60,calls:[{name:stops.get(a).name,arrival:t},{name:stops.get(b).name,arrival:t+60}]});
 const c={...advancedDefaults,maxTransfers:2,maxWalk:800,waypoints:[{stopId:'b',stayMinutes:0},{stopId:'c',stayMinutes:0}]};
 assert.equal(journeyMeetsRequirements({legs:[ride('a','c',0),ride('c','b',120)],walk:0,startTime:0,arrival:180},c,stops),false);
 assert.equal(journeyMeetsRequirements({legs:[ride('a','b',0),ride('b','c',120)],walk:0,startTime:0,arrival:180},c,stops),true);
});
