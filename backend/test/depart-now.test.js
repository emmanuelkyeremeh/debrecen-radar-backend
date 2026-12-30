import test from 'node:test';import assert from 'node:assert/strict';
import {readChecklist} from '../server/trip-checklist.js';import {readIntent} from '../server/ai.js';import {mergeIntent} from '../server/conversation-state.js';
const previous={fromQuery:'egyetem sugarut',toQuery:'vinceller utca',date:'2026-12-28',time:'19:00',arriveBy:true,objective:'latestDeparture',requiredLines:['2'],maxWalk:600};
const env=response=>({result:{response}}),feed={routes:[{name:'2'}],stops:[]};
test('immediate departure clears old clocks/deadlines/windows and retains places and preferences',()=>{
 const text='what if I want to leave right now?',raw={places:[],rides:[],modes:[],rules:[{field:'departNow',value:true,quote:'leave right now',operation:'set'}],clear:[],reset:false};
 const patch=readIntent(env(readChecklist(env(raw),text,{previous})),feed),next=mergeIntent({...previous,timeWindow:{start:'19:00',end:'21:00'}},patch);
 assert.equal(next.departNow,true);for(const field of ['date','time','timeWindow','arriveBy','objective'])assert.equal(next[field],undefined);assert.equal(next.fromQuery,previous.fromQuery);assert.equal(next.toQuery,previous.toQuery);assert.deepEqual(next.requiredLines,['2']);assert.equal(next.maxWalk,600);
});
test('a later scheduled clock replaces immediate-departure mode',()=>{
 const next=mergeIntent({...previous,departNow:true},{time:'20:00',arriveBy:false});assert.equal(next.departNow,undefined);assert.equal(next.time,'20:00');
});
test('contradictory immediate and scheduled departures cannot reach routing',()=>assert.throws(()=>readIntent(env({departNow:true,time:'19:00'}),feed)));
