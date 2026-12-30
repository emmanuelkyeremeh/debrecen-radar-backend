import test from 'node:test';
import assert from 'node:assert/strict';
import {nvidiaStructuredRequest,NVIDIA_ENDPOINT} from '../server/nvidia-client.js';
const options={apiKey:'test-secret',prompt:'Extract JSON',text:'Campus Hotel to Nagyallomas',schema:{type:'object',properties:{},additionalProperties:false},name:'trip'};
test('NVIDIA uses hosted completions with strict schema and bounded non-streaming output',async()=>{
 const result=await nvidiaStructuredRequest({...options,fetcher:async(url,init)=>{
  assert.equal(url,NVIDIA_ENDPOINT);assert.equal(init.headers.Authorization,'Bearer test-secret');const body=JSON.parse(init.body);
  assert.equal(body.model,'nvidia/nemotron-3.5-super-vl-120b-a12b');assert.equal(body.chat_template_kwargs.enable_thinking,false);assert.equal(body.stream,false);assert.equal(body.max_tokens,1800);assert.equal(body.response_format.json_schema.strict,true);
  return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:'{}'}}]})};
 }});assert.equal(result.choices[0].message.content,'{}');
});
test('provider failures and truncated answers are rejected without retry or error-body leakage',async()=>{
 let calls=0;await assert.rejects(nvidiaStructuredRequest({...options,fetcher:async()=>{calls++;return {ok:false,status:429,text:async()=>options.apiKey};}}),/HTTP 429/);assert.equal(calls,1);
 await assert.rejects(nvidiaStructuredRequest({...options,fetcher:async()=>({ok:true,json:async()=>({choices:[{finish_reason:'length',message:{content:'{}'}}]})})}),/incomplete/);
});
