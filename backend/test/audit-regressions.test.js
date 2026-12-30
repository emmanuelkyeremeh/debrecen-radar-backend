import test from 'node:test';import assert from 'node:assert/strict';
import {readChecklist} from '../server/trip-checklist.js';import {approximateOrigin} from '../server/origin-precision.js';import {hasVisitRemovalEvidence} from '../server/visit-reference.js';import {searchLandmarks} from '../server/landmarks.js';import {rideCounts,rideSeconds} from '../server/preferences.js';import {assessTurn} from '../scripts/eval/conversation-oracle.js';
const envelope=response=>({result:{response}});
const checklist=(origin=null,visits=[],operation='unchanged')=>({places:{origin,destination:null,visits,visitOperation:operation,transfer:null},rides:[],modes:[],rules:[],clear:[],reset:false});
for(const text of ["I'm at Campus Hotel. Can you plan something?",'Campus Hotel to Forum, less walking if possible','A Campus Hoteltől a Fórumhoz mennék, a 2-es villamossal','Campus Hotelből to Forum, please'])test('approximation cannot be invented for an explicit source: '+text,()=>{
 const c=checklist({query:'Campus Hotel',quote:text.includes('Hotelből')?'Campus Hotelből':'Campus Hotel',precision:'nearby',stayMinutes:0});assert.equal(readChecklist(envelope(c),text).originApproximate,false);
});
for(const text of ["I'm somewhere near Campus Hotel, not actually at it",'From somewhere around Campus Hotel to Forum','I may be at Campus Hotel','Campus Hotel környékén vagyok'])test('a genuinely uncertain physical origin remains uncertain: '+text,()=>{assert.equal(approximateOrigin('Campus Hotel','Campus Hotel',text),true);});
test('proximity in a destination qualifier cannot make an explicit origin uncertain',()=>{assert.equal(approximateOrigin('Campus Hotel','Campus Hotel','From Campus Hotel to Tesco near Segner ter'),false);assert.equal(approximateOrigin('Tesco near Segner ter','Tesco near Segner ter','From Tesco near Segner ter to Forum'),false);});
for(const [ordinal,index]of [['first',0],['second',1],['last',2]])test('source-verified ordinal edit handles stop/visit wording: '+ordinal,()=>{
 const previous={toQuery:'airport',visits:['Forum','Nagytemplom','Egyetem'].map(query=>({query,stayMinutes:5}))};
 const c=checklist(null,[{query:previous.visits[index].query,quote:`the ${ordinal} stop`,stayMinutes:0}],'remove');
 const patch=readChecklist(envelope(c),`Skip the ${ordinal} visit, leave the rest`,{previous});assert.deepEqual(patch.visits,previous.visits.filter((_,i)=>i!==index));
});
test('ordinal proof cannot remove another slot, invent names, or bypass a negation',()=>{
 const visits=[{query:'Forum'},{query:'Nagytemplom'}];assert.equal(hasVisitRemovalEvidence('Nagytemplom','skip the first visit',visits),false);assert.equal(hasVisitRemovalEvidence('Forum',"Don't skip the first visit",visits),false);assert.equal(hasVisitRemovalEvidence('Forum','skip the first visit, actually keep it',visits),false);
 assert.throws(()=>readChecklist(envelope(checklist(null,[{query:'Imaginary Square',quote:'the first stop',stayMinutes:0}],'remove')),'Skip the first visit',{previous:{visits}}),/ordinal|evidence/);
});
test('factual landmark typos use the published arrival point, not a random same-site building center',()=>{const exact=searchLandmarks('Campus Hotel')[0],fuzzy=searchLandmarks('campuss hotell')[0];assert.equal(fuzzy.name,exact.name);assert.equal(fuzzy.lat,exact.lat);assert.equal(fuzzy.lon,exact.lon);assert.equal(fuzzy.exactAlias,false);assert.equal(searchLandmarks('Moonlight Unicorn Hotel').length,0);});
test('ride counts and durations preserve existing routing semantics',()=>{
 const legs=[{type:'walk',departure:0,arrival:30},{type:'ride',route:{name:'1',mode:'tram'},departure:30,arrival:90},{type:'ride',route:{name:'1',mode:'tram'},departure:100,arrival:160}];assert.deepEqual(rideCounts(legs),{bus:0,tram:2,trolleybus:0});assert.equal(rideSeconds(legs),120);
});
test('a transfer-limit explanation is recognized as a conflict, not a verification error',()=>{assert.deepEqual(assessTurn({ready:false,clarification:{field:'requirements',en:'The required rides need more transfers than your limit. Which requirement should I change?'}},{pending:'requirements',conflict:true}),[]);});

test('negated proximity does not turn an explicit origin into an approximate one',()=>{assert.equal(approximateOrigin('Campus Hotel','Campus Hotel',"I'm not near Campus Hotel; I'm at Campus Hotel"),false);});


test('validated intent arrays do not alias browser context or a cached extraction',async()=>{
 const {readIntent}=await import('../server/ai.js');const source={fromQuery:'Campus Hotel',requiredLines:['1'],visits:[{query:'Forum',stayMinutes:5}]};const feed={stops:[],routes:[{name:'1',mode:'tram'}]};const first=readIntent(envelope(source),feed),second=readIntent(envelope(source),feed);first.requiredLines.push('2');first.visits[0].query='mutated';assert.deepEqual(source.requiredLines,['1']);assert.equal(source.visits[0].query,'Forum');assert.equal(second.visits[0].query,'Forum');
});

for(const text of ["I'm next to Campus Hotel","I'm by Campus Hotel","I'm 200 metres from Campus Hotel","I'm two blocks away from Campus Hotel","A Campus Hotelhez közel vagyok","Közel a Campus Hotelhez vagyok"])test('relative location wording stays approximate: '+text,()=>{assert.equal(approximateOrigin('Campus Hotel','Campus Hotel',text),true);});

test('literal quotation alone cannot authorize removing the wrong ordinal slot',()=>{
 const previous={visits:[{query:'Forum',stayMinutes:0},{query:'Nagytemplom',stayMinutes:0}]};
 const c=checklist(null,[{query:'Nagytemplom',quote:'Skip the first visit',stayMinutes:0}],'remove');assert.throws(()=>readChecklist(envelope(c),'Skip the first visit, leave the rest',{previous}),/ordinal/);
});

for(const quote of ['a 2-es villamossal','tram line 2','2 számú villamos'])test('numbered-line evidence is not a standalone ride count or mode: '+quote,()=>{
 const c=checklist();c.rides=[{mode:'tram',comparison:'atLeast',count:2,quote}];c.modes=[{relation:'require',values:['tram'],quote}];c.rules=[{field:'requiredLines',value:['2'],quote,operation:'set'}];const patch=readChecklist(envelope(c),quote);assert.deepEqual(patch.requiredLines,['2']);assert.equal(patch.rideRequirements,undefined);assert.equal(patch.requiredModes,undefined);
});
test('genuine Hungarian ride counts survive a numbered-line reference',()=>{
 const quote='harom villamosut a 2-es villamossal',c=checklist();c.rides=[{mode:'tram',comparison:'exactly',count:3,quote}];const patch=readChecklist(envelope(c),quote);assert.equal(patch.rideRequirements[0].count,3);
});
