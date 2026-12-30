import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createQuota} from '../server/anonymous-quota.js';
test('anonymous NVIDIA allowance persists, reserves concurrent turns, refunds failures, and resets at UTC midnight',()=>{
 const directory=mkdtempSync(path.join(tmpdir(),'radar-quota-'));let time=Date.parse('2026-12-26T23:59:00Z');
 try{let store=createQuota({directory,now:()=>time,limit:2});const {token}=store.session();assert.equal(store.session(token).token,token);assert.throws(()=>store.begin(token+'bad'),e=>e.status===401);
 const a=store.begin(token),b=store.begin(token);assert.throws(()=>store.begin(token),e=>e.status===429&&e.quota.remaining===0);a.finish(true);a.finish(true);b.finish(false);assert.equal(store.session(token).quota.remaining,1);
 store=createQuota({directory,now:()=>time,limit:2});assert.equal(store.session(token).quota.remaining,1);store.begin(token).finish(true);assert.throws(()=>store.begin(token),e=>e.status===429);
 time+=120000;assert.equal(store.session(token).quota.remaining,2);store.begin(token).finish(true);assert.equal(store.session(token).quota.remaining,1);
 }finally{rmSync(directory,{recursive:true,force:true});}
});


test('malformed non-ASCII signatures cannot crash session verification',()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'radar-quota-'));
 try{const quota=createQuota({directory:dir}),valid=quota.session(),id=valid.token.split('.')[0];for(const signature of ['é'.repeat(64),'g'.repeat(64),'0'.repeat(63),'0'.repeat(65)]){const malformed=id+'.'+signature;assert.doesNotThrow(()=>quota.session(malformed));assert.throws(()=>quota.begin(malformed),error=>error.status===401);}}finally{rmSync(dir,{recursive:true,force:true});}
});
