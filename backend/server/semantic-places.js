import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {catalogRecords} from './place-catalog.js';
export const embeddingModel='@cf/baai/bge-m3';
export const placeDocument=p=>[p.name,(p.aliases||[]).join('; '),p.kind,p.address,'Debrecen, Hungary'].filter(Boolean).join(' | ');
export const corpusHash=records=>createHash('sha256').update(records.map(p=>p.id+'|'+placeDocument(p)).join('\n')).digest('hex');
export function createEmbedder({env=process.env,fetcher=fetch,onUsage=()=>{}}={}){
 return async texts=>{
  const account=env.CLOUDFLARE_ACCOUNT_ID,token=env.CLOUDFLARE_WORKERS_AI_TOKEN||env.CLOUDFLARE_API_TOKEN;
  if(!account||!token)throw Error('Place embeddings unavailable');
  const response=await fetcher(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/run/${embeddingModel}`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({text:texts}),signal:AbortSignal.timeout(25000)});
  if(!response.ok){const error=Error('Place embeddings unavailable');error.status=response.status;throw error;}
  const data=await response.json(),result=data.result;
  if(data.success===false||!Array.isArray(result?.data)||result.data.length!==texts.length||result.data.some(v=>!Array.isArray(v)||!v.length||v.some(x=>!Number.isFinite(x))))throw Error('Invalid place embeddings');
  onUsage({model:embeddingModel,stage:'place_embedding',usage:result.usage||data.usage||{}});return result.data;
 };
}
export function createSemanticSearch({records=catalogRecords,embed=createEmbedder(),manifestPath=new URL('../data/places/semantic.json',import.meta.url),vectorsPath=new URL('../data/places/semantic.i8',import.meta.url),index}={}){
 let loaded=index,unavailable=false;const cache=new Map(),pending=new Map();
 function load(){
  if(loaded||unavailable)return loaded;
  try{const meta=JSON.parse(readFileSync(manifestPath,'utf8')),bytes=readFileSync(vectorsPath);if(meta.model!==embeddingModel||meta.hash!==corpusHash(records)||bytes.length!==meta.ids.length*meta.dimensions)throw Error('Stale semantic index');loaded={...meta,vectors:new Int8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength)};}
  catch{unavailable=true;}return loaded;
 }
 return async query=>{
  const idx=load();if(!idx)return [];
  const key=query.trim().toLocaleLowerCase();if(cache.has(key))return cache.get(key);if(pending.has(key))return pending.get(key);
  const work=(async()=>{
   const [q]=await embed([query]);if(q.length!==idx.dimensions)throw Error('Embedding dimensions changed');
   const norm=Math.hypot(...q);if(!norm)throw Error('Invalid query vector');
   const top=[];const byId=new Map(records.map(p=>[p.id,p]));
   for(let i=0;i<idx.ids.length;i++){
    let dot=0,square=0;const offset=i*idx.dimensions;
    for(let d=0;d<idx.dimensions;d++){const v=idx.vectors[offset+d];dot+=v*q[d];square+=v*v;}
    const score=square?dot/(Math.sqrt(square)*norm):0;
    if(score>=.5&&byId.has(idx.ids[i])){top.push({id:idx.ids[i],score});top.sort((a,b)=>b.score-a.score);if(top.length>6)top.pop();}
   }
   const result=top.map(({id,score})=>({...byId.get(id),semanticScore:score}));
   if(cache.size>=1000)cache.delete(cache.keys().next().value);cache.set(key,result);return result;
  })();pending.set(key,work);try{return await work;}finally{pending.delete(key);}
 };
}
