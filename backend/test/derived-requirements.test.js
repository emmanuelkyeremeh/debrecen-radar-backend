import test from 'node:test';import assert from 'node:assert/strict';import {minimumBoardings} from '../server/preferences.js';import {readChecklist} from '../server/trip-checklist.js';import {mergeIntent} from '../server/conversation-state.js';
test('removing a required line also reduces its derived boarding bound without creating a ban',()=>{
 const previous={requiredLines:['1','2']},c={places:[],rides:[],modes:[],rules:[{field:'requiredLine',value:'1',quote:'I do not need line 1 anymore',operation:'remove'}],clear:[],reset:false};const patch=readChecklist({result:{response:c}},'I do not need line 1 anymore',{previous});const next=mergeIntent(previous,patch);assert.deepEqual(next.requiredLines,['2']);assert.equal(minimumBoardings(previous),2);assert.equal(minimumBoardings(next),1);assert.equal(next.excludedLines,undefined);
});
test('line-derived lower bounds combine with explicit counts without overwriting them',()=>{
 const routes=[{name:'1',mode:'tram'},{name:'2',mode:'tram'}];assert.equal(minimumBoardings({requiredLines:['1','2'],minBusRides:2},routes),4);assert.equal(minimumBoardings({requiredLines:['2'],minTramRides:3},routes),3);
});
test('both lines is not a numeric ride claim, while an explicit ride count is retained',()=>{
 const c={places:[],rides:[{mode:'tram',comparison:'exactly',count:2,quote:'both trams'}],modes:[],rules:[],clear:[],reset:false};assert.equal(readChecklist({result:{response:c}},'Ride both trams').rideRequirements,undefined);
 c.rides=[{mode:'tram',comparison:'exactly',count:3,quote:'exactly three tram rides including both trams'}];assert.equal(readChecklist({result:{response:c}},'exactly three tram rides including both trams').rideRequirements[0].count,3);
});

test('numbered-line mentions do not create stale standalone ride or mode requirements',()=>{
 const c={places:[],rides:[{mode:'tram',comparison:'atLeast',count:1,quote:'using tram 2'}],modes:[{relation:'require',values:['tram'],quote:'using tram 2'}],rules:[{field:'requiredLine',value:'2',quote:'using tram 2',operation:'set'}],clear:[],reset:false};const patch=readChecklist({result:{response:c}},'using tram 2');assert.equal(patch.requiredLine,'2');assert.equal(patch.rideRequirements,undefined);assert.equal(patch.requiredModes,undefined);
 c.rides=[{mode:'tram',comparison:'exactly',count:3,quote:'three tram rides using tram 2'}];c.modes=[];assert.equal(readChecklist({result:{response:c}},'three tram rides using tram 2').rideRequirements[0].count,3);
});

for(const reverse of [false,true])test(`one turn can remove and replace a required-line collection, reverse=${reverse}`,()=>{
 const previous={requiredLines:['1','2']};const text="I don't need line 1 anymore. Keep line 2 required";
 const rules=[{field:'requiredLine',value:'1',quote:"I don't need line 1 anymore",operation:'remove'},{field:'requiredLines',value:['2'],quote:'Keep line 2 required',operation:'set'}];
 const c={places:[],rides:[],modes:[],rules:reverse?rules.reverse():rules,clear:[],reset:false};
 const next=mergeIntent(previous,readChecklist({result:{response:c}},text,{previous}));
 assert.deepEqual(next.requiredLines,['2']);assert.equal(next.excludedLines,undefined);
});

test('mode category errors in line fields do not block independently checked transport requirements',()=>{
 const c={places:[],rides:[],modes:[{relation:'only',values:['tram'],quote:'Trams only'}],rules:[{field:'requiredLine',value:'tram',quote:'Trams only',operation:'set'},{field:'requiredLine',value:'bus',quote:'take a bus',operation:'set'}],clear:[],reset:false};
 const patch=readChecklist({result:{response:c}},'Trams only, but take a bus');assert.deepEqual(patch.allowedModes,['tram']);assert.equal(patch.requiredLine,undefined);
});
