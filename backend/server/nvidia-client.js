// Server-only hosted NVIDIA client. Provider selection is explicit in AI_PROVIDER.
export const NVIDIA_ENDPOINT='https://integrate.api.nvidia.com/v1/chat/completions';
export const DEFAULT_NVIDIA_MODEL='nvidia/nemotron-3.5-super-vl-120b-a12b';
export const NVIDIA_CANDIDATES=[DEFAULT_NVIDIA_MODEL,'nvidia/nemotron-3.5-lightning-30b-a3b','z-ai/glm-5.3-flash','minimaxai/minimax-m3.1-flash'];
export async function nvidiaStructuredRequest({apiKey,model=NVIDIA_CANDIDATES[0],prompt,text,schema,name='extraction',tokens=1800,format='json_schema',fetcher=fetch,timeoutMs=45000}) {
  if(!apiKey)throw Error('Set NVIDIA_API_KEY in backend/.env.');
  if(!NVIDIA_CANDIDATES.includes(model))throw Error('Choose a researched NVIDIA free-endpoint candidate.');
  if(!['json_schema','json_object'].includes(format))throw Error('Unsupported NVIDIA output format.');
  const body={model,messages:[{role:'system',content:prompt},{role:'user',content:text}],temperature:0,stream:false,max_tokens:tokens,response_format:format==='json_schema'?{type:format,json_schema:{name,strict:true,schema}}:{type:format}};
  if(model.startsWith('nvidia/nemotron-')){body.chat_template_kwargs={enable_thinking:false};body.reasoning_effort='none';}
  let response;
  try{response=await fetcher(NVIDIA_ENDPOINT,{method:'POST',headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(timeoutMs)});}
  catch{throw Error('NVIDIA request failed or timed out. No automatic retry was made.');}
  if(!response.ok){const error=Error(`NVIDIA returned HTTP ${response.status}. No automatic retry was made.`);error.status=response.status;error.retryAfter=response.headers?.get?.('retry-after');throw error;}
  const data=await response.json();
  if(data.choices?.[0]?.finish_reason!=='stop'||typeof data.choices?.[0]?.message?.content!=='string'){const error=Error('NVIDIA returned an incomplete structured response.');error.invalidOutput=true;throw error;}
  return data;
}

// Native tool calls are separate from structured extraction: the model can
// inspect factual tool results and revise retrieval before selecting an ID.
export async function nvidiaToolRequest({apiKey,model=DEFAULT_NVIDIA_MODEL,messages,tools,fetcher=fetch,timeoutMs=45000,reasoningEffort='none'}){
 if(!apiKey||!NVIDIA_CANDIDATES.includes(model))throw Error('NVIDIA tool configuration is unavailable.');
 const body={model,messages,tools,tool_choice:'required',parallel_tool_calls:false,temperature:0,stream:false,max_tokens:reasoningEffort==='none'?2200:4096,reasoning_effort:reasoningEffort};
 let response;try{response=await fetcher(NVIDIA_ENDPOINT,{method:'POST',headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(timeoutMs)});}catch{throw Error('Place lookup timed out.');}
 if(!response.ok)throw Object.assign(Error('Place lookup provider is unavailable.'),{status:response.status,retryAfter:response.headers?.get?.('retry-after')});
 const raw=await response.json(),choice=raw.choices?.[0],calls=choice?.message?.tool_calls;
 if(!['tool_calls','stop'].includes(choice?.finish_reason)||!Array.isArray(calls)||!calls.length||calls.length>3||calls.some(call=>typeof call.id!=='string'||!call.id||typeof call.function?.name!=='string'||typeof call.function?.arguments!=='string'))throw Error('Place lookup did not return valid tool calls.');
 // Do not retain or forward provider reasoning text.
 return {usage:raw.usage||{},message:{role:'assistant',content:null,tool_calls:calls.map(call=>({id:call.id,type:'function',function:{name:call.function?.name,arguments:call.function?.arguments}}))}};
}
