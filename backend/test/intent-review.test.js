import test from 'node:test';import assert from 'node:assert/strict';
import {needsIntentReview,reviewIntent} from '../server/intent-review.js';
import {readResolution} from '../server/place-resolution.js';
import {inferPlace} from '../server/place-inference.js';
import {searchLandmarks} from '../server/landmarks.js';
const provider=review=>async()=>({result:{response:review}});
test('risk-based review does not double every ordinary request',()=>{
 assert.equal(needsIntentReview({maxWalk:500,requiredModes:['tram']}),false);
 for(const c of [{unsupported:'other'},{arriveBy:true},{minTramRides:1,minBusRides:1}])assert.equal(needsIntentReview(c),true);
});
test('unsupported intent is checked semantically without losing supported trip settings',async()=>{
 const intent={fromQuery:'Nagyállomás',toQuery:'Lidl Faraktár utca',maxWalk:500,unsupported:'other'};
 const r=await reviewIntent(intent,'I have shopping bags. Walk at most 500 metres.',provider({unsupported:null,arriveBy:null,onlyModes:null,evidence:null}));
 assert.equal(r.unsupported,undefined);assert.equal(r.maxWalk,500);assert.equal(r.toQuery,intent.toQuery);
});
test('exclusive modes preserve a simultaneous conflict rather than silently dropping a required bus',async()=>{
 const r=await reviewIntent({minBusRides:1},'Trams only, but I also insist on a bus',provider({unsupported:null,arriveBy:null,onlyModes:['tram'],evidence:'Trams only'}));
 assert.deepEqual(r.allowedModes,['tram']);assert.equal(r.minBusRides,1);
});
test('invented review evidence or invalid values cannot override the validated intent',async()=>{
 await assert.rejects(reviewIntent({},'I want a tram',provider({unsupported:null,arriveBy:null,onlyModes:['tram'],evidence:'trams only'})));
 await assert.rejects(reviewIntent({},'trip',provider({unsupported:'invented',arriveBy:null,onlyModes:null,evidence:'trip'})));
});
test('an early-arrival preference can be corrected without creating a deadline question',async()=>{
 const r=await reviewIntent({arriveBy:true},'Just choose an early arrival',provider({unsupported:null,arriveBy:false,onlyModes:null,evidence:null}));assert.equal(r.arriveBy,false);
});
test('an extra decision for an already resolved field cannot discard a valid requested decision',()=>{
 const candidate={id:'osm:stadium',label:'Nagyerdei Stadion',kind:'stadium'};
 const r=readResolution({result:{response:{decisions:[{field:'from',status:'missing',candidateId:null,searchQuery:'Segner tér'},{field:'to',status:'selected',candidateId:candidate.id,searchQuery:null}]}}},[{field:'to',query:'Nagyerdei sports venue',candidates:[candidate]}]);
 assert.equal(r.length,1);assert.equal(r[0].candidate,candidate);
});
test('possessive and reordered supported landmark names share an identity without discarding campus qualifiers',()=>{
 for(const q of ["university's main campus",'main university campus','main building university'])assert.ok(searchLandmarks(q).some(p=>p.exactAlias),q);
 assert.equal(searchLandmarks('Kassai main university campus').some(p=>p.exactAlias),false);
});
test('incidental first-person pronouns do not become fictitious stop qualifiers',()=>{
 assert.equal(inferPlace('Nagyállomás I',[{id:'a',label:'Debrecen, Nagyállomás',value:'a'}]).value,'a');
});

test('minimum boarding counts include required modes once and detect impossible transfer caps',async()=>{
 const {minimumBoardings}=await import('../server/preferences.js');const {clarification}=await import('../server/conversation-state.js');
 assert.equal(minimumBoardings({minBusRides:3,requiredModes:['tram']}),4);
 assert.equal(minimumBoardings({minTramRides:2,requiredModes:['tram']}),2);
 const q=clarification({from:'a',to:'b',choices:[]},{minBusRides:3,requiredModes:['tram'],maxTransfers:1});
 assert.equal(q.field,'requirements');assert.match(q.en,/more transfers/);
});

test('soft change preferences do not become hard no-transfer constraints',async()=>{
 const r=await reviewIntent({maxTransfers:0,requiredModes:['tram']},'No bus changes if possible, but a tram is a must',provider({unsupported:null,arriveBy:null,onlyModes:null,transferLimit:'clear',preferFewestTransfers:true,visitChecks:[],evidence:'No bus changes if possible'}));
 assert.equal(r.maxTransfers,undefined);assert.equal(r.objective,'fewestTransfers');assert.deepEqual(r.requiredModes,['tram']);
});
test('negated branch mentions are removed from visits without changing the positive destination',async()=>{
 const text="From Campus Hotel to Aldi Vincellér utca. I don't want the one on Kishatár utca.";
 const r=await reviewIntent({toQuery:'Aldi Vincellér utca',visits:[{query:'Kishatár utca',stayMinutes:0}]},text,provider({unsupported:null,arriveBy:null,onlyModes:null,transferLimit:null,preferFewestTransfers:null,visitChecks:[{index:0,requested:false,evidence:"I don't want the one on Kishatár utca"}],evidence:null}));
 assert.deepEqual(r.visits,[]);assert.equal(r.toQuery,'Aldi Vincellér utca');
});

test('a missing per-visit decision cannot approve an unchecked itinerary',async()=>{
 await assert.rejects(reviewIntent({visits:[{query:'Egyetem',stayMinutes:0}]},'Visit Egyetem',provider({unsupported:null,arriveBy:null,onlyModes:null,transferLimit:null,preferFewestTransfers:null,visitChecks:[],evidence:null})),/Incomplete visit/);
});
