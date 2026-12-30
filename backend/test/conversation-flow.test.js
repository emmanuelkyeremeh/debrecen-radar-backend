import test from 'node:test';import assert from 'node:assert/strict';
import {assessPlaceScopes} from '../server/place-scope.js';
import {readChecklist} from '../server/trip-checklist.js';
import {groundPatch,clarification,exactPlaceAnswer} from '../server/conversation-state.js';
import {groundIntent} from '../server/intent-grounding.js';
const envelope=response=>({result:{response}});
const checklist=(role,query,quote)=>({places:[{role,query,quote,stayMinutes:0}],rides:[],modes:[],rules:[],clear:[],reset:false});
test('branch references combine only prior identity and current source words',()=>{
 const previous={toQuery:'Lidl'},text='The one on Faraktar street';
 const value=readChecklist(envelope(checklist('to','Lidl Faraktar street',text)),text,{previous,pending:'to'});
 assert.equal(value.toQuery,'Lidl Faraktar street');
 assert.equal(groundPatch(value,text,'to',groundIntent,{previous}).toQuery,value.toQuery);
 assert.throws(()=>readChecklist(envelope(checklist('to','Lidl Imaginary street',text)),text,{previous,pending:'to'}),/wording/);
 assert.throws(()=>readChecklist(envelope(checklist('to',text,text)),text,{previous,pending:'to'}),/reference/);
});
test('an answer with a walking constraint cannot silently replace the destination when origin is pending',()=>{
 const text='Campus Hotel, and walk under 800 metres',previous={toQuery:'Aldi Vinceller utca'};
 assert.throws(()=>readChecklist(envelope(checklist('to','Campus Hotel','Campus Hotel')),text,{previous,pending:'from'}),/ORIGIN/);
 assert.equal(readChecklist(envelope(checklist('from','Campus Hotel','Campus Hotel')),text,{previous,pending:'from'}).fromQuery,'Campus Hotel');
});
test('outside scope is source checked and cached by original query',async()=>{
 const cache=new Map(),entries=[{field:'from',query:'Nyiregyhaza'},{field:'to',query:'Forum'}];let calls=0;
 const request=async()=>{calls++;return envelope({places:[{...entries[0],scope:'outside',evidence:'Nyiregyhaza'},{...entries[1],scope:'local',evidence:'Forum'}]});};
 await assessPlaceScopes(entries,{request,cache});await assessPlaceScopes(entries,{request,cache});assert.equal(calls,1);assert.equal(entries[0].scope,'outside');
 await assert.rejects(assessPlaceScopes([{field:'to',query:'somewhere'}],{cache,request:async()=>envelope({places:[{field:'to',query:'somewhere',scope:'outside',evidence:'Budapest'}]})}),/evidence/);
});
test('outside-city questions state scope, keep the known endpoint and ask one local-leg question',()=>{
 const q=clarification({choices:[{field:'from',query:'Nyiregyhaza',status:'outside_area'}]},{toQuery:'Forum'});
 assert.equal(q.field,'from');assert.match(q.en,/outside the Debrecen/);assert.match(q.en,/Forum/);assert.equal((q.en.match(/\?/g)||[]).length,1);
 const missing=clarification({choices:[{field:'to',query:'Imaginary museum',status:'missing',candidates:[{label:'Deri museum'}]}]},{});
 assert.doesNotMatch(missing.en,/Deri|campus|branch/);
});

