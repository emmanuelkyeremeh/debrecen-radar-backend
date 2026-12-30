import test from 'node:test';import assert from 'node:assert/strict';
import {readChecklist} from '../server/trip-checklist.js';import {readIntent} from '../server/ai.js';import {mergeIntent} from '../server/conversation-state.js';
const envelope=response=>({result:{response}}),feed={stops:[],routes:[{name:'1',mode:'tram'},{name:'2',mode:'tram'},{name:'3',mode:'bus'}]};
const blank=rules=>({places:[],rides:[],modes:[],rules,clear:[],reset:false});
const parse=(rules,text,previous)=>readIntent(envelope(readChecklist(envelope(blank(rules)),text,{previous})),feed);
for(const arriveBy of [true,false])for(const field of ['time','arrivalDeadline','departureTime'])test(`clock-only correction inherits relation ${arriveBy}, generated ${field}`,()=>{
 const previous={toQuery:'Forum',time:'16:30',arriveBy,maxWalk:600};const text='Campus Hotel, but make that 17:00';
 const rules=[{field,value:'17:00',quote:'make that 17:00',operation:'set'},{field:'arriveBy',value:!arriveBy,quote:'make that 17:00',operation:'set'}];const next=mergeIntent(previous,parse(rules,text,previous));assert.equal(next.time,'17:00');assert.equal(next.arriveBy,arriveBy);assert.equal(next.maxWalk,600);assert.equal(next.toQuery,'Forum');
});
for(const [text,field,expected]of [['Actually leave at 17:00 instead','departureTime',false],['Arrive by 17:00 instead','arrivalDeadline',true],['Departure at 5pm please','departureTime',false]])test('explicit clock-purpose switch remains supported: '+text,()=>{
 const previous={time:'16:30',arriveBy:!expected},rules=[{field,value:'17:00',quote:text,operation:'set'}];const next=mergeIntent(previous,parse(rules,text,previous));assert.equal(next.time,'17:00');assert.equal(next.arriveBy,expected);
});
test('new trip clock does not inherit the old deadline',()=>{
 const previous={time:'16:30',arriveBy:true},c=blank([{field:'departureTime',value:'17:00',quote:'at 17:00',operation:'set'}]);c.reset=true;
 const next=mergeIntent(previous,readIntent(envelope(readChecklist(envelope(c),'Start a new trip at 17:00',{previous})),feed));assert.equal(next.arriveBy,false);
});
for(const quote of ["I don't need line 1 anymore",'Line 1 is not required','Line 1 is optional now'])test('withdrawal misclassified as exclusion is corrected: '+quote,()=>{
 const previous={requiredLines:['1','2']},rules=[{field:'excludedLines',value:['1'],quote,operation:'set'}];const next=mergeIntent(previous,parse(rules,quote,previous));assert.deepEqual(next.requiredLines,['2']);assert.ok(!next.excludedLines?.includes('1'));
});
test('observed mixed withdrawal, keep and permission response cannot ban or prefer the optional line',()=>{
 const previous={requiredLines:['1','2']},text="I don't need line 1 anymore. Keep line 2 required, but line 1 is fine if useful";
 const rules=[{field:'requiredLines',value:['2'],quote:'Keep line 2 required',operation:'set'},{field:'excludedLines',value:['1'],quote:"I don't need line 1 anymore",operation:'set'},{field:'preferredLines',value:['1'],quote:'line 1 is fine if useful',operation:'set'}];
 const next=mergeIntent(previous,parse(rules,text,previous));assert.deepEqual(next.requiredLines,['2']);assert.ok(!next.excludedLines?.includes('1'));assert.ok(!next.preferredLines?.includes('1'));
});
test('actual exclusion remains excluded while withdrawing the old requirement',()=>{
 const previous={requiredLines:['1','2']},text="I don't need line 1 anymore, and do not use line 1. Keep line 2 required";
 const rules=[{field:'excludedLines',value:['1'],quote:text,operation:'set'},{field:'requiredLines',value:['2'],quote:'Keep line 2 required',operation:'set'}];
 const next=mergeIntent(previous,parse(rules,text,previous));assert.deepEqual(next.requiredLines,['2']);assert.deepEqual(next.excludedLines,['1']);
});
test('permission can remove a previous ban without creating a preference',()=>{
 const previous={requiredLines:['2'],excludedLines:['1']},text='Line 1 is fine if useful; line 2 is still required';
 const rules=[{field:'preferredLines',value:['1'],quote:'Line 1 is fine if useful',operation:'set'},{field:'requiredLines',value:['2'],quote:'line 2 is still required',operation:'set'}];const next=mergeIntent(previous,parse(rules,text,previous));assert.deepEqual(next.requiredLines,['2']);assert.ok(!next.excludedLines?.includes('1'));assert.equal(next.preferredLines,undefined);
});
test('multiple withdrawn line claims compose and never restore one another',()=>{
 const previous={requiredLine:'1',requiredLines:['1','2','3']},text="I don't need line 1. Line 2 is not required";
 const rules=[{field:'requiredLine',value:'1',quote:"I don't need line 1",operation:'remove'},{field:'excludedLines',value:['2'],quote:'Line 2 is not required',operation:'set'}];const next=mergeIntent(previous,parse(rules,text,previous));assert.deepEqual(next.requiredLines,['3']);assert.equal(next.requiredLine,undefined);assert.equal(next.excludedLines,undefined);
});

