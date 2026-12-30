import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {aiConfiguration,createInterpreter} from '../server/ai.js';
const feed={stops:[{id:'a',name:'Debrecen, Egyetem sugárút'},{id:'b',name:'Debrecen, Vincellér utca'}],routes:[]};
const blank=()=>({places:[],rides:[],modes:[],rules:[],clear:[],reset:false});
test('Gemini selection is explicit and reports the actual configured model',()=>{
 assert.deepEqual(aiConfiguration({AI_PROVIDER:'gemini',GEMINI_API_KEY:'test'}),{provider:'gemini',model:'gemini-4-hydrogen',configured:true});
 assert.equal(aiConfiguration({AI_PROVIDER:'gemini'}).configured,false);assert.equal(aiConfiguration({AI_PROVIDER:'gemini',GEMINI_API_KEY:'test',GEMINI_MODEL:'unknown'}).configured,false);
});
test('Gemini scheduled -> now -> scheduled dialogue retains endpoints and exposes departure mode to UI',async t=>{
 const directory=mkdtempSync(join(tmpdir(),'gemini-dialogue-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));let phase=0;const stages=[];
 const env={AI_PROVIDER:'gemini',GEMINI_API_KEY:'test',GEMINI_RATE_DIRECTORY:directory,GEMINI_REQUESTS_PER_MINUTE:'60000',GEMINI_INPUT_TOKENS_PER_MINUTE:'1000000'};
 const interpret=createInterpreter({env,searchPlaces:async()=>({places:[]}),fetcher:async(url,options)=>{
  const body=JSON.parse(options.body),stage=body.response_format.json_schema.name;stages.push(stage);const response=blank();
  if(phase===0){response.places=[{role:'from',query:'egyetem sugarut',quote:'I am currently at egyetem sugarut',precision:'exact',stayMinutes:0},{role:'to',query:'vinceller utca',quote:'vinceller utca',stayMinutes:0}];response.rules=[{field:'departureTime',value:'19:00',quote:'at 7pm',operation:'set'}];}
  else if(phase===1)response.rules=[{field:'departNow',value:true,quote:'leave right now',operation:'set'}];
  else response.rules=[{field:'departureTime',value:'20:00',quote:'leave at 8pm',operation:'set'}];
  return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(response)}}]})};
 }});
 let result=await interpret('I want to go to vinceller utca later tonight at 7pm. I am currently at egyetem sugarut',feed);assert.equal(result.ready,true);assert.equal(result.time,'19:00');
 const context=()=>({intent:result.conversation.intent});phase=1;result=await interpret('what if I want to leave right now?',feed,context());assert.equal(result.ready,true);assert.equal(result.departNow,true);assert.equal(result.time,undefined);assert.equal(result.date,undefined);assert.equal(result.from,'a');assert.equal(result.to,'b');
 phase=2;result=await interpret('Actually leave at 8pm instead',feed,context());assert.equal(result.ready,true);assert.equal(result.departNow,false);assert.equal(result.time,'20:00');assert.equal(result.from,'a');assert.equal(result.to,'b');assert.ok(stages.includes('trip_checklist'));assert.ok(stages.every(s=>['trip_checklist','trip_checklist_audit'].includes(s)));
});
