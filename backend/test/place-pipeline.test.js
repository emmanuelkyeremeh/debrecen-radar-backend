import test from 'node:test';import assert from 'node:assert/strict';
import {inferPlace} from '../server/place-inference.js';
import {createPlaceSearch} from '../server/places.js';
import {createPlaceCatalog,catalogMeta} from '../server/place-catalog.js';
import {createInterpreter} from '../server/ai.js';
import {readResolution} from '../server/place-resolution.js';
import {clarification} from '../server/conversation-state.js';
const search=createPlaceSearch({remoteEnabled:false,fetcher:()=>{throw Error('offline');}});
const candidate=p=>({id:p.id,label:p.name,address:p.address,kind:p.kind,aliases:p.aliases,value:{name:p.name,lat:p.lat,lon:p.lon}});
const feed={stops:[{id:'a',name:'Debrecen, Nagyállomás'},{id:'b',name:'Debrecen, Egyetem'}],routes:[{name:'1'}]};
const env={CLOUDFLARE_ACCOUNT_ID:'account',CLOUDFLARE_WORKERS_AI_TOKEN:'test-token'};
test('real bundled catalogue resolves multilingual stadium and supermarket names entirely offline',async()=>{
 assert.ok(catalogMeta.count>9000);
 for(const [query,name,address] of [['nagyerdei stadium','Nagyerdei Stadion',''],['Nagyerdie stadion','Nagyerdei Stadion',''],['Aldi Vinceller street','Aldi','Vincellér'],['Lidl Faraktar utca','Lidl','Faraktár']]){
  const r=await search(query),p=inferPlace(query,r.places.map(candidate));assert.equal(p?.label,name,query);if(address)assert.ok(p.address.includes(address));
 }
});
test('catalogue preserves factual IDs, categories, language aliases and snapshot provenance',async()=>{
 const p=(await search('Kassai campus')).places.find(p=>p.name==='Kassai úti Campus');assert.match(p.id,/^osm:/);assert.equal(p.kind,'university');assert.ok(p.aliases.some(a=>a.includes('Kassai Street')));assert.ok(catalogMeta.preparedAt);assert.equal(catalogMeta.license,'ODbL-1.0');
});
test('a requested branch is never silently replaced by another branch or unrelated campus',()=>{
 const choices=[{id:'x',label:'Lidl',address:'Balmazújvárosi út',kind:'supermarket',value:{lat:47.54,lon:21.60}},{id:'y',label:'Ótemető utcai Campus',kind:'university',value:{lat:47.54,lon:21.64}}];
 assert.equal(inferPlace('Lidl Faraktár utca',choices),null);assert.equal(inferPlace('Campus Hotel',choices),null);
});
test('a generic category or equal brand branches remain ambiguous',()=>{
 const choices=[{id:'x',label:'Lidl',address:'Faraktár utca',value:{lat:47.53,lon:21.65}},{id:'y',label:'Lidl',address:'Balmazújvárosi út',value:{lat:47.54,lon:21.60}}];assert.equal(inferPlace('Lidl',choices),null);
 assert.equal(inferPlace('library',[{id:'a',label:'Könyvtár',kind:'library',value:{lat:47.53,lon:21.63}},{id:'b',label:'Városi könyvtár',kind:'library',value:{lat:47.54,lon:21.64}}]),null);
});
test('partial retrieval remains available for semantic resolution without auto-selecting a weak match',()=>{
 const catalog=createPlaceCatalog([{id:'a',name:'Nagyerdei Stadion',kind:'stadium',lat:47.55,lon:21.63,address:'Debrecen'}]);
 const r=catalog('Nagyerdei football ground');assert.equal(r.length,1);assert.equal(inferPlace('Nagyerdei football ground',r.map(candidate)),null);
});
test('semantic resolution cannot invent IDs or erase a branch qualifier',()=>{
 const entries=[{field:'to',query:'Lidl Faraktár utca',candidates:[{id:'x',label:'Lidl',address:'Balmazújvárosi út',kind:'supermarket'}]}];
 const response=candidateId=>({result:{response:{decisions:[{field:'to',status:'selected',candidateId,searchQuery:null}]}}});
 assert.throws(()=>readResolution(response('made-up'),entries));assert.throws(()=>readResolution(response('x'),entries));
 assert.deepEqual(readResolution({result:{response:{decisions:[{field:'from',status:'missing',candidateId:null,searchQuery:null}]}}},entries),[]);
});
test('an uncertain translated candidate is passed to the model once and only its factual coordinates are returned',async()=>{
 let calls=0;const interpret=createInterpreter({pipeline:'legacy',env,searchPlaces:async()=>({places:[{id:'osm:1',name:'Nagyerdei Stadion',kind:'stadium',lat:47.5539912,lon:21.6329084}]}),fetcher:async(url,init)=>{
  const body=JSON.parse(init.body);calls++;
  if(calls===1)return {ok:true,json:async()=>({result:{response:{fromQuery:'Nagyállomás',fromEvidence:'from Nagyállomás',toQuery:'Nagyerdei sports venue'}}})};
  assert.equal(body.response_format.json_schema.name,'place_resolution');assert.match(body.messages[0].content,/osm:1/);assert.equal(body.max_completion_tokens,600);
  return {ok:true,json:async()=>({result:{response:{decisions:[{field:'to',status:'selected',candidateId:'osm:1',searchQuery:null}]}}})};
 }});
 const r=await interpret('From Nagyállomás to the Nagyerdei sports venue',feed);
 // Descriptive terms may be translated semantically, while proper place/branch
 // qualifiers still have to match the supplied record.
 assert.ok(calls<=2);assert.equal(r.to?.lat,47.5539912);assert.equal(r.to?.lon,21.6329084);assert.equal(r.ready,true);
});
test('fallback exhaustion preserves the trip and distinguishes ambiguity, outage and missing place',()=>{
 const base={from:'a',constraints:{},choices:[]};
 assert.match(clarification({...base,choices:[{field:'to',query:'x',unavailable:true}]},{}).en,/temporarily unavailable/);
 assert.match(clarification({...base,choices:[{field:'to',query:'x',candidates:[{label:'A',address:'street'}]}]},{}).en,/Possible matches/);
 assert.match(clarification({...base,choices:[{field:'to',query:'x',candidates:[]}]},{}).en,/reliable match/);
 assert.match(clarification({...base,choices:[{field:'to',query:'x',candidates:[],resolutionUnavailable:true}]},{}).en,/finish checking/);
});
test('malformed extraction gets at most one repair and no unbounded model loop',async()=>{
 let calls=0;const interpret=createInterpreter({pipeline:'legacy',env,searchPlaces:search,fetcher:async()=>{calls++;return {ok:true,json:async()=>({result:{response:'bad JSON'}})};}});
 await assert.rejects(interpret('A complex trip please',feed));assert.equal(calls,2);
});

