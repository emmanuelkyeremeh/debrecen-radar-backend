// Only public content/tool protocol is accumulated. Reasoning fields are ignored.
export async function readCompletionStream(response,{onContent=()=>{},onToolCalls=()=>{}}={}){
 if(!response.body)throw Error('Missing provider stream.');
 const reader=response.body.getReader(),decoder=new TextDecoder(),calls=new Map();let buffer='',lines=[],content='',finish=null,usage={},done=false,bytes=0,notifiedTools=false;
 const event=()=>{
  if(!lines.length)return;const value=lines.join('\n');lines=[];
  if(done)throw Error('Data after provider completion.');
  if(value==='[DONE]'){done=true;return;}
  const data=JSON.parse(value);if(data.error)throw Error('Provider stream failed.');if(data.usage)usage=data.usage;
  for(const choice of data.choices||[]){
   if(choice.index!==undefined&&choice.index!==0)throw Error('Unexpected provider choice.');
   const delta=choice.delta||{};
   if(finish&&(delta.content||delta.tool_calls?.length))throw Error('Content after finish.');
   if(delta.tool_calls?.length){if(!notifiedTools){notifiedTools=true;onToolCalls();}for(const c of delta.tool_calls){
    if(!Number.isInteger(c.index)||c.index<0||c.index>3)throw Error('Invalid tool index.');
    const old=calls.get(c.index)||{id:'',type:'function',function:{name:'',arguments:''}};
    if(c.id){if(old.id&&old.id!==c.id)throw Error('Conflicting tool IDs.');old.id=c.id;}
    if(c.type&&c.type!=='function')throw Error('Invalid tool type.');
    for(const k of ['name','arguments'])if(c.function?.[k]!==undefined){if(typeof c.function[k]!=='string')throw Error('Invalid tool delta.');old.function[k]+=c.function[k];}
    if(old.function.arguments.length>131072)throw Error('Tool arguments too large.');calls.set(c.index,old);
   }}
   if(delta.content!==undefined&&delta.content!==null){
    if(typeof delta.content!=='string')throw Error('Invalid public delta.');content+=delta.content;
    if(/<\/?(?:think|analysis|reasoning)\b/i.test(content))throw Error('Unsupported provider content.');
    if(!calls.size)onContent(content);
   }
   if(choice.finish_reason){if(finish&&finish!==choice.finish_reason)throw Error('Conflicting finish reasons.');finish=choice.finish_reason;}
  }
 };
 const line=value=>{value=value.replace(/\r$/,'');if(!value){event();return;}if(value.startsWith('data:'))lines.push(value.slice(5).trimStart());};
 try{
  for(;;){const {value,done:end}=await reader.read();if(value){bytes+=value.byteLength;if(bytes>8*1024*1024)throw Error('Provider stream too large.');}buffer+=decoder.decode(value,{stream:!end});let n;while((n=buffer.indexOf('\n'))>=0){line(buffer.slice(0,n));buffer=buffer.slice(n+1);}if(end||done)break;}
  if(buffer)line(buffer);event();if(!done||!finish)throw Error('Incomplete provider stream.');
  const ordered=[...calls.entries()].sort((a,b)=>a[0]-b[0]);if(ordered.some(([index],i)=>index!==i))throw Error('Missing tool fragment.');
  return {choices:[{finish_reason:finish,message:{content:content||null,...(calls.size?{tool_calls:ordered.map(([,c])=>c)}:{})}}],usage};
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
