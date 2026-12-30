import test from 'node:test';
import assert from 'node:assert/strict';
import {createInterpreter,readIntent,resolvePlace,DEFAULT_AI_MODEL} from '../server/ai.js';
const feed={stops:[{id:'a',name:'Debrecen, Nagyállomás'},{id:'a2',name:'Debrecen, Nagyállomás'},{id:'b',name:'Debrecen, Egyetem'},{id:'c',name:'Klinikai Központ Auguszta'}],routes:[{name:'1'},{name:'19'}]};
const env={CLOUDFLARE_ACCOUNT_ID:'account',CLOUDFLARE_WORKERS_AI_TOKEN:'test-token',AI_DAILY_REQUEST_LIMIT:'2'};
const result=intent=>({result:{choices:[{message:{content:JSON.stringify(intent)},finish_reason:'stop'}]}});
const searchPlaces=async()=>({places:[]});
function interpreter(intent,options={}){return createInterpreter({pipeline:'legacy',env,searchPlaces,fetcher:async(url,init)=>{
 const body=JSON.parse(init.body),text=body.messages.at(-1).content;
 const review={unsupported:intent.unsupported||null,arriveBy:null,onlyModes:null,transferLimit:null,preferFewestTransfers:null,visitChecks:(intent.visits||[]).map((_,index)=>({index,requested:true,evidence:text.slice(0,600)})),evidence:intent.unsupported?text.slice(0,600):null};
 return {ok:true,json:async()=>result(body.response_format.json_schema.name==='intent_review'?review:intent)};
 },...options});}
