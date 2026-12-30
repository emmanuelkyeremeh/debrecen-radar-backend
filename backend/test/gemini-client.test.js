import test from 'node:test';import assert from 'node:assert/strict';
import {createGeminiClient,GEMINI_ENDPOINT} from '../server/gemini-client.js';
const schema={type:'object',properties:{ready:{type:'boolean'}},required:['ready']};
const args={prompt:'Extract the trip.',text:'From Campus Hotel to Forum',schema,name:'trip_checklist',tokens:2200};
const gate=()=>({reserve:async()=>{},block:async()=>12345});
const completion=(message={content:'{"ready":true}'},finish_reason='stop')=>({ok:true,json:async()=>({choices:[{message,finish_reason}],usage:{prompt_tokens:100,completion_tokens:10}})});
test('Gemini requests use the official endpoint, configured reasoning and JSON schema without key in URL',async()=>{
 let reserved;
 const request=createGeminiClient({apiKey:'private-test-key',gate:{...gate(),reserve:async(model,tokens)=>{reserved={model,tokens};}},fetcher:async(url,options)=>{
  assert.equal(url,GEMINI_ENDPOINT);assert.ok(!url.includes('private-test-key'));assert.equal(options.headers.Authorization,'Bearer private-test-key');
  const b=JSON.parse(options.body);assert.equal(b.model,'gemini-4-hydrogen');assert.equal(b.reasoning_effort,'medium');assert.ok(b.max_tokens>=8192);assert.equal(b.chat_template_kwargs,undefined);assert.deepEqual(b.response_format.json_schema.schema,schema);return completion({content:'{"ready":true}',reasoning_content:'DO NOT FORWARD'});
 }});
 const result=await request(args);assert.ok(reserved.tokens>0);assert.equal(JSON.stringify(result).includes('DO NOT FORWARD'),false);assert.equal(result.usage.prompt_tokens,100);
});
test('Gemini model choice is explicit and unknown models are refused',()=>{
 assert.throws(()=>createGeminiClient({apiKey:'test',model:'unknown',gate:gate()}));
 assert.throws(()=>createGeminiClient({apiKey:'test',env:{GEMINI_REASONING_EFFORT:'none'},gate:gate()}));
});
test('tool calls retain only opaque continuation metadata, with factual tools unchanged',async()=>{
 const tools=[{type:'function',function:{name:'search_places',parameters:schema}}];
 const request=createGeminiClient({apiKey:'test',gate:gate(),fetcher:async(url,o)=>{
  const b=JSON.parse(o.body);assert.equal(b.tool_choice,'required');assert.equal(b.response_format,undefined);assert.deepEqual(b.tools,tools);
  return completion({reasoning_content:'private',tool_calls:[{id:'one',function:{name:'search_places',arguments:'{}'},extra_content:{google:{thought_signature:'opaque',thoughts:'private'},reasoning:'private'}}]},'tool_calls');
 }});
 const r=await request({messages:[{role:'user',content:'Find this place'}],tools});assert.equal(r.message.tool_calls[0].extra_content.google.thought_signature,'opaque');assert.ok(!JSON.stringify(r).includes('private'));
});
test('429 pauses later calls using retry details, without retrying the failed HTTP request',async()=>{
 let calls=0,blocked;
 const request=createGeminiClient({apiKey:'secret',gate:{...gate(),block:async(model,settings)=>{blocked=settings;return 9999;}},fetcher:async()=>{calls++;return {ok:false,status:429,headers:{get:()=>null},json:async()=>({error:{message:'secret',details:[{'@type':'type.googleapis.com/google.rpc.RetryInfo',retryDelay:'120s'}]}})};}});
 await assert.rejects(request(args),e=>e.providerUnavailable&&e.status===429&&e.retryAt===9999&&!e.message.includes('secret'));assert.equal(calls,1);assert.equal(blocked.retryAfterMs,120000);assert.equal(blocked.daily,false);
});
test('daily provider quota violations block until the next Pacific day',async()=>{
 let settings;
 const request=createGeminiClient({apiKey:'secret',gate:{...gate(),block:async(m,s)=>{settings=s;}},fetcher:async()=>({ok:false,status:429,headers:{get:()=>null},json:async()=>({error:{details:[{quotaId:'GenerateRequestsPerDayFreeTier'}]}})})});
 await assert.rejects(request(args));assert.equal(settings.daily,true);
});
for(const status of [400,401,403,500])test('provider error is safe and not automatically retried: '+status,async()=>{
 let calls=0;const request=createGeminiClient({apiKey:'private-key',gate:gate(),fetcher:async()=>{calls++;return {ok:false,status,json:async()=>({error:{message:'private-key'}})};}});
 await assert.rejects(request(args),e=>e.providerUnavailable&&e.status===status&&!e.message.includes('private-key'));assert.equal(calls,1);
});
test('truncated responses fail validation instead of publishing partial intent',async()=>{
 const request=createGeminiClient({apiKey:'test',gate:gate(),fetcher:async()=>completion({content:'{"ready":'},'length')});await assert.rejects(request(args),e=>e.invalidOutput);
});
test('local quota refusal prevents even the first outbound request',async()=>{
 let calls=0;const request=createGeminiClient({apiKey:'test',gate:{...gate(),reserve:async()=>{throw Error('Local limit');}},fetcher:async()=>{calls++;return completion();}});await assert.rejects(request(args));assert.equal(calls,0);
});
test('large rule unions are compacted for Gemini while preserving all field names and application validation',async()=>{
 const {compactGeminiSchema}=await import('../server/gemini-client.js');const {checklistSchema,readChecklist}=await import('../server/trip-checklist.js');
 const compact=compactGeminiSchema(checklistSchema),rule=compact.properties.rules.items;
 assert.equal(rule.type,'object');assert.ok(rule.properties.field.enum.includes('timeWindow'));assert.ok(rule.properties.field.enum.includes('departNow'));assert.ok(JSON.stringify(compact).length<JSON.stringify(checklistSchema).length);
 const source='at most two transfers';const c={places:[],rides:[],modes:[],rules:[{field:'maxTransfers',value:true,quote:source,operation:'set'}],clear:[],reset:false};assert.throws(()=>readChecklist({result:{response:c}},source),/Invalid typed rule value/);
});
test('provider capacity errors pause new requests and explain temporary unavailability',async()=>{
 let blocked;const request=createGeminiClient({apiKey:'test',gate:{...gate(),block:async(m,s)=>{blocked=s;return 12345;}},fetcher:async()=>({ok:false,status:503,headers:{get:()=>null},json:async()=>({error:{status:'UNAVAILABLE'}})})});
 await assert.rejects(request(args),e=>e.status===503&&e.providerUnavailable&&e.retryAt===12345&&/temporarily unavailable/.test(e.message));assert.equal(blocked.status,503);
});

