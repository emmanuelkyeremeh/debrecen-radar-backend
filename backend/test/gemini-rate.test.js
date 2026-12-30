import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {createGeminiGate,nextPacificDay} from '../server/gemini-rate.js';
function fixture(t,limits={}){const directory=mkdtempSync(join(tmpdir(),'gemini-rate-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));let at=Date.parse('2026-12-28T12:00:00Z');const sleeps=[];const config={directory,now:()=>at,sleep:async ms=>{sleeps.push(ms);at+=ms;},...limits};return {config,sleeps,now:()=>at,advance:ms=>{at+=ms;},gate:createGeminiGate(config)};}
test('minute spacing is shared by independent clients and survives recreation',async t=>{
 const f=fixture(t,{rpm:3,tpm:1000,rpd:100});await f.gate.reserve('model',10);const first=f.now();await createGeminiGate(f.config).reserve('model',10);assert.ok(f.now()-first>=20100);
});
test('input-token reservation waits for old requests to leave the rolling minute',async t=>{
 const f=fixture(t,{rpm:60,tpm:100,rpd:100});const start=f.now();await f.gate.reserve('model',80);await f.gate.reserve('model',30);assert.ok(f.now()-start>=60000);
});
test('daily request reservations are persistent and reset on Pacific midnight',async t=>{
 const f=fixture(t,{rpm:60,tpm:1000,rpd:2});await f.gate.reserve('model',10);await f.gate.reserve('model',10);
 await assert.rejects(createGeminiGate(f.config).reserve('model',10),e=>e.status===429&&e.providerUnavailable&&e.retryAt>f.now());
 f.advance(nextPacificDay(f.now())-f.now()+1);await f.gate.reserve('model',10);
});
test('429 cooldown prevents other instances from sending requests',async t=>{
 const f=fixture(t);const until=await f.gate.block('model',{retryAfterMs:120000});await assert.rejects(createGeminiGate(f.config).reserve('model',10),e=>e.status===429&&e.retryAt===until);f.advance(120001);await f.gate.reserve('model',10);
});
test('oversized descriptions fail before consuming quota',async t=>{
 const f=fixture(t,{tpm:50});await assert.rejects(f.gate.reserve('model',51));await f.gate.reserve('model',10);
});
test('corrupt local quota state fails closed',async t=>{
 const f=fixture(t);writeFileSync(join(f.config.directory,'gemini-rate.json'),'bad json');await assert.rejects(f.gate.reserve('model',10),/no request was sent/);
});
for(const [at,expected]of [['2026-03-08T09:30:00Z','2026-03-09T07:00:00Z'],['2026-11-01T08:30:00Z','2026-11-02T08:00:00Z']])test('Pacific reset handles daylight saving: '+at,()=>assert.equal(new Date(nextPacificDay(Date.parse(at))).toISOString(),new Date(expected).toISOString()));
test('capacity cooldown survives restart without mislabelling it as exhausted quota',async t=>{
 const f=fixture(t);const until=await f.gate.block('model',{status:503});await assert.rejects(createGeminiGate(f.config).reserve('model',10),e=>e.status===503&&e.retryAt===until);f.advance(60001);await f.gate.reserve('model',10);
});
