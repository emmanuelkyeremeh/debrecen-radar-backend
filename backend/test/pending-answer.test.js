import test from 'node:test';import assert from 'node:assert/strict';
import {recoverPendingAnswer} from '../server/pending-answer.js';
const response=c=>async()=>({result:{response:c}});
for(const name of ['Forum','Campus Hotel','Nagyallomas','Imaginary Unicorn Museum'])test('short polite pending answer remains source-backed: '+name,async()=>{
 const patch=await recoverPendingAnswer(name+' please',{pending:'to',previous:{fromQuery:'Campus Hotel'}},response({action:'place',query:name,quote:name,precision:'unknown'}));assert.equal(patch.toQuery,name);assert.equal(patch.fromQuery,undefined);
});
test('refusal is not a fabricated position or an outside-city claim',async()=>{assert.deepEqual(await recoverPendingAnswer("I won't share my location",{pending:'from'},response({action:'no_place',query:null,quote:null,precision:'unknown'})),{});});
test('focused recovery rejects invented name words not in the reply or prior context',async()=>{await assert.rejects(recoverPendingAnswer('The one nearby',{pending:'to',previous:{toQuery:'Lidl'}},response({action:'place',query:'Lidl Moon street',quote:'The one nearby',precision:'unknown'})),/copied|wording/);});
test('branch refinement can use only the previous place plus new supplied qualifier',async()=>{const p=await recoverPendingAnswer('The one on Faraktar street',{pending:'to',previous:{toQuery:'Lidl'}},response({action:'place',query:'Lidl Faraktar street',quote:'The one on Faraktar street',precision:'unknown'}));assert.equal(p.toQuery,'Lidl Faraktar street');});
test('nearby answer never becomes an exact origin',async()=>{const p=await recoverPendingAnswer('somewhere near Campus Hotel',{pending:'from'},response({action:'place',query:'Campus Hotel',quote:'somewhere near Campus Hotel',precision:'nearby'}));assert.equal(p.originApproximate,true);});
test('real interpreter recovers a polite answer omitted by the broad extraction',async()=>{
 const {createInterpreter}=await import('../server/ai.js');const stages=[];
 const interpret=createInterpreter({env:{AI_PROVIDER:'nvidia',NVIDIA_API_KEY:'test'},searchPlaces:async()=>({places:[]}),fetcher:async(_,init)=>{
  const stage=JSON.parse(init.body).response_format.json_schema.name;stages.push(stage);
  const c=stage==='pending_place_answer'?{action:'place',query:'Forum',quote:'Forum',precision:'unknown'}:{journeyRequests:[],places:{origin:null,destination:null,visits:[],visitOperation:'unchanged',transfer:null},rides:[],modes:[],rules:[],clear:[],reset:false};
  return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(c)}}]})};
 }});
 const result=await interpret('Forum please',{stops:[{id:'hotel',name:'Campus Hotel'},{id:'forum',name:'Forum'}],routes:[]},{intent:{fromQuery:'Campus Hotel',fromEvidence:'Campus Hotel'},pending:'to',question:'Where would you like to go?'});
 assert.equal(result.ready,true);assert.equal(result.from,'hotel');assert.equal(result.to,'forum');assert.ok(stages.includes('pending_place_answer'));
});
