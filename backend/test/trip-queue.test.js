import test from 'node:test';import assert from 'node:assert/strict';
import {readTripQueue,tripQueueResponse,selectQueuedTrip} from '../server/trip-queue.js';
import {readChecklist} from '../server/trip-checklist.js';
import {createInterpreter} from '../server/ai.js';import {createPlaceSearch} from '../server/places.js';
const envelope=response=>({result:{response}}),blank=()=>({journeyRequests:[],places:[],rides:[],modes:[],rules:[],clear:[],reset:false});
const requests=['Campus Hotel to Forum tomorrow at 8am','Debrecen airport to Nagyallomas tomorrow at 6pm'];
test('separate journeys preserve their quoted requests without merging endpoints or times',()=>{
 const c={...blank(),journeyRequests:requests},text='Plan two trips: '+requests.join(', and ');
 assert.deepEqual(readChecklist(envelope(c),text),{journeyRequests:requests});
 assert.throws(()=>readChecklist(envelope({...c,journeyRequests:[...requests.slice(0,1),'Vienna to Paris']}),text),/source-backed/);
 const r=tripQueueResponse({requests,active:null,baseDate:'2026-12-26'});assert.equal(r.clarification.field,'journeys');assert.equal(r.ready,false);assert.equal(r.from,undefined);assert.equal(r.to,undefined);
});
test('queue state and selection cannot select an invented or out-of-range trip',async()=>{
 const queue={requests,active:null,baseDate:'2026-12-26'};assert.deepEqual(readTripQueue(queue).requests,requests);assert.throws(()=>readTripQueue({...queue,active:5}),/Invalid/);
 await assert.rejects(selectQueuedTrip(queue,'second',{request:async()=>envelope({action:'select',index:9})}),/Choose/);
 assert.deepEqual(await selectQueuedTrip(queue,'second',{request:async()=>envelope({action:'select',index:1,additionalChanges:false})}),{action:'select',index:1,additionalChanges:false});
});
test('choosing the second trip resets the first trip settings and keeps the remaining request available',async()=>{
 const c=blank();c.places=[{role:'from',query:'Debrecen airport',quote:'Debrecen airport',stayMinutes:0},{role:'to',query:'Nagyallomas',quote:'Nagyallomas',stayMinutes:0}];c.rules=[{field:'departureTime',value:'18:00',quote:'6pm',operation:'set'}];
 const interpret=createInterpreter({env:{CLOUDFLARE_ACCOUNT_ID:'test',CLOUDFLARE_WORKERS_AI_TOKEN:'test'},searchPlaces:createPlaceSearch({remoteEnabled:false,semanticSearch:async()=>[]}),fetcher:async(_,init)=>{const name=JSON.parse(init.body).response_format.json_schema.name;return {ok:true,json:async()=>envelope(name==='trip_selection'?{action:'select',index:1}:c)};}});
 const r=await interpret('The second one first',{stops:[{id:'station',name:'Nagyállomás'}],routes:[{name:'2'}]},{intent:{fromQuery:'Campus Hotel',toQuery:'Forum',requiredLines:['2'],maxWalk:500},pending:'journeys',tripQueue:{requests,active:null,baseDate:'2026-12-26'}});
 assert.equal(r.ready,true);assert.equal(r.resetTrip,true);assert.equal(r.to,'station');assert.equal(r.from.id,'osm:way/107430085');assert.equal(r.time,'18:00');assert.equal(r.constraints.requiredLines,undefined);assert.equal(r.constraints.maxWalk,undefined);assert.equal(r.conversation.tripQueue.active,1);assert.deepEqual(r.conversation.tripQueue.requests,requests);
});

test('each queued trip keeps its own edits when the user switches away and back',()=>{
 const states=[{fromQuery:'Campus Hotel',toQuery:'Forum',maxWalk:500},{fromQuery:'Debrecen airport',toQuery:'Nagyallomas',time:'18:00'}];
 const queue=readTripQueue({requests,active:0,baseDate:'2026-12-26',states});assert.equal(queue.states[0].maxWalk,500);assert.equal(queue.states[1].maxWalk,undefined);assert.equal(queue.states[1].time,'18:00');
 assert.throws(()=>readTripQueue({...queue,states:[{}]}),/saved trip state/);
});

