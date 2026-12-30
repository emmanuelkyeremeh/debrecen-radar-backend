import test from 'node:test';
import assert from 'node:assert/strict';
import {checkTransport,transportSchema} from '../server/transport-check.js';
import {mergeIntent} from '../server/conversation-state.js';
test('transport verification can withdraw an exclusive mode without losing a requested ride',async()=>{
 assert.ok(transportSchema().required.includes('clear'));
 const patch=await checkTransport('Forget trams only. Buses and trams are both okay',async()=>({result:{response:{rides:[],modes:[],clear:['allowedModes']}}}));
 const next=mergeIntent({allowedModes:['tram'],requiredModes:['bus'],minBusRides:1},patch);
 assert.equal(next.allowedModes,undefined);assert.deepEqual(next.requiredModes,['bus']);assert.equal(next.minBusRides,1);
});