test('Hungarian inflected shop descriptions keep the branch and discard ordinary sentence verbs',async()=>{
 const query='Vincellér utcai Aldiba menné';
 const r=await search(query),p=inferPlace(query,r.places.map(candidate));
 assert.equal(p?.label,'Aldi');assert.match(p.address,/Vincellér/);
});

test('an invalid semantic review cannot publish a draft with unchecked intermediate stops',async()=>{
 let calls=0;const interpret=createInterpreter({pipeline:'legacy',env,searchPlaces:search,fetcher:async()=>{
  calls++;return {ok:true,json:async()=>({result:{response:calls===1?{fromQuery:'Nagyállomás',fromEvidence:'From Nagyállomás',toQuery:'Egyetem',visits:[{query:'Egyetem',stayMinutes:0}]}:{unexpected:true}}})};
 }});
 const r=await interpret('From Nagyállomás to Egyetem, not an intermediate visit',feed);
 assert.equal(r.ready,false);assert.equal(r.reviewUnavailable,true);assert.equal(r.clarification.field,'requirements');assert.equal(calls,2);
});
test('long candidate names and addresses keep follow-up context within its validated size limit',()=>{
 const q=clarification({choices:[{field:'to',query:'q'.repeat(120),candidates:Array.from({length:3},()=>({label:'n'.repeat(255),address:'a'.repeat(400)}))}]},{});
 assert.ok(q.en.length<=600);assert.ok(q.hu.length<=600);
});
