import test from 'node:test';import assert from 'node:assert/strict';
import {resolvePlacesWithTools} from '../server/place-agent.js';
const campus={id:'osm:campus',label:'Ótemető utcai Campus',aliases:['Engineering campus'],kind:'university',value:{lat:47.537,lon:21.641}};
const call=(name,args)=>({message:{role:'assistant',content:null,tool_calls:[{id:'call',type:'function',function:{name,arguments:JSON.stringify(args)}}]}});
test('tool resolver searches a new wording and selects only a returned factual ID',async()=>{
 const entry={field:'to',query:'engineering campus on Otemeto',candidates:[]};let calls=0;
 const result=await resolvePlacesWithTools([entry],{text:'my trip',intent:{},discover:async query=>{assert.equal(query,'Otemeto campus');return [campus];},request:async({messages})=>{calls++;if(calls===1)return call('search_places',{queries:[{field:'to',query:'Otemeto campus'}]});assert.equal(messages.at(-1).role,'tool');return call('resolve_places',{decisions:[{field:'to',status:'selected',candidate_id:campus.id}]});}});
 assert.equal(result.unavailable,undefined);assert.equal(entry.selected,campus);assert.equal(calls,2);
});
test('invented IDs, lost brand qualifiers, premature missing claims and exhausted budgets fail safely',async()=>{
 for(const mode of ['invented','wrong-brand','premature','budget']){
 const entry={field:'to',query:'Tesco',candidates:[]};let calls=0;
 const result=await resolvePlacesWithTools([entry],{text:'trip',intent:{},maxTurns:2,discover:async()=>[campus],request:async()=>{calls++;if(mode==='premature')return call('resolve_places',{decisions:[{field:'to',status:'missing',candidate_id:null}]});if(calls===1||mode==='budget')return call('search_places',{queries:[{field:'to',query:'Otemeto campus'}]});return call('resolve_places',{decisions:[{field:'to',status:'selected',candidate_id:mode==='invented'?'fake':campus.id}]});}});
 assert.equal(result.unverified,true,mode);assert.equal(entry.selected,undefined,mode);assert.equal(entry.status,'unverified_identity',mode);assert.ok(calls<=2);
 }
});
test('redundant searches for resolved fields do not discard useful lookup results',async()=>{
 const entries=[{field:'from',query:'Campus Hotel',candidates:[campus],selected:campus},{field:'to',query:'Otemeto campus',candidates:[]}];let calls=0;
 const result=await resolvePlacesWithTools(entries,{text:'trip',intent:{},discover:async()=>[campus],request:async()=>{calls++;return calls===1?call('search_places',{queries:[{field:'from',query:'Campus Hotel'},{field:'to',query:'Otemeto campus'}]}):call('resolve_places',{decisions:[{field:'to',status:'selected',candidate_id:campus.id}]});}});assert.equal(result.unavailable,undefined);assert.equal(entries[1].selected.id,campus.id);
});
test('a recoverable invented ID gets tool feedback and can be corrected',async()=>{
 const entry={field:'to',query:'Otemeto campus',candidates:[campus]};let calls=0;
 const result=await resolvePlacesWithTools([entry],{text:'trip',intent:{},discover:async()=>[],request:async({messages})=>{calls++;if(calls===2)assert.match(messages.at(-1).content,/not supported/);return call('resolve_places',{decisions:[{field:'to',status:'selected',candidate_id:calls===1?'invented':campus.id}]});}});assert.equal(result.unavailable,undefined);assert.equal(entry.selected.id,campus.id);assert.equal(calls,2);
});
