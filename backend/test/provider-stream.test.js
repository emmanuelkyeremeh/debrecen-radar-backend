import test from 'node:test';import assert from 'node:assert/strict';
import {readCompletionStream} from '../server/provider-stream.js';import {createConversationClient} from '../server/conversation-client.js';
const enc=new TextEncoder(),frame=value=>'data: '+JSON.stringify(value)+'\r\n\r\n',chunk=(delta,finish_reason=null)=>({choices:[{index:0,delta,finish_reason}]}),response=text=>new Response(new ReadableStream({start(c){for(const b of enc.encode(text))c.enqueue(Uint8Array.of(b));c.close();}}),{headers:{'Content-Type':'text/event-stream'}});
test('SSE handles byte splits, UTF-8, usage and public text without forwarding reasoning',async()=>{
 const seen=[],r=await readCompletionStream(response(': heartbeat\r\n\r\n'+frame(chunk({reasoning_content:'PRIVATE'}))+frame(chunk({content:'Egyetem sugárút.\n\n'}))+frame(chunk({},'stop'))+frame({choices:[],usage:{completion_tokens:10}})+'data: [DONE]\r\n\r\n'),{onContent:t=>seen.push(t)});
 assert.deepEqual(seen,['Egyetem sugárút.\n\n']);assert.equal(r.usage.completion_tokens,10);assert.equal(r.choices[0].message.reasoning_content,undefined);
});
test('fragmented tool arguments are assembled and invalidate any earlier prose once',async()=>{
 const text=[],invalid=[];const r=await readCompletionStream(response(frame(chunk({content:'One moment.\n\n'}))+frame(chunk({tool_calls:[{index:0,id:'a',type:'function',function:{name:'update_',arguments:'{"re'}}]}))+frame(chunk({tool_calls:[{index:0,function:{name:'trip',arguments:'plan":true}'}}]}))+frame(chunk({},'tool_calls'))+'data: [DONE]\n\n'),{onContent:t=>text.push(t),onToolCalls:()=>invalid.push(true)});
 assert.equal(invalid.length,1);assert.equal(text.length,1);assert.deepEqual(r.choices[0].message.tool_calls,[{id:'a',type:'function',function:{name:'update_trip',arguments:'{"replan":true}'}}]);
});
test('truncated, malformed and tagged reasoning streams cannot complete a turn',async()=>{
 for(const body of [frame(chunk({content:'partial'})),frame(chunk({},'stop')),'data: garbage\n\n',frame(chunk({content:'<think>PRIVATE\n\n'}))+'data: [DONE]\n\n'])await assert.rejects(readCompletionStream(response(body)));
});
test('client streams with usage, accounts once, strips reasoning and preserves tool protocol',async()=>{
 let body,reservations=0,usage=0;const r=createConversationClient({env:{NVIDIA_API_KEY:'test'},gate:{reserve:async()=>reservations++},onUsage:()=>usage++,fetcher:async(_url,o)=>{body=JSON.parse(o.body);return response(frame(chunk({reasoning_content:'PRIVATE'}))+frame(chunk({content:'Hello.\n\n'}))+frame(chunk({},'stop'))+'data: [DONE]\n\n');}});
 const seen=[],out=await r({messages:[],tools:[],onContent:t=>seen.push(t)});assert.equal(body.stream,true);assert.equal(body.stream_options.include_usage,true);assert.equal(reservations,1);assert.equal(usage,1);assert.deepEqual(out,{role:'assistant',content:'Hello.\n\n'});assert.deepEqual(seen,['Hello.\n\n']);
});
test('an unfinished stream is a recoverable provider failure, never a partial successful reply',async()=>{
 const r=createConversationClient({env:{NVIDIA_API_KEY:'test'},gate:{reserve:async()=>{}},fetcher:async()=>response(frame(chunk({content:'Partial.\n\n'})))});
 await assert.rejects(r({messages:[],tools:[]}),e=>e.status===503);
});