test('Gemini grammar drops state-exploding bounds but local validation still rejects out-of-range values',async()=>{
 const {compactGeminiSchema}=await import('../server/gemini-client.js');const {checklistSchema,readChecklist}=await import('../server/trip-checklist.js');
 const outbound=JSON.stringify(compactGeminiSchema(checklistSchema));for(const key of ['maxItems','minItems','maximum','minimum','maxLength','minLength'])assert.ok(!outbound.includes('"'+key+'"'));
 assert.ok(JSON.stringify(checklistSchema).includes('"maxItems"'));
 const source='at most nine transfers',c={places:[],rides:[],modes:[],rules:[{field:'maxTransfers',value:9,quote:source,operation:'set'}],clear:[],reset:false};assert.throws(()=>readChecklist({result:{response:c}},source),/Invalid typed rule value/);
});

test('project-specific model caps override generic defaults without mixing quotas',async()=>{
 const {geminiRateSettings}=await import('../server/gemini-client.js');const env={GEMINI_REQUESTS_PER_DAY:'100',GEMINI_RATE_LIMITS:JSON.stringify({'gemini-3.8-flash':{rpm:4,tpm:200000,rpd:16},'gemini-3.5-flash-lite':{rpm:10,tpm:200000,rpd:400}})};
 assert.deepEqual(geminiRateSettings(env,'gemini-3.8-flash'),{rpm:4,tpm:200000,rpd:16});assert.deepEqual(geminiRateSettings(env,'gemini-3.5-flash-lite'),{rpm:10,tpm:200000,rpd:400});assert.throws(()=>geminiRateSettings({GEMINI_RATE_LIMITS:'not json'},'gemini-3.8-flash'));
});
