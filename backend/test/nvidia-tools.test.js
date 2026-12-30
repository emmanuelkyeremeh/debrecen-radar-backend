import test from 'node:test';import assert from 'node:assert/strict';import {nvidiaToolRequest} from '../server/nvidia-client.js';
test('native NVIDIA calls use tool messages and never return provider reasoning text',async()=>{
 const result=await nvidiaToolRequest({apiKey:'test',messages:[{role:'user',content:'Find a campus'}],tools:[],fetcher:async(url,init)=>{const body=JSON.parse(init.body);assert.equal(body.tool_choice,'required');assert.equal(body.reasoning_effort,'none');assert.equal(body.parallel_tool_calls,false);return {ok:true,json:async()=>({choices:[{finish_reason:'tool_calls',message:{reasoning_content:'not forwarded',tool_calls:[{id:'one',type:'function',function:{name:'search_places',arguments:'{}'}}]}}],usage:{completion_tokens:10}})};}});assert.equal(result.message.role,'assistant');assert.equal(result.message.content,null);assert.equal(result.message.tool_calls.length,1);assert.equal(result.message.reasoning_content,undefined);
});
test('malformed native tool responses cannot become executable calls',async()=>{
 await assert.rejects(nvidiaToolRequest({apiKey:'test',messages:[],tools:[],fetcher:async()=>({ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:'invented answer'}}]})})}),/valid tool calls/);
});
