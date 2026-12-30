import {createGeminiGate} from './gemini-rate.js';
export const GEMINI_ENDPOINT='https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
export const DEFAULT_GEMINI_MODEL='gemini-4-hydrogen';
export const GEMINI_MODELS=[DEFAULT_GEMINI_MODEL,'gemini-3.8-flash','gemini-3.5-flash-lite'];
// Gemini's grammar compiler can reject large discriminated unions. Compact
// equal-shape object alternatives for generation only; readChecklist/readIntent
// still validate the exact field/value pairing and bounds before applying edits.
export function compactGeminiSchema(schema){
 if(!schema||typeof schema!=='object')return schema;
 if(Array.isArray(schema))return schema.map(compactGeminiSchema);
 const bounds=new Set(['minimum','maximum','exclusiveMinimum','exclusiveMaximum','minItems','maxItems','minLength','maxLength','pattern','format']);
 const node=Object.fromEntries(Object.entries(schema).filter(([k])=>!bounds.has(k)).map(([k,v])=>[k,compactGeminiSchema(v)]));
 if(node.anyOf?.length>4&&node.anyOf.every(s=>s.type==='object'&&s.additionalProperties===false)){
  const alternatives=node.anyOf,keys=Object.keys(alternatives[0].properties).sort();
  if(alternatives.every(s=>JSON.stringify(Object.keys(s.properties).sort())===JSON.stringify(keys)&&JSON.stringify(s.required?.slice().sort())===JSON.stringify(keys))){
   const union=items=>{
    const byType=new Map();for(const item of items){const type=item.type;if(!byType.has(type))byType.set(type,[]);byType.get(type).push(item);}
    const variants=[...byType].map(([type,list])=>{
     if(type==='string')return list.every(s=>s.enum)?{type,enum:[...new Set(list.flatMap(s=>s.enum))]}:{type};
     if(type==='integer')return {type};
     return list[0];
    });return variants.length===1?variants[0]:{anyOf:variants};
   };
   return {type:'object',additionalProperties:false,required:keys,properties:Object.fromEntries(keys.map(k=>[k,union(alternatives.map(s=>s.properties[k]))]))};
  }
 }
 return node;
}
const number=(env,key,fallback)=>env[key]===undefined?fallback:Number(env[key]);
export function geminiRateSettings(env,model){
 let map;try{map=JSON.parse(env.GEMINI_RATE_LIMITS||'{}');}catch{throw Error('GEMINI_RATE_LIMITS must be a JSON object.');}
 if(!map||typeof map!=='object'||Array.isArray(map))throw Error('GEMINI_RATE_LIMITS must be a JSON object.');
 const limits=map[model]||{};
 return {rpm:limits.rpm??number(env,'GEMINI_REQUESTS_PER_MINUTE',3),tpm:limits.tpm??number(env,'GEMINI_INPUT_TOKENS_PER_MINUTE',20000),rpd:limits.rpd??number(env,'GEMINI_REQUESTS_PER_DAY',16)};
}
export function createGeminiClient({apiKey,model=DEFAULT_GEMINI_MODEL,env={},fetcher=fetch,gate}={}){
 if(!apiKey||!GEMINI_MODELS.includes(model))throw Error('Gemini configuration is unavailable.');
 const thinking=env.GEMINI_REASONING_EFFORT||'medium';if(!['low','medium','high'].includes(thinking))throw Error('Choose a supported Gemini reasoning effort.');
 gate||=createGeminiGate({directory:env.GEMINI_RATE_DIRECTORY,...geminiRateSettings(env,model)});
 return async function request({prompt,text,schema,name='trip',tokens=2200,messages,tools}){
  const body={model,messages:messages||[{role:'system',content:prompt},{role:'user',content:text}],temperature:0,stream:false,reasoning_effort:thinking,max_tokens:Math.max(8192,tokens+4096)};
  if(messages){body.tools=tools;body.tool_choice='required';}
  else body.response_format={type:'json_schema',json_schema:{name,strict:true,schema:compactGeminiSchema(schema)}};
  // Conservative input estimate avoids an additional countTokens API call.
  await gate.reserve(model,Math.ceil(Buffer.byteLength(JSON.stringify(body),'utf8')/2));
  let response;try{response=await fetcher(GEMINI_ENDPOINT,{method:'POST',headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(90000)});}
  catch{throw Object.assign(Error('Gemini is temporarily unavailable. No automatic retry was made.'),{providerUnavailable:true});}
  if(!response.ok){
   const rawError=await response.json().catch(()=>({})),payload=Array.isArray(rawError)?rawError[0]||{}:rawError;let retryAt;
   if([429,503].includes(response.status)){
    const details=payload.error?.details||[],retry=details.find(d=>String(d['@type']).endsWith('RetryInfo'))?.retryDelay;
    const header=response.headers?.get?.('retry-after'),seconds=Number(header||String(retry||'').replace(/s$/,''));
    const date=Date.parse(header),retryAfterMs=Number.isFinite(seconds)&&seconds>0?seconds*1000:Number.isFinite(date)?date-Date.now():60000;
    const daily=/per.?day|daily|requestsperday/i.test(JSON.stringify(details));retryAt=await gate.block(model,{retryAfterMs,daily,status:response.status});
   }
   throw Object.assign(Error(response.status===429?'Gemini reached a provider limit. Requests have been paused; no retry or provider fallback was made.':response.status===503?'Gemini is temporarily unavailable. Please try again shortly.':'Gemini is temporarily unavailable or its configuration was rejected. No automatic retry was made.'),{providerUnavailable:true,status:response.status,retryAt});
  }
  let raw;try{raw=await response.json();}catch{throw Object.assign(Error('Gemini returned an unreadable response.'),{invalidOutput:true});}
  const choice=raw.choices?.[0],usage=raw.usage||{};
  if(messages){
   const calls=choice?.message?.tool_calls;
   if(!['tool_calls','stop'].includes(choice?.finish_reason)||!Array.isArray(calls)||!calls.length||calls.length>3||calls.some(c=>typeof c.id!=='string'||!tools.some(t=>t.function.name===c.function?.name)||typeof c.function?.arguments!=='string'))throw Object.assign(Error('Gemini returned invalid place tool calls.'),{invalidOutput:true});
   // Preserve only opaque tool metadata needed on the next provider turn;
   // private reasoning text is never retained or forwarded.
   return {usage,message:{role:'assistant',content:null,tool_calls:calls.map(c=>({id:c.id,type:'function',function:{name:c.function.name,arguments:c.function.arguments},...(typeof c.extra_content?.google?.thought_signature==='string'?{extra_content:{google:{thought_signature:c.extra_content.google.thought_signature}}}:{})}))}};
  }
  if(choice?.finish_reason!=='stop'||typeof choice.message?.content!=='string')throw Object.assign(Error('Gemini returned an incomplete structured response.'),{invalidOutput:true});
  return {usage,choices:[{finish_reason:'stop',message:{content:choice.message.content}}]};
 };
}
