import test from 'node:test';import assert from 'node:assert/strict';
import {readChecklist} from '../server/trip-checklist.js';
import {readIntent} from '../server/ai.js';
import {mergeIntent,clarification} from '../server/conversation-state.js';
import {windowMinutes,windowConstraints} from '../server/time-window.js';
const env=response=>({result:{response}}),feed={stops:[],routes:[]};
const parse=rules=>readIntent(env(readChecklist(env({places:[],rides:[],modes:[],rules,clear:[],reset:false}),'Explore tomorrow between 10am and 1pm',{previous:{}})),feed);
test('a quoted interval survives checklist and intent validation as one bounded outing',()=>{
 const intent=parse([{field:'timeWindow',value:{start:'10:00',end:'13:00'},quote:'between 10am and 1pm',operation:'set'}]);
 assert.deepEqual(intent.timeWindow,{start:'10:00',end:'13:00'});assert.equal(intent.time,'10:00');assert.equal(intent.arriveBy,false);assert.deepEqual(windowConstraints(intent),{maxDuration:180,arriveBy:false});
});
for(const value of [{start:'25:00',end:'13:00'},{start:'10:00'},['10:00','13:00'],{start:'10:00',end:'13:00',extra:true}])test('malformed interval rejected '+JSON.stringify(value),()=>assert.throws(()=>readIntent(env({timeWindow:value}),feed)));
test('overnight window retains its full two-hour horizon',()=>assert.equal(windowMinutes({start:'23:00',end:'01:00'}),120));
test('explicit shorter trip budget stays within the stated window',()=>assert.equal(windowConstraints({timeWindow:{start:'10:00',end:'13:00'},maxDuration:60}).maxDuration,60));
test('endpoint follow-up retains dates and both bounds without inventing destination',()=>{
 const initial={objective:'longest',date:'2026-12-29',timeWindow:{start:'10:00',end:'13:00'},time:'10:00',arriveBy:false};
 const next=mergeIntent(initial,{fromQuery:'Campus Hotel'});assert.equal(next.toQuery,undefined);assert.equal(next.date,initial.date);assert.deepEqual(next.timeWindow,initial.timeWindow);
 const first=clarification({choices:[]},initial);assert.equal(first.field,'from');assert.match(first.en,/10:00–13:00/);
 const second=clarification({from:{},choices:[]},next);assert.equal(second.field,'to');assert.match(second.en,/return.*starting point/);
});
test('departure correction changes the window start and derives a fresh horizon',()=>{
 const next=mergeIntent({timeWindow:{start:'10:00',end:'13:00'},time:'10:00',arriveBy:false},{time:'11:00',arriveBy:false});assert.equal(windowConstraints(next).maxDuration,120);assert.equal(next.timeWindow.end,'13:00');
});
test('explicit arrival deadline replaces the previous window',()=>{
 const next=mergeIntent({timeWindow:{start:'10:00',end:'13:00'},time:'10:00',arriveBy:false},{time:'12:00',arriveBy:true});assert.equal(next.timeWindow,undefined);assert.equal(next.time,'12:00');assert.equal(next.arriveBy,true);
});
for(const field of ['timeWindow','time','arriveBy'])test('withdrawing '+field+' does not resurrect the window',()=>{
 const next=mergeIntent({timeWindow:{start:'10:00',end:'13:00'},time:'10:00',arriveBy:false},{clearFields:[field]});assert.equal(next.timeWindow,undefined);if(field!=='arriveBy')assert.equal(next.time,undefined);
});
for(const end of ['10:00','10:05','16:00'])test('unsupported horizon asks for a time adjustment, not a verification error: '+end,()=>{
 const intent={timeWindow:{start:'10:00',end},objective:'longest'};assert.equal(clarification({choices:[]},intent).field,'time');assert.deepEqual(windowConstraints(intent),{});
});
test('trip reset discards the old outing window',()=>assert.equal(mergeIntent({timeWindow:{start:'10:00',end:'13:00'}},{resetTrip:true,fromQuery:'Forum'}).timeWindow,undefined));