test('travel mode wording cannot turn a bare clock correction into a purpose switch',()=>{
 const previous={time:'16:30',arriveBy:true},text='Campus Hotel, by tram if possible, but make that 17:00';const rules=[{field:'departureTime',value:'17:00',quote:text,operation:'set'}];const next=mergeIntent(previous,parse(rules,text,previous));assert.equal(next.arriveBy,true);assert.equal(next.time,'17:00');
});

for(const [text,expected]of [['Actually leave at 17:00 instead',false],['Arrive by 17:00 instead',true]])for(const field of ['time','arrivalDeadline','departureTime'])test(`explicit clock role corrects a wrongly typed field: ${text} / ${field}`,()=>{
 const previous={time:'16:30',arriveBy:!expected},rules=[{field,value:'17:00',quote:text,operation:'set'}];const next=mergeIntent(previous,parse(rules,text,previous));assert.equal(next.arriveBy,expected);assert.equal(next.time,'17:00');
});
test('leave everything unchanged is not a departure request',()=>{
 const previous={time:'16:30',arriveBy:true},text='Make that 17:00, leave everything else unchanged';const next=mergeIntent(previous,parse([{field:'departureTime',value:'17:00',quote:text,operation:'set'}],text,previous));assert.equal(next.arriveBy,true);
});

test('withdrawal also corrects the wrong collection when the model emits remove-exclusion',()=>{
 const previous={requiredLines:['1','2']},text="I don't need line 1 anymore";const next=mergeIntent(previous,parse([{field:'excludedLines',value:['1'],quote:text,operation:'remove'}],text,previous));assert.deepEqual(next.requiredLines,['2']);assert.equal(next.excludedLines,undefined);
});
test('explicit removal of an existing ban remains supported',()=>{
 const previous={requiredLines:['2'],excludedLines:['1']},text='Remove the ban on line 1';const next=mergeIntent(previous,parse([{field:'excludedLines',value:['1'],quote:text,operation:'remove'}],text,previous));assert.deepEqual(next.requiredLines,['2']);assert.deepEqual(next.excludedLines,[]);
});

test('clock normalization cannot hide conflicting generated values',()=>{
 const previous={time:'16:30',arriveBy:true},text='Make that 17:00',rules=[{field:'time',value:'16:00',quote:text,operation:'set'},{field:'departureTime',value:'17:00',quote:text,operation:'set'}];assert.throws(()=>parse(rules,text,previous),/Conflicting clock/);
});

test('new explicit line bans supersede older requirements across singular/plural aliases',()=>{
 const previous={requiredLines:['1','2']},patch={requiredLine:'2',excludedLines:['1']};const next=mergeIntent(previous,patch);assert.deepEqual(next.requiredLines,['2']);assert.equal(next.requiredLine,'2');assert.deepEqual(next.excludedLines,['1']);
});
test('simultaneously required and excluded lines remain an explicit conflict',async()=>{
 const {clarification}=await import('../server/conversation-state.js');const intent=mergeIntent({requiredLines:['2']},{requiredLines:['1'],excludedLines:['1']});assert.deepEqual(intent.requiredLines,['1']);assert.equal(clarification({choices:[]},intent,feed.routes).field,'requirements');
});

test('an explicit departure change clears an inherited arrive-by ranking goal',()=>{
 const previous={time:'16:30',arriveBy:true,objective:'latestDeparture',requiredLines:['2']},text='Leave at 17:00 instead';const next=mergeIntent(previous,parse([{field:'departureTime',value:'17:00',quote:text,operation:'set'}],text,previous));assert.equal(next.arriveBy,false);assert.equal(next.objective,undefined);assert.deepEqual(next.requiredLines,['2']);
});
