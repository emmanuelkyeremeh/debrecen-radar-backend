import test from 'node:test';
import assert from 'node:assert/strict';
import {conversationCases,placeIds} from '../scripts/eval/conversation-cases.js';
import {validateCases,assessTurn,snapshot,summarize} from '../scripts/eval/conversation-oracle.js';
const route={available:true,ready:true,from:placeIds.hotel,to:{id:placeIds.forum},constraints:{},conversation:{intent:{}}};
test('catalogue has broad coverage, actual expected outcomes and family-separated holdout cases',()=>{
 const coverage=validateCases(conversationCases);assert.ok(coverage.conversations>=65);assert.ok(coverage.turns>=100);assert.ok(coverage.categories.length>=20);
 for(const category of ['geography','invented-places','ambiguity','missing-information','multiple-trips','manual-origin','contradiction','counts-and-lines','time','exploration'])assert.ok(coverage.categories.includes(category));
 const families=new Map();for(const c of conversationCases){if(families.has(c.family))assert.equal(families.get(c.family),c.split);families.set(c.family,c.split);}assert.ok(conversationCases.some(c=>c.split==='holdout'));assert.ok(conversationCases.some(c=>c.type==='INV'));assert.ok(conversationCases.some(c=>c.type==='DIR'));
});
test('oracle rejects unsupported expectation keys rather than silently ignoring them',()=>{assert.throws(()=>validateCases([{id:'x',category:'x',type:'MFT',family:'x',split:'development',turns:[{text:'hi',expect:{reday:true}}]}]),/Unknown expectation/);});
test('verification failure is never a successful clarification',()=>{
 const failures=assessTurn({ready:false,clarification:{field:'requirements',en:'I couldn’t finish verifying the requirements.'},message:'I couldn’t finish verifying the transport or visit requirements.'},{pending:'requirements',conflict:true});assert.ok(failures.some(f=>f.kind==='pipeline'));assert.ok(failures.some(f=>f.code==='not-a-conflict-question'));
});
test('known endpoints plus unnecessary clarification is a task failure',()=>{assert.ok(assessTurn({...route,ready:false,clarification:{field:'to',en:'Where do you want to go?'}},{ready:true}).some(f=>f.code==='unexpected-clarification'));});
test('known good result passes identity and exact required-line checks without depending on response wording',()=>{
 assert.deepEqual(assessTurn({...route,message:'Here are your trip settings.',constraints:{requiredLine:'2'}},{ready:true,fromId:placeIds.hotel,toId:placeIds.forum,requiredLines:['2']}),[]);
 assert.ok(assessTurn({...route,constraints:{requiredLines:['1','2']}},{requiredLines:['2']}).some(f=>f.code==='wrong-required-lines'));
});
test('missing physical position cannot be classified as outside or replaced with a landmark',()=>{
 assert.ok(assessTurn({...route,choices:[{field:'from',status:'outside_area'}]},{pending:'from',noFrom:true,noOutside:true}).some(f=>f.code==='unknown-location-called-outside'));
});
test('permission is distinct from a required ride and cancelled modes must be usable',()=>{
 assert.ok(assessTurn({...route,constraints:{allowedModes:['tram']}},{allowedModesInclude:['bus','tram']}).some(f=>f.code==='cancelled-mode-ban-retained'));
 assert.deepEqual(assessTurn(route,{allowedModesInclude:['bus','tram']}),[]);
});
test('turn ordering, constraints and independent-trip leakage are checked',()=>{
 const r={...route,conversation:{intent:{visits:[{query:'Nagytemplom'},{query:'Forum'}],maxWalk:600}}};const errors=assessTurn(r,{visits:['Forum','Nagytemplom'],absent:['intent.maxWalk'],time:'17:00'});assert.equal(errors.length,3);
});
test('invented identity suggestions and lookup outages are different failure classes',()=>{
 const r={ready:false,choices:[{field:'to',status:'missing',candidates:[{label:'Unrelated plaza'}]}]};assert.ok(assessTurn(r,{unknown:'to'}).some(f=>f.kind==='task'));
 assert.ok(assessTurn({ready:false,choices:[{field:'to',unavailable:true}]},{pending:'to'}).some(f=>f.kind==='infrastructure'));
});
test('follow-up contracts reject GPS suggestions and a barrage of questions',()=>{
 const errors=assessTurn({ready:false,clarification:{field:'from',en:'Enable browser location? Which city? Which street? Which stop?'}},{pending:'from'});assert.ok(errors.some(f=>f.kind==='flow'));assert.ok(errors.some(f=>f.code==='suggested-removed-geolocation'));
});
test('summary never counts unexecuted turns or partially passed conversations as passes',()=>{
 const cases=[{id:'a',category:'missing',turns:[{},{}]},{id:'b',category:'geo',turns:[{}]}];const rows=[{caseId:'a',failures:[]}];const summary=summarize({rows},cases);assert.equal(summary.passedTurns,1);assert.equal(summary.passedConversations,0);assert.equal(summary.notRun,2);
});
test('snapshot normalizes line representations while preserving absence of user constraints',()=>{const s=snapshot({...route,constraints:{requiredLine:'2',requiredLines:['2']}});assert.deepEqual(s.requiredLines,['2']);assert.equal(s.intent.maxWalk,undefined);});
