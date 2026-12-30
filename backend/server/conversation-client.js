import {readCompletionStream} from './provider-stream.js';
import {createGeminiGate} from './gemini-rate.js';
import {createModelQueue} from './model-queue.js';
import {fileURLToPath} from 'node:url';
export const SUPER_MODEL='nvidia/nemotron-3.5-super-vl-120b-a12b';
export function createConversationClient({env=process.env,fetcher=fetch,onUsage=()=>{},gate}={}){
 const model=env.NVIDIA_MODEL||SUPER_MODEL;
 if(model!==SUPER_MODEL)throw Error('The conversational NVIDIA adapter is verified for Super VL.');
 const rate=gate||createGeminiGate({directory:env.NVIDIA_RATE_DIRECTORY||fileURLToPath(new URL('../data/private/',import.meta.url)),fileName:'nvidia-rate.json',label:'NVIDIA',rpm:Math.min(32,Math.max(1,Number(env.NVIDIA_REQUESTS_PER_MINUTE)||32)),tpm:Number.MAX_SAFE_INTEGER,rpd:Number.MAX_SAFE_INTEGER});
 const run=createModelQueue(async messages=>{
  if(!env.NVIDIA_API_KEY)throw Error('NVIDIA API key is missing.');
  await rate.reserve('account',1);
  messages.onProgress?.({stage:'model'});
  let response;try{response=await fetcher('https://integrate.api.nvidia.com/v1/chat/completions',{method:'POST',headers:{Authorization:`Bearer ${env.NVIDIA_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({model,messages:messages.messages,tools:messages.tools,tool_choice:'auto',parallel_tool_calls:false,temperature:1,top_p:.95,max_tokens:8192,chat_template_kwargs:{enable_thinking:true},reasoning_budget:1536,stream:true,stream_options:{include_usage:true}}),signal:AbortSignal.timeout(60000)});}catch{throw Object.assign(Error('NVIDIA did not respond in time. Your previous trip is unchanged; please try again.'),{status:503});}
  if(!response.ok){
   let retryAt;if([429,503].includes(response.status)){const retry=response.headers?.get?.('retry-after'),seconds=Number(retry),delay=Number.isFinite(seconds)&&seconds>0?seconds*1000:Math.max(0,Date.parse(retry)-Date.now())||60000;retryAt=await rate.block('account',{retryAfterMs:delay,status:response.status});}
   throw Object.assign(Error(response.status===429?'NVIDIA is at its current limit. Your previous trip is unchanged; please try again shortly.':'NVIDIA is temporarily unavailable. Your previous trip is unchanged; please try again shortly.'),{status:response.status===429?429:503,retryAt});
  }
  let data;try{data=response.headers?.get?.('content-type')?.includes('text/event-stream')?await readCompletionStream(response,{onContent:messages.onContent,onToolCalls:messages.onToolCalls}):await response.json();}catch{throw Object.assign(Error('NVIDIA could not finish this reply. Your previous trip is unchanged; please try again.'),{status:503});}
  const choice=data.choices?.[0],raw=choice?.message;
  if(typeof raw?.content==='string'&&/<\/?(?:think|analysis|reasoning)\b/i.test(raw.content))throw Object.assign(Error('The assistant returned an unsupported reply format. Your previous trip is unchanged.'),{status:503});
  onUsage({provider:'nvidia',model,stage:'conversation',usage:data.usage||{}});
  if(!raw||!['stop','tool_calls'].includes(choice.finish_reason))throw Object.assign(Error('The assistant could not finish this reply. Your previous trip is unchanged.'),{status:503});
  if(raw.tool_calls!==undefined&&(!Array.isArray(raw.tool_calls)||raw.tool_calls.length>4||raw.tool_calls.some(c=>typeof c.id!=='string'||!c.id||typeof c.function?.name!=='string'||typeof c.function.arguments!=='string')))throw Error('Invalid assistant tool response.');
  // Retain public content and tool protocol only, never provider reasoning fields.
  return {role:'assistant',content:typeof raw.content==='string'?raw.content:null,...(raw.tool_calls?.length?{tool_calls:raw.tool_calls.map(c=>({id:c.id,type:'function',function:{name:c.function.name,arguments:c.function.arguments}}))}:{})};
 },{concurrency:1,maxWaiting:8,timeout:90000});
 return payload=>{payload.onProgress?.({stage:'queued'});return run(payload);};
}
