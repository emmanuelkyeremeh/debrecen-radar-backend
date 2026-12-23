import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLiveCache} from '../server/live.js';
import {startVehiclePolling} from '../../frontend/src/vehicle-polling.js';
const snapshot=(timestamp=1000,vehicles=[{id:'one',timestamp,lat:47.53,lon:21.62,tripId:'t'}])=>({vehicles,headerTimestamp:timestamp});
const response=()=>({ok:true,arrayBuffer:async()=>new Uint8Array([1]).buffer});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('all simultaneous cold-start requests wait for the same first feed instead of receiving an empty cache',async()=>{
 let calls=0;const pending=deferred(),cache=createLiveCache({}, {now:()=>1e6,fetcher:()=>{calls++;return pending.promise;},decode:()=>snapshot()});
 let completed=0;const first=cache().then(v=>{completed++;return v;}),second=cache().then(v=>{completed++;return v;});await tick();assert.equal(calls,1);assert.equal(completed,0);pending.resolve(response());const both=await Promise.all([first,second]);assert.ok(both.every(s=>s.vehicles.length===1));
});
test('a cold-start failure retries after two seconds, including synchronous fetch errors',async()=>{
 let time=1e6,calls=0;const cache=createLiveCache({}, {now:()=>time,fetcher:()=>{calls++;if(calls===1)throw new Error('Temporary failure');return response();},decode:()=>snapshot()});
 assert.equal((await cache()).vehicles.length,0);time+=2000;assert.equal((await cache()).vehicles.length,1);assert.equal(calls,2);
});
test('warm snapshots serve immediately while an upstream refresh is slow, then recover automatically',async()=>{
 let time=1e6,calls=0;const pending=deferred(),cache=createLiveCache({}, {now:()=>time,fetcher:()=>++calls===1?response():pending.promise,decode:()=>snapshot(time/1000)});
 await cache();time+=20000;const cached=await cache();assert.equal(cached.vehicles.length,1);assert.equal(cached.vehicles[0].timestamp,1000);pending.resolve(response());await tick();assert.equal((await cache()).vehicles[0].timestamp,1020);
});
test('transient empty snapshots retain a recent fleet and never reset its position timestamps',async()=>{
 let time=1e6,calls=0;const cache=createLiveCache({}, {now:()=>time,fetcher:response,decode:()=>++calls===1?snapshot():snapshot(time/1000,[])});await cache();time+=20000;await cache();await tick();let value=await cache();assert.equal(value.vehicles[0].timestamp,1000);time+=310000;await cache();await tick();assert.equal((await cache()).vehicles.length,0);
});
test('a recent saved protobuf restores vehicles before the network response; old saved feeds are discarded',async()=>{
 const pending=deferred();const cache=createLiveCache({}, {now:()=>1e6,loadSnapshot:async()=>new Uint8Array([1]),fetcher:()=>pending.promise,decode:()=>snapshot(950)});assert.equal((await cache()).vehicles[0].ageSeconds,50);pending.resolve(response());await tick();
 const network=deferred();let finished=false;const old=createLiveCache({}, {now:()=>2e6,loadSnapshot:async()=>new Uint8Array([1]),fetcher:()=>network.promise,decode:bytes=>snapshot(bytes[0]===1?100:2000)});const result=old().then(v=>{finished=true;return v;});await tick();assert.equal(finished,false);network.resolve({ok:true,arrayBuffer:async()=>new Uint8Array([2]).buffer});assert.equal((await result).headerTimestamp,2000);
});
test('a disabled feed does not read or request live data',async()=>{
 const cache=createLiveCache({}, {enabled:false,fetcher:()=>{throw new Error('must not fetch');},loadSnapshot:()=>{throw new Error('must not load');}});assert.equal((await cache()).enabled,false);
});
function pollingHarness(request){let next=0;const timers=new Map(),values=[];const stop=startVehiclePolling({request,onSnapshot:v=>values.push(v),setTimer:(fn,delay)=>{timers.set(++next,{fn,delay});return next;},clearTimer:id=>timers.delete(id),events:null,visibility:null,timeoutMs:0,now:()=>1e6});return {values,timers,stop,run:()=>{const [id,t]=timers.entries().next().value;timers.delete(id);t.fn();}};}
test('the frontend retries a startup error quickly and displays the successful response without reload',async()=>{
 let calls=0;const h=pollingHarness(async()=>{if(++calls===1)throw new Error('API starting');return {...snapshot(),enabled:true};});await tick();assert.equal([...h.timers.values()][0].delay,2000);h.run();await tick();assert.equal(h.values.at(-1).vehicles.length,1);assert.equal([...h.timers.values()][0].delay,20000);h.stop();assert.equal(h.timers.size,0);
});
test('empty startup snapshots are retried and an unmounted poller never updates the UI',async()=>{
 const pending=deferred(),h=pollingHarness(()=>pending.promise);h.stop();pending.resolve({...snapshot(),enabled:true});await tick();assert.equal(h.values.length,0);assert.equal(h.timers.size,0);
 const empty=pollingHarness(async()=>({...snapshot(1000,[]),enabled:true}));await tick();assert.equal([...empty.timers.values()][0].delay,2000);empty.stop();
});
test('a stale-while-refreshing response is checked again promptly instead of waiting another full poll interval',async()=>{
 const h=pollingHarness(async()=>({...snapshot(),enabled:true,refreshing:true}));await tick();assert.equal(h.values[0].vehicles.length,1);assert.equal([...h.timers.values()][0].delay,2000);h.stop();
});
