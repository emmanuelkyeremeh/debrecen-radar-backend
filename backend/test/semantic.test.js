import test from 'node:test';import assert from 'node:assert/strict';
import {createSemanticSearch,createEmbedder} from '../server/semantic-places.js';
import {plausibleCandidate} from '../server/place-inference.js';
test('semantic retrieval returns only source records and caches repeated query embeddings',async()=>{
 const records=[{id:'a',name:'Actual verified place',lat:47.53,lon:21.63}],index={ids:['a','invented'],dimensions:2,vectors:Int8Array.from([127,0,127,0])};let calls=0;
 const search=createSemanticSearch({records,index,embed:async()=>{calls++;return [[1,0]];}});const a=await search('translated description');await search('translated description');assert.equal(a.length,1);assert.equal(a[0].id,'a');assert.equal(a[0].lat,47.53);assert.equal(calls,1);
});
test('a stale or absent semantic index degrades to lexical lookup without API traffic',async()=>{
 let calls=0;const search=createSemanticSearch({manifestPath:'/definitely/absent',embed:async()=>{calls++;return [[1]];}});assert.deepEqual(await search('a place'),[]);assert.equal(calls,0);
});
test('semantic similarity cannot erase a known shop branch qualifier',()=>{
 assert.equal(plausibleCandidate('Lidl Faraktár utca',{id:'a',label:'Lidl',address:'Balmazújvárosi út',semanticScore:.9}),false);
});
test('embedding errors do not return malformed vectors or provider secrets',async()=>{
 const embed=createEmbedder({env:{CLOUDFLARE_ACCOUNT_ID:'test',CLOUDFLARE_WORKERS_AI_TOKEN:'secret'},fetcher:async()=>({ok:false,status:429})});await assert.rejects(embed(['place']),e=>e.status===429&&!e.message.includes('secret'));
});
