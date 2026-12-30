import {test} from 'node:test';import assert from 'node:assert/strict';
import {failureFact,groundedFailureReply,failureReferences} from '../server/failure-presentation.js';
const query={from:{name:'Julia telep'},to:{name:'University'},constraints:{maxWalk:800,maxTransfers:8,maxDuration:240,waypoints:[{point:{name:'Airport'}},{point:{name:'BMW'}}]}};
const result={options:[],diagnostics:{code:'visit_walking_limit',minimumVisitAccessWalk:1522,minimumEndpointWalk:214}};
const failed={changes:{maxWalk:2000},options:[],searchLimited:true};
test('already checked walking preview is not offered again, including an incomplete preview',()=>{
 const text=failureFact(result,query,[failed]);assert.match(text,/also tried allowing up to 2000 m/);assert.match(text,/incomplete/);assert.doesNotMatch(text,/comfortable|I can check that|checked limits|Preview with|800 m|240 minutes/);assert.match(text,/different departure time/);assert.ok(text.length<550);
});
test('checked references preserve natural qualitative prose while filtering unsupported route numbers and causes',()=>{
 const raw='Let’s keep both visits in the plan.\n\n[[failure:summary]]\n\n[[failure:preview-1]]\n\nAirport buses are unreachable because line 99 is cancelled.\n\n[[failure:next]]';
 const text=groundedFailureReply(raw,result,query,[failed]).text;assert.match(text,/Let’s keep both visits/);assert.match(text,/2000 m/);assert.doesNotMatch(text,/99|cancelled|unreachable|\[\[/);assert.ok(text.length<650);
});
test('accepting a higher allowance does not reset or re-offer it when the search still finds no full route',()=>{
 const accepted={...query,constraints:{...query.constraints,maxWalk:2000}},text=failureFact({...result,searchLimited:true,diagnostics:{code:'requirements_or_connections'}},accepted);
 assert.match(text,/every possible connection/);assert.doesNotMatch(text,/comfortable|2000 m|800 m|240 minutes|I checked the full trip/);assert.match(text,/keeping all your visits/);
});
test('a successful preview asks permission and does not change the stored constraint',()=>{
 const previews=[{...failed,options:[{}]}],text=failureFact(result,query,previews);assert.match(text,/found 1 possible/);assert.match(text,/only apply/);assert.match(text,/changed allowance/);assert.equal(query.constraints.maxWalk,800);
});
test('Hungarian replies and explicit arrival deadlines remain grounded',()=>{
 const r={...result,arrivalDeadline:{date:'2026-12-30',time:'19:00'}},refs=failureReferences(r,query,[],'hu');assert.match(refs.summary,/Még nem találtam/);assert.match(refs.deadline,/19:00/);assert.match(failureFact(r,query,[],'hu'),/19:00/);
});