test('removing a linking preposition from a place query preserves source evidence',()=>{
 const value=readChecklist(envelope(checklist('to','Aldi Vinceller utca','the Aldi on Vinceller utca')),'Can you get me to the Aldi on Vinceller utca?');assert.equal(value.toQuery,'Aldi Vinceller utca');
 assert.throws(()=>readChecklist(envelope(checklist('to','Lidl Vinceller utca','the Aldi on Vinceller utca')),'Can you get me to the Aldi on Vinceller utca?'),/copied/);
});

 test('geographic scope wins over even an exact local stop-name collision',async()=>{
 const {createInterpreter}=await import('../server/ai.js');
 const c=checklist('from','Nyiregyhaza','From Nyiregyhaza');c.places.push({role:'to',query:'Forum',quote:'to Forum',stayMinutes:0});let searched=[];
 const interpret=createInterpreter({env:{AI_PROVIDER:'nvidia',NVIDIA_API_KEY:'test'},placeDiscovery:async()=>[],searchPlaces:async query=>{searched.push(query);return {places:[{id:'forum',name:'Forum',lat:47.53,lon:21.62}]};},fetcher:async(_,init)=>{const body=JSON.parse(init.body),stage=body.response_format.json_schema.name;const scopes=[{field:'from',query:'Nyiregyhaza',scope:'outside',evidence:'Nyiregyhaza'},{field:'to',query:'Forum',scope:'local',evidence:'Forum'}];const response=stage==='place_scope'?{places:scopes.filter(scope=>JSON.parse(body.messages.at(-1).content).some(q=>q.field===scope.field))}:c;return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(response)}}]})};}});
 const result=await interpret('From Nyiregyhaza to Forum',{stops:[{id:'wrong',name:'Nyiregyhaza'}],routes:[]});assert.equal(result.from,undefined);assert.equal(result.choices[0].status,'outside_area');assert.equal(result.clarification.field,'from');assert.ok(!searched.includes('Nyiregyhaza'));
 });

test('removing an article or stop descriptor does not make an unknown place a known answer',()=>{
 const feed={stops:[{name:'Nagyállomás'}]};
 for(const text of ['The one on Faraktar street','The engineering one on Otemeto street','the imaginary museum','bus stop at Imaginary Plaza'])assert.equal(exactPlaceAnswer(text,'to',feed),null,text);
 assert.deepEqual(exactPlaceAnswer('the railway station','to',feed),{toQuery:'the railway station'});
});

test('historical repeats of validated rules do not block a place-only correction',()=>{
 const c=checklist('to','Debrecen airport','Debrecen airport');c.rules=[{field:'maxWalk',value:800,quote:'walk under 800 metres',operation:'set'}];
 const value=readChecklist(envelope(c),'No sorry, Debrecen airport',{previous:{maxWalk:800}});assert.equal(value.maxWalk,undefined);assert.equal(value.toQuery,'Debrecen airport');
 c.rules[0].value=500;assert.throws(()=>readChecklist(envelope(c),'No sorry, Debrecen airport',{previous:{maxWalk:800}}),/evidence/);
});
test('an institution qualifier alone cannot establish the physical city of a conflicting campus',async()=>{
 const entry={field:'to',query:'River campus of the University of Elsewhere'},cache=new Map();
 await assessPlaceScopes([entry],{cache,request:async()=>envelope({places:[{...entry,scope:'outside',evidence:'University of Elsewhere'}]})});assert.equal(entry.scope,'unknown');
});

test('place tools receive prior physical context when the latest reply names only the corrected institution',async()=>{
 const {resolvePlacesWithTools}=await import('../server/place-agent.js');const place={id:'campus',label:'Otemeto campus',aliases:['Unideb'],value:{lat:47.53,lon:21.64}};const entry={field:'to',query:'Unideb',candidates:[place]};
 await resolvePlacesWithTools([entry],{text:'Unideb, same campus',intent:{toQuery:'Unideb'},previous:{toQuery:'Otemeto campus of University of Szeged'},pending:'to',question:'Which campus?',history:[{role:'user',text:'Otemeto campus'}],discover:async()=>[],request:async({messages})=>{const task=JSON.parse(messages[1].content);assert.equal(task.previousTrip.toQuery,'Otemeto campus of University of Szeged');assert.equal(task.pendingField,'to');assert.equal(task.recentConversation[0].text,'Otemeto campus');return {message:{role:'assistant',content:null,tool_calls:[{id:'choice',function:{name:'resolve_places',arguments:JSON.stringify({decisions:[{field:'to',status:'selected',candidate_id:'campus'}]})}}]}};}});assert.equal(entry.selected.id,'campus');
});
