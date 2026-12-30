import test from 'node:test';
import assert from 'node:assert/strict';
import {createInterpreter,aiConfiguration,aiConfigured} from '../server/ai.js';
import {DEFAULT_NVIDIA_MODEL,NVIDIA_ENDPOINT} from '../server/nvidia-client.js';
const feed={stops:[{id:'a',name:'Debrecen, Nagyállomás'},{id:'b',name:'Debrecen, Egyetem'}],routes:[]};
const env={AI_PROVIDER:'nvidia',NVIDIA_API_KEY:'test-nvidia-key'};
const completion=content=>({ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(content)}}],usage:{prompt_tokens:100,completion_tokens:40}})});
test('NVIDIA configuration works without Cloudflare and refuses unknown providers/models',()=>{
 assert.deepEqual(aiConfiguration(env),{provider:'nvidia',model:DEFAULT_NVIDIA_MODEL,configured:true});
 assert.equal(aiConfigured({AI_PROVIDER:'nvidia',CLOUDFLARE_ACCOUNT_ID:'account',CLOUDFLARE_API_TOKEN:'token'}),false);
 assert.equal(aiConfigured({...env,NVIDIA_MODEL:'unreviewed/model'}),false);
 assert.equal(aiConfigured({...env,AI_PROVIDER:'typo'}),false);
 assert.equal(aiConfigured({CLOUDFLARE_ACCOUNT_ID:'account',CLOUDFLARE_API_TOKEN:'token'}),true);
});
test('complete checklist and transport stages use Super, retain hard requirements and report usage',async()=>{
 const text='From Nagyallomas to Egyetem, at most two buses and at least one tram.';
 const rides=[{mode:'bus',comparison:'atMost',count:2,quote:'at most two buses'},{mode:'tram',comparison:'atLeast',count:1,quote:'at least one tram'}];
 const stages=[],usage=[];
 const interpret=createInterpreter({env,searchPlaces:async()=>({places:[]}),onUsage:item=>usage.push(item),fetcher:async(url,init)=>{
  assert.equal(url,NVIDIA_ENDPOINT);assert.equal(init.headers.Authorization,'Bearer test-nvidia-key');
  const body=JSON.parse(init.body);assert.equal(body.model,DEFAULT_NVIDIA_MODEL);assert.equal(body.max_completion_tokens,undefined);assert.ok(body.max_tokens<=2400);assert.equal(body.chat_template_kwargs.enable_thinking,false);
  const stage=body.response_format.json_schema.name;stages.push(stage);
  return completion(stage==='transport_check'?{rides,modes:[]}:{places:[{role:'from',query:'Nagyallomas',quote:'From Nagyallomas',stayMinutes:0},{role:'to',query:'Egyetem',quote:'to Egyetem',stayMinutes:0}],rides,modes:[],rules:[],clear:[],reset:false});
 }});
 const draft=await interpret(text,feed);assert.equal(draft.from,'a');assert.equal(draft.to,'b');assert.equal(draft.constraints.maxBusRides,2);assert.equal(draft.constraints.minTramRides,1);assert.equal(draft.ready,true);
 assert.deepEqual(stages,['trip_checklist','transport_check','trip_checklist_audit']);assert.equal(usage.length,3);assert.ok(usage.every(item=>item.provider==='nvidia'&&item.model===DEFAULT_NVIDIA_MODEL));assert.ok(!JSON.stringify(draft).includes(env.NVIDIA_API_KEY));
 await interpret(text,feed);assert.equal(stages.length,3,'validated extraction is cached');
});
test('NVIDIA rate limits fail once without silently falling back to Cloudflare or leaking errors',async()=>{
 let calls=0;const interpret=createInterpreter({env:{...env,CLOUDFLARE_ACCOUNT_ID:'account',CLOUDFLARE_API_TOKEN:'unused'},searchPlaces:async()=>({places:[]}),fetcher:async url=>{calls++;assert.equal(url,NVIDIA_ENDPOINT);return {ok:false,status:429};}});
 await assert.rejects(interpret('Please take me from Nagyallomas to Egyetem',feed),error=>error.providerUnavailable&&error.status===429&&/manually/.test(error.message)&&!error.message.includes(env.NVIDIA_API_KEY));assert.equal(calls,1);
});
test('selected NVIDIA without a key is unavailable and local follow-ups avoid provider calls',async()=>{
 const unavailable=createInterpreter({env:{AI_PROVIDER:'nvidia'},fetcher:()=>{throw Error('must not fetch');}});assert.equal((await unavailable('a trip',feed)).available,false);
 const interpret=createInterpreter({env,searchPlaces:async()=>({places:[]}),fetcher:()=>{throw Error('must not fetch');}});
 assert.equal((await interpret('No transfers',feed)).constraints.maxTransfers,0);
});