test('near a landmark is not its exact origin, and an explicit pickup point clears the uncertainty',async()=>{
 const c=blank();c.places=[{role:'from',query:'Campus Hotel',quote:'near Campus Hotel',stayMinutes:0,precision:'nearby'},{role:'to',query:'Forum',quote:'Forum',stayMinutes:0}];
 const interpret=createInterpreter({env:{CLOUDFLARE_ACCOUNT_ID:'test',CLOUDFLARE_WORKERS_AI_TOKEN:'test'},searchPlaces:createPlaceSearch({remoteEnabled:false,semanticSearch:async()=>[]}),fetcher:async()=>({ok:true,json:async()=>envelope(c)})});const feed={stops:[{id:'forum',name:'Forum'}],routes:[]};
 const first=await interpret('I am near Campus Hotel and need Forum',feed);assert.equal(first.from,undefined);assert.equal(first.clarification.field,'from');assert.equal(first.choices[0].status,'approximate_origin');
 const second=await interpret('Campus Hotel',feed,first.conversation);assert.equal(second.ready,true);assert.equal(second.from.name,'Campus Hotel');assert.equal(second.to,'forum');assert.equal(second.conversation.intent.originApproximate,undefined);
});
test('an NVIDIA rate limit blocks subsequent outbound calls during cooldown',async()=>{
 let calls=0;const interpret=createInterpreter({env:{AI_PROVIDER:'nvidia',NVIDIA_API_KEY:'test'},fetcher:async()=>{calls++;return {ok:false,status:429,headers:{get:()=> '120'}};}});
 for(const text of ['Get me to Forum','Get me to Campus Hotel'])await assert.rejects(interpret(text,{stops:[],routes:[]}),e=>e.status===429);
 assert.equal(calls,1);
});

test('a destination follow-up cannot silently replace a known origin',()=>{
 const c=blank();c.places=[{role:'from',query:'Forum',quote:'Forum instead',stayMinutes:0}];assert.throws(()=>readChecklist(envelope(c),'Forum instead',{previous:{fromQuery:'Campus Hotel',toQuery:'Ballsack Avenue'},pending:'to'}),/DESTINATION/);
});

test('invented names cannot be mapped to an arbitrary real square or avenue by semantic selection',async()=>{
 const {plausibleCandidate}=await import('../server/place-inference.js');
 const square={label:'Kossuth tér',address:'Debrecen',kind:'square',value:{lat:47.53,lon:21.62}};
 const street={label:'Kassai út',address:'Debrecen',kind:'street',value:{lat:47.54,lon:21.64}};
 assert.equal(plausibleCandidate('fart square',square,{semantic:true}),false);assert.equal(plausibleCandidate('ballsack avenue',street,{semantic:true}),false);
 assert.equal(plausibleCandidate('engineering campus',{label:'Ótemető utcai Campus',aliases:['Engineering campus'],address:'Debrecen',value:{lat:47.53,lon:21.64}},{semantic:true}),true);
});

test('resuming a saved trip with no edits does not re-extract its validated intent',async()=>{
 const states=[{fromQuery:'Campus Hotel',toQuery:'Forum',maxWalk:600,time:'08:00'},null],stages=[];
 const interpret=createInterpreter({env:{CLOUDFLARE_ACCOUNT_ID:'test',CLOUDFLARE_WORKERS_AI_TOKEN:'test'},searchPlaces:createPlaceSearch({remoteEnabled:false,semanticSearch:async()=>[]}),fetcher:async(_,init)=>{stages.push(JSON.parse(init.body).response_format.json_schema.name);return {ok:true,json:async()=>envelope({action:'select',index:0,additionalChanges:false})};}});
 const r=await interpret('Back to my first trip',{stops:[],routes:[]},{intent:{},tripQueue:{requests,active:1,baseDate:'2026-12-26',states}});assert.equal(r.ready,true);assert.equal(r.to.id,'osm:way/135802973');assert.equal(r.time,'08:00');assert.equal(r.constraints.maxWalk,600);assert.deepEqual(stages,['trip_selection']);
});
