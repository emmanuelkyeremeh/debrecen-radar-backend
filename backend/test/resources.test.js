import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createResourceMonitor} from '../server/resources.js';

test('provider timing records network and HTTP failures without attributing concurrent CPU',async()=>{
 const monitor=createResourceMonitor({logMs:0});
 try{await monitor.measureAsync('ai_provider',async()=>({ok:false}));await assert.rejects(monitor.measureAsync('ai_provider',async()=>{throw Error('network');}));
 const data=monitor.snapshot();assert.equal(data.operations.ai_provider.count,2);assert.equal(data.operations.ai_provider.errors,2);assert.equal(data.operations.ai_provider.cpuMs,0);
 }finally{monitor.close();}
});

test('admin metrics are disabled without a strong token and protected with bearer auth',()=>{
 const response=()=>({set(){return this;},sendStatus(n){this.status=n;return this;},json(data){this.data=data;return this;}});
 const off=createResourceMonitor({logMs:0});let res=response();off.handler({headers:{}},res);assert.equal(res.status,404);off.close();
 const monitor=createResourceMonitor({token:'a'.repeat(32),logMs:0});
 try{res=response();monitor.handler({headers:{authorization:'Bearer wrong'}},res);assert.equal(res.status,401);
 res=response();monitor.handler({headers:{authorization:'Bearer '+'a'.repeat(32)}},res);assert.ok(res.data.current.memory.rssMiB>0);assert.ok(!JSON.stringify(res.data).includes('a'.repeat(32)));}finally{monitor.close();}
});
test('request tracking excludes user paths and queries, counts aborts once, and bounds history',()=>{
 const monitor=createResourceMonitor({logMs:0,historySize:3});
 try{const res=new EventEmitter();res.statusCode=200;res.writableFinished=false;
 monitor.middleware({method:'GET',path:'/private-user-place',url:'/private-user-place?token=secret'},res,()=>{});res.emit('close');res.emit('finish');
 for(let i=0;i<9;i++)monitor.sample();const data=monitor.snapshot();assert.equal(data.requests['GET other'].count,1);assert.equal(data.requests['GET other'].errors,1);assert.equal(data.activeRequests,0);assert.equal(data.history.length,3);assert.ok(!JSON.stringify(data).includes('secret'));assert.ok(!JSON.stringify(data).includes('private-user-place'));}finally{monitor.close();}
});
test('sync CPU measurements include failed searches and successful model usage aggregates tokens',()=>{
 const monitor=createResourceMonitor({logMs:0});
 try{monitor.measureSync('route_plan',()=>{let x=0;for(let i=0;i<1e5;i++)x+=Math.sqrt(i);return x;});
 assert.throws(()=>monitor.measureSync('route_plan',()=>{throw Error('bad trip');}));
 monitor.recordModel({model:'test-model',stage:'extract',usage:{prompt_tokens:120,completion_tokens:30}});
 const data=monitor.snapshot();assert.equal(data.operations.route_plan.count,2);assert.equal(data.operations.route_plan.errors,1);assert.ok(data.operations.route_plan.cpuMs>0);assert.equal(data.models['test-model:extract'].promptTokens,120);assert.equal(data.models['test-model:extract'].completionTokens,30);
 }finally{monitor.close();}
});
