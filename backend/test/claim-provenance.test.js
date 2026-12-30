import test from 'node:test';import assert from 'node:assert/strict';
import {readChecklist} from '../server/trip-checklist.js';
import {readIntent} from '../server/ai.js';
import {mergeIntent} from '../server/conversation-state.js';
const env=response=>({result:{response}}),feed={stops:[],routes:[]};
const history=[{role:'user',text:'Explore tomorrow between 10am and 1pm. Which buses do you recommend?'},{role:'user',text:'Campus Hotel. Buses only, please.'}];
const previous={fromQuery:'Campus Hotel',objective:'longest',allowedModes:['bus'],timeWindow:{start:'10:00',end:'13:00'},time:'10:00',arriveBy:false};
const current='Bring me back to Campus Hotel at the end.';
const base=()=>({places:[{role:'to',query:'Campus Hotel',quote:'Campus Hotel',stayMinutes:0}],rides:[],modes:[],rules:[],clear:[],reset:false});
const parse=(c,text=current,options={})=>readIntent(env(readChecklist(env(c),text,{previous,history,...options})),feed);
test('a stale unsupported claim cannot reject a valid current destination',()=>{
 const c=base();c.rules=[{field:'unsupported',value:'non_dkv_transport',quote:'Buses only, please.',operation:'set'}];
 const patch=parse(c),next=mergeIntent(previous,patch);assert.equal(patch.unsupported,undefined);assert.equal(next.toQuery,'Campus Hotel');assert.deepEqual(next.allowedModes,['bus']);assert.deepEqual(next.timeWindow,previous.timeWindow);
});
test('stale rule claims cannot silently overwrite a different saved value',()=>{
 const c=base();c.rules=[{field:'maxWalk',value:0,quote:'Buses only, please.',operation:'set'}];
 const next=mergeIntent({...previous,maxWalk:600},parse(c));assert.equal(next.maxWalk,600);
});
test('stale ride and mode claims cannot create new restrictions',()=>{
 const c=base();c.rides=[{mode:'bus',count:2,comparison:'exactly',quote:'Buses only, please.'}];c.modes=[{relation:'only',values:['tram'],quote:'Which buses do you recommend?'}];
 const next=mergeIntent(previous,parse(c));assert.equal(next.minBusRides,undefined);assert.equal(next.maxBusRides,undefined);assert.deepEqual(next.allowedModes,['bus']);
});
test('explicitly repeated current wording remains an active edit',()=>{
 const c=base();c.rules=[{field:'maxWalk',value:400,quote:'no more than 400 metres walking',operation:'set'}];
 const patch=parse(c,current+' And no more than 400 metres walking.',{history:[...history,{role:'user',text:'no more than 400 metres walking'}]});assert.equal(patch.maxWalk,400);
});
test('a fabricated quotation still fails rather than silently publishing an unverified rule',()=>{
 const c=base();c.rules=[{field:'maxWalk',value:0,quote:'made up source clause',operation:'set'}];assert.throws(()=>parse(c),/evidence missing/);
});
test('assistant history is not proof of an earlier user requirement',()=>{
 const c=base();c.rules=[{field:'maxWalk',value:0,quote:'zero walking',operation:'set'}];assert.throws(()=>parse(c,current,{history:[{role:'assistant',text:'zero walking'}]}),/evidence missing/);
});
