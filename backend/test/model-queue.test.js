import test from 'node:test';import assert from 'node:assert/strict';import {createModelQueue} from '../server/model-queue.js';
test('short bursts queue instead of rejecting a third user while provider concurrency remains bounded',async()=>{
 let active=0,peak=0;const releases=[];
 const run=createModelQueue(async n=>{active++;peak=Math.max(peak,active);await new Promise(r=>releases.push(r));active--;return n;});
 const work=[1,2,3,4].map(run);await new Promise(r=>setImmediate(r));assert.equal(active,2);
 releases.shift()();releases.shift()();await new Promise(r=>setImmediate(r));assert.equal(active,2);
 releases.shift()();releases.shift()();assert.deepEqual(await Promise.all(work),[1,2,3,4]);assert.equal(peak,2);
});
test('a rejected provider call releases its slot for the next request',async()=>{
 let calls=0;const run=createModelQueue(async()=>{if(++calls===1)throw Error('offline');return 'ok';},{concurrency:1});
 const a=run(),b=run();await assert.rejects(a,/offline/);assert.equal(await b,'ok');
});
test('queue overflow is bounded and does not start another provider call',async()=>{
 let release;const run=createModelQueue(async()=>new Promise(r=>release=r),{concurrency:1,maxWaiting:0});const first=run();await new Promise(r=>setImmediate(r));await assert.rejects(run(),/busy/);release('done');assert.equal(await first,'done');
});