test('Cloudflare request uses server credentials, bounded JSON extraction and economical default',async()=>{let request;const interpret=interpreter({fromQuery:'Nagyállomás',toQuery:'Egyetem',requiredLine:'1',preferLessWalking:true},{fetcher:async(url,init)=>{request={url,init};return {ok:true,json:async()=>result({fromQuery:'Nagyállomás',toQuery:'Egyetem',requiredLine:'1',preferLessWalking:true})};}});const d=await interpret('From Nagyállomás to Egyetem, must take tram 1, less walking',feed);assert.equal(d.from,'a');assert.equal(d.to,'b');assert.deepEqual(d.constraints,{requiredLine:'1',preferLessWalking:true});assert.equal(d.choices.length,0);assert.ok(request.url.endsWith(DEFAULT_AI_MODEL));assert.equal(request.init.headers.Authorization,'Bearer test-token');const body=JSON.parse(request.init.body);assert.equal(body.max_completion_tokens,1200);assert.equal(body.max_tokens,undefined);assert.equal(body.chat_template_kwargs.enable_thinking,false);assert.equal(body.response_format.json_schema.strict,true);assert.ok(body.response_format.json_schema.schema.properties.rideRequirements);assert.ok(body.response_format.json_schema.schema.properties.visits);assert.equal(body.response_format.type,'json_schema');assert.ok(!JSON.stringify(d).includes('test-token'));});
test('Hungarian place names resolve accent-insensitively without invented coordinates',async()=>{const d=await interpreter({fromQuery:'Nagyallomas',toQuery:'Egyetem',maxTransfers:0})('Nagyállomástól az Egyetemig, átszállás nélkül',feed);assert.equal(d.from,'a');assert.equal(d.to,'b');assert.equal(d.constraints.maxTransfers,0);});
test('unknown keys, fabricated lines, wrong types and out-of-range values are rejected',()=>{for(const bad of [{from:{lat:1}},{requiredLine:'999'},{maxWalk:2001},{maxWalk:'500'},{maxTransfers:9},{extraMinutes:11},{preferLessWalking:'yes'},{unsupported:true},{date:'2026-02-31'},{time:'25:00'},{useLocation:'yes'}])assert.throws(()=>readIntent(result(bad),feed));});
test('both REST response shapes work and malformed output fails closed',()=>{assert.deepEqual(readIntent({result:{response:'{"maxWalk":500}'}},feed),{maxWalk:500});assert.throws(()=>readIntent({result:{response:'not json'}},feed));assert.throws(()=>readIntent(result([]),feed));});
test('equally plausible branches ask for a street instead of selecting the first result',async()=>{const searchPlaces=async()=>({places:[{name:'Lidl',address:'Faraktár utca',lat:47.53,lon:21.65},{name:'Lidl',address:'Balmazújvárosi út',lat:47.54,lon:21.6}]});const d=await interpreter({toQuery:'Lidl'},{searchPlaces})('Go to Lidl',feed);assert.equal(d.to,undefined);assert.equal(d.choices.length,1);assert.match(d.clarification.en,/Possible matches/);});
test('unknown place or a geocoder outage requires manual resolution',async()=>{for(const searchPlaces of [async()=>({places:[]}),async()=>{throw new Error('offline');}]){const d=await interpreter({toQuery:'Unknown place'},{searchPlaces})('to an unknown place',feed);assert.equal(d.to,undefined);assert.equal(d.choices[0].candidates.length,0);}});
test('via is an actual feed stop, never an arbitrary geocoded place',async()=>{let calls=0;const d=await interpreter({viaName:'Egyetem'},{searchPlaces:async()=>{calls++;return {places:[]};}})('transfer at Egyetem',feed);assert.equal(d.constraints.via,'b');assert.equal(calls,0);});
test('unsupported data requirements are explicit states without fabricated claims',async()=>{for(const unsupported of ['accessibility','other']){const d=await interpreter({unsupported})('unsupported request',feed);assert.equal(d.unsupported,unsupported);assert.equal(d.from,undefined);assert.equal(d.constraints,undefined);assert.ok(d.message);}});
test('here requests require frontend consent; server never receives browser coordinates',async()=>{const d=await interpreter({useLocation:true,toQuery:'Egyetem'})('From here to Egyetem',feed);assert.equal(d.useLocation,true);assert.equal(d.from,undefined);});
test('validated intent is cached, daily provider calls are capped, and next UTC day resets budget',async()=>{let calls=0,time=Date.parse('2026-12-23T12:00Z');const interpret=interpreter({maxWalk:500},{now:()=>time,fetcher:async()=>{calls++;return {ok:true,json:async()=>result({maxWalk:500})};}});await interpret('one',feed);await interpret('one',feed);assert.equal(calls,1);await interpret('two',feed);await assert.rejects(interpret('three',feed),/limit/);assert.equal(calls,2);time+=86400000;await interpret('three',feed);assert.equal(calls,3);});
test('credentials missing, quota and network failures preserve manual fallback without leaking errors',async()=>{assert.equal((await interpreter({}, {env:{}})('trip',feed)).available,false);for(const fetcher of [async()=>({ok:false,status:429}),async()=>{throw new Error('secret-token upstream');}]){await assert.rejects(interpreter({},{fetcher})('trip',feed),e=>!e.message.includes('secret-token')&&/manually/.test(e.message));}});

test('provider failure envelopes and truncated completions are rejected',()=>{assert.throws(()=>readIntent(null,feed));assert.throws(()=>readIntent({success:false,result:{response:'{}'}},feed));const d=result({maxWalk:500});d.result.choices[0].finish_reason='length';assert.throws(()=>readIntent(d,feed));});

