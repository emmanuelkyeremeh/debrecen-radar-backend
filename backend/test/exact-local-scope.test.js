import test from 'node:test';import assert from 'node:assert/strict';import {createInterpreter} from '../server/ai.js';import {createPlaceSearch} from '../server/places.js';
test('exact factual local places do not require a separate model geography call',async()=>{
 let stages=[];const c={journeyRequests:[],places:[{role:'from',query:'Campus Hotel',quote:'Campus Hotel',stayMinutes:0,precision:'exact'},{role:'to',query:'Forum',quote:'Forum',stayMinutes:0}],rides:[],modes:[],rules:[],clear:[],reset:false};
 const interpret=createInterpreter({env:{AI_PROVIDER:'nvidia',NVIDIA_API_KEY:'test'},placeDiscovery:async()=>[],searchPlaces:createPlaceSearch({remoteEnabled:false,semanticSearch:async()=>[]}),fetcher:async(_,init)=>{stages.push(JSON.parse(init.body).response_format.json_schema.name);return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(c)}}]})};}});
 const result=await interpret('From Campus Hotel to Forum',{stops:[],routes:[]});assert.equal(result.ready,true);assert.equal(result.to.id,'osm:way/135802973');assert.deepEqual(stages,['trip_checklist']);
});