test('advanced conversational extraction preserves bus caps, tram minimum and compares trip lengths when duration is absent',async()=>{const d=await interpreter({fromQuery:'Nagyállomás',toQuery:'Egyetem',objective:'longest',maxBusRides:3,minTramRides:1})('I want a longer city tour and at most three buses with a tram ride',feed);assert.equal(d.constraints.objective,'longest');assert.equal(d.constraints.maxBusRides,3);assert.equal(d.constraints.minTramRides,1);assert.equal(d.constraints.maxTransfers,5);assert.equal(d.needsDuration,false);assert.equal(d.constraints.autoDuration,true);assert.equal(d.constraints.maxDuration,120);});
test('long descriptions are accepted without silently truncating trip requirements',async()=>{let submitted;const text='I am thinking about my day. '.repeat(80)+'From Nagyállomás to Egyetem, must take tram 1';const d=await interpreter({requiredLine:'1'},{fetcher:async(url,init)=>{submitted=JSON.parse(init.body).messages.at(-1).content;return {ok:true,json:async()=>result({requiredLine:'1'})};}})(text,feed);assert.equal(submitted,text);assert.equal(d.constraints.requiredLine,'1');});
test('exact simple follow-ups bypass the provider and still validate their values',async()=>{let calls=0;const interpret=interpreter({}, {fetcher:async()=>{calls++;throw Error('must not call');}});assert.equal((await interpret('No transfers',feed)).constraints.maxTransfers,0);assert.equal((await interpret('max walk 500 m',feed)).constraints.maxWalk,500);assert.deepEqual((await interpret('trams only',feed)).constraints.allowedModes,['tram']);assert.equal(calls,0);});
test('ordered resolved visits retain a stable order alongside ambiguity choices',async()=>{const d=await interpreter({visits:[{query:'Egyetem',stayMinutes:20},{query:'Klinikai',stayMinutes:0}]})('Visit Egyetem for 20 minutes then Klinikai',feed);assert.deepEqual(d.constraints.waypoints.map(w=>w.stopId),['b','c']);assert.equal(d.resolvedVisits.visit0.stayMinutes,20);});
test('simultaneous identical prompts share one provider request',async()=>{let calls=0,release;const blocked=new Promise(r=>release=r);const interpret=interpreter({maxWalk:500},{fetcher:async()=>{calls++;await blocked;return {ok:true,json:async()=>result({maxWalk:500})};}});const first=interpret('one shared trip',feed),second=interpret('one shared trip',feed);release();const values=await Promise.all([first,second]);assert.equal(calls,1);assert.equal(values[0].constraints.maxWalk,500);assert.equal(values[1].constraints.maxWalk,500);});
test('a full new journey is identified so old tour requirements can be cleared',async()=>{const r=await interpreter({fromQuery:'Nagyállomás',toQuery:'Egyetem'})('From Nagyállomás to Egyetem',feed);assert.equal(r.newTrip,true);const follow=await interpreter({maxWalk:500})('less than 500 metres walking',feed);assert.equal(follow.newTrip,false);});
test('a precise natural deadline follow-up avoids the model',async()=>{const r=await interpreter({}, {fetcher:()=>{throw new Error('must not call');}})('Actually get me there by 5pm',feed);assert.equal(r.time,'17:00');assert.equal(r.constraints.arriveBy,true);assert.equal(r.constraints.objective,'latestDeparture');});
test('local street matches are inferred even if the remote geocoder fails',async()=>{const f={...feed,stops:[...feed.stops,{id:'v',name:'Debrecen, Vincellér utca'}]};const d=await interpreter({toQuery:'Vincellér út'},{searchPlaces:async()=>{throw Error('offline');}})('to Vincellér út',f);assert.equal(d.to,'v');assert.equal(d.choices.length,0);});
test('the reported prompt discards a hallucinated origin and preserves exactly two tram rides',async()=>{const d=await interpreter({fromQuery:'Debrecen',toQuery:'Nagyállomás',minTramRides:2,maxTramRides:2})('I want to go to nagyallomas. How can I get there while taking two tram rides?',feed);assert.equal(d.from,undefined);assert.equal(d.to,'a');assert.equal(d.constraints.minTramRides,2);assert.equal(d.constraints.maxTramRides,2);});

test('Gemma nullable fields are omitted without turning missing values into constraints',()=>{assert.deepEqual(readIntent(result({fromQuery:null,toQuery:'Egyetem',maxWalk:null,maxBusRides:null,visits:null,objective:null,useLocation:null}),feed),{toQuery:'Egyetem'});assert.throws(()=>readIntent(result({inventedField:null}),feed));});
test('full schema preserves mode exclusions even without keyword-gated fields',async()=>{let body;const d=await interpreter({}, {fetcher:async(url,init)=>{body=JSON.parse(init.body);return {ok:true,json:async()=>result({fromQuery:'Nagyállomás',toQuery:'Egyetem',allowedModes:['bus','trolleybus'],minTrolleybusRides:1,maxBusRides:2})};}})('From Nagyállomás to Egyetem, skip the streetcars, include a troli and at most a couple of bus rides',feed);assert.deepEqual(d.constraints.allowedModes,['bus','trolleybus']);assert.equal(d.constraints.minTrolleybusRides,1);assert.equal(d.constraints.maxBusRides,2);assert.ok(body.response_format.json_schema.schema.properties.excludedModes);assert.ok(body.response_format.json_schema.schema.properties.onlyModes);});

test('a stated hotel origin and English main-campus destination produce a complete tram-constrained draft',async()=>{
 const text='I want to go to the university of debrecen main campus. my starting point is campus hotel. I want to take at least one tram on my way there';
 const {createPlaceSearch}=await import('../server/places.js');
 const d=await interpreter({fromQuery:'Campus Hotel',fromEvidence:'my starting point is campus hotel',toQuery:'Debreceni Egyetem',requiredModes:['tram']},{searchPlaces:createPlaceSearch({fetcher:()=>{throw Error('offline');}})})(text,feed);
 assert.equal(d.newTrip,true);assert.equal(d.from.name,'Campus Hotel');assert.equal(d.to.name,'University of Debrecen · Main building');assert.ok(d.constraints.minTramRides===1||d.constraints.requiredModes.includes('tram'));assert.equal(d.choices.length,0);
});

test('typed exact counts compile to both bounds; minimums and maximums remain distinct',()=>{
 const exact=readIntent(result({rideRequirements:[{mode:'bus',comparison:'exactly',count:2}]}),feed);assert.equal(exact.minBusRides,2);assert.equal(exact.maxBusRides,2);
 const bounds=readIntent(result({rideRequirements:[{mode:'tram',comparison:'atLeast',count:1},{mode:'trolleybus',comparison:'atMost',count:3}]}),feed);assert.equal(bounds.minTramRides,1);assert.equal(bounds.maxTramRides,undefined);assert.equal(bounds.maxTrolleybusRides,3);assert.equal(bounds.minTrolleybusRides,undefined);
 for(const bad of [{mode:'bus',comparison:'about',count:2},{mode:'train',comparison:'exactly',count:1},{mode:'bus',comparison:'exactly',count:7}])assert.throws(()=>readIntent(result({rideRequirements:[bad]}),feed));
});

test('atomic arrival and departure clocks compile without losing their purpose',()=>{
 const deadline=readIntent(result({arrivalDeadline:'16:30'}),feed);assert.equal(deadline.time,'16:30');assert.equal(deadline.arriveBy,true);
 const departure=readIntent(result({departureTime:'07:15'}),feed);assert.equal(departure.time,'07:15');assert.equal(departure.arriveBy,false);
 assert.throws(()=>readIntent(result({arrivalDeadline:'25:00'}),feed));
});
test('Hungarian articles and case suffixes resolve only to a known matching hotel and station',async()=>{
 const {createPlaceSearch}=await import('../server/places.js');
 const d=await interpreter({fromQuery:'A Campus Hoteltől',fromEvidence:'A Campus Hoteltől indulnék',toQuery:'a Nagyállomásra',maxWalk:500},{searchPlaces:createPlaceSearch({fetcher:()=>{throw Error('offline');}})})('A Campus Hoteltől indulnék a Nagyállomásra, legfeljebb 500 méter gyaloglással.',feed);
 assert.equal(d.from.name,'Campus Hotel');assert.equal(d.to,'a');assert.equal(d.ready,true);
});

test('atomic mode bans compile without silently keeping the prohibited transport',()=>{
 assert.deepEqual(readIntent(result({excludedModes:['tram']}),feed).allowedModes,['bus','trolleybus']);
 assert.deepEqual(readIntent(result({onlyModes:['bus']}),feed).allowedModes,['bus']);
 assert.throws(()=>readIntent(result({excludedModes:['train']}),feed));
});

test('stop descriptions match named feed stops without requiring the words bus stop in the name',async()=>{
 const f={...feed,stops:[...feed.stops,{id:'l',name:'Debrecen, Laktanya utca'}]};
 for(const query of ['laktanya utca bus stop','the Laktanya utca tram stop','Laktanya utca megálló']){
  const candidates=await resolvePlace(query,f,()=>{throw Error('must resolve from feed');});assert.equal(candidates[0].value,'l');
 }
});

test('canonical place search preserves ordinary unmodified queries',async()=>{
 const {canonicalPlaceQuery}=await import('../server/place-aliases.js');
 for(const query of ['lidl','aldi vinceller utca','Vincellér utca'])assert.equal(canonicalPlaceQuery(query),query);
});
