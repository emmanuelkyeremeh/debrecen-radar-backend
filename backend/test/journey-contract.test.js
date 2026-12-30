import test from 'node:test';import assert from 'node:assert/strict';
import {checklistSchema,readChecklist,extractChecklist} from '../server/trip-checklist.js';
const envelope=response=>({result:{response}});
const place=(query,quote=query)=>({query,quote,stayMinutes:0});
const blank=places=>({places,rides:[],modes:[],rules:[],clear:[],reset:false});
test('generated journey structure has singular endpoints and an ordered visit list',()=>{
 assert.equal(checklistSchema.properties.places.type,'object');assert.ok(checklistSchema.properties.places.properties.destination);assert.equal(checklistSchema.properties.places.properties.visits.maxItems,3);
 const text='From Campus Hotel visit Fórum then Egyetem and end at Nagyállomás';
 const r=readChecklist(envelope(blank({origin:place('Campus Hotel'),destination:place('Nagyállomás'),visits:[place('Fórum'),place('Egyetem')],transfer:null})),text);assert.equal(r.fromQuery,'Campus Hotel');assert.equal(r.toQuery,'Nagyállomás');assert.deepEqual(r.visits.map(v=>v.query),['Fórum','Egyetem']);
});
test('legacy repeated destinations become stops instead of an internal error',()=>{
 const text='From Alpha visit Beta then Gamma and Delta';const r=readChecklist(envelope(blank([{...place('Alpha'),role:'from'},{...place('Beta'),role:'to'},{...place('Gamma'),role:'to'},{...place('Delta'),role:'to'}])),text);assert.equal(r.toQuery,'Delta');assert.deepEqual(r.visits.map(v=>v.query),['Beta','Gamma']);
});
test('mixed transport requests still receive the full itinerary audit',async()=>{
 const stages=[];const text='From Alpha via Beta to Gamma with at least one tram';
 const checklist=blank({origin:place('Alpha'),destination:place('Gamma'),visits:[place('Beta')],transfer:null});
 const r=await extractChecklist({text,previous:{},feed:{},readIntent:data=>data.result.response,request:async options=>{stages.push(options.name);return envelope(options.name==='transport_check'?{rides:[],modes:[]}:checklist);}});assert.deepEqual(stages,['trip_checklist','transport_check','trip_checklist_audit']);assert.equal(r.patch.visits[0].query,'Beta');
});
test('exhausted extraction validation produces a typed incomplete result, never a raw parser error',async()=>{
 const r=await extractChecklist({text:'My trip please',previous:{},feed:{},readIntent:data=>data.result.response,request:async()=>envelope({invalid:true})});assert.equal(r.reviewUnavailable,true);assert.deepEqual(r.patch,{});
});
test('removing a line requirement never bans that line and preserves other requested lines',()=>{
 const c=blank({origin:null,destination:null,visits:[],transfer:null});c.rules=[{field:'requiredLine',value:'1',quote:'I do not need line 1 anymore',operation:'remove'}];
 const patch=readChecklist(envelope(c),'I do not need line 1 anymore',{previous:{requiredLine:'1',requiredLines:['1','2']}});assert.deepEqual(patch.requiredLines,['2']);assert.ok(patch.clearFields.includes('requiredLine'));assert.equal(patch.excludedLines,undefined);
});
test('typed rule validation rejects invalid unsupported values independently of provider schemas',()=>{
 for(const value of [true,'city tour']){const c=blank({origin:null,destination:null,visits:[],transfer:null});c.rules=[{field:'unsupported',value,quote:'no city tour',operation:'set'}];assert.throws(()=>readChecklist(envelope(c),'no city tour'),/typed rule/);}
});
test('contextual place references may reuse a previously stated name but cannot invent one',()=>{
 const c=blank({origin:null,destination:place('Fórum','the earlier destination'),visits:[],transfer:null});const history=[{role:'user',text:'Campus Hotel to Fórum'}];assert.equal(readChecklist(envelope(c),'the earlier destination',{history}).toQuery,'Fórum');assert.throws(()=>readChecklist(envelope(c),'the earlier destination',{history:[]}),/copied/);
});
test('visit patches append and remove without dropping untouched stops',()=>{
 const previous={toQuery:'Egyetem',visits:[{query:'Nagytemplom',stayMinutes:5}]};let c=blank({origin:null,destination:null,visits:[place('Fórum')],visitOperation:'append',transfer:null});
 let patch=readChecklist(envelope(c),'Also visit Fórum',{previous});assert.deepEqual(patch.visits.map(v=>v.query),['Nagytemplom','Fórum']);
 c=blank({origin:null,destination:null,visits:[place('Nagytemplom','skip the first stop')],visitOperation:'remove',transfer:null});patch=readChecklist(envelope(c),'skip the first stop',{previous});assert.deepEqual(patch.visits,[]);
});
test('inherited stop evidence remains valid when an audit repeats a prior visit',()=>{
 const c=blank({origin:null,destination:null,visits:[place('Nagytemplom'),place('Fórum','Also stop at Fórum on the way')],visitOperation:'append',transfer:null});
 const r=readChecklist(envelope(c),'Also stop at Fórum on the way',{previous:{toQuery:'Egyetem',visits:[{query:'Nagytemplom',stayMinutes:5}]}});assert.deepEqual(r.visits.map(v=>v.query),['Nagytemplom','Fórum']);assert.equal(r.visits[0].stayMinutes,5);
});
test('ordinal reference excerpts may omit a modifier without inventing evidence',()=>{
 const c=blank({origin:null,destination:null,visits:[place('Nagytemplom','skip the first stop')],visitOperation:'remove',transfer:null});
 const r=readChecklist(envelope(c),'Skip the first intermediate stop',{previous:{toQuery:'Egyetem',visits:[{query:'Nagytemplom',stayMinutes:5},{query:'Fórum',stayMinutes:0}]}});assert.deepEqual(r.visits.map(v=>v.query),['Fórum']);
});
import {createPlaceCatalog} from '../server/place-catalog.js';
test('business-name lookup does not confuse utility infrastructure with customer destinations',()=>{
 const points=[{id:'mast',name:'Example Telecom',kind:'mast',lat:47.53,lon:21.63},{id:'shop',name:'Example Telecom',kind:'mobile_phone',lat:47.531,lon:21.631,address:'Example Street 1'}];const search=createPlaceCatalog(points);assert.deepEqual(search('Example Telecom').map(p=>p.id),['shop']);assert.ok(search('Example Telecom mast').some(p=>p.id==='mast'));
});
test('a branch reference can reuse the factual name and address from a clarification',()=>{
 const c=blank({origin:null,destination:place('Telekom Piac utca','the one on Piac'),visits:[],visitOperation:'unchanged',transfer:null});
 const r=readChecklist(envelope(c),'the one on Piac',{question:'Which branch: Telekom (Piac utca, 26) or Telekom (Debrecen)?'});assert.equal(r.toQuery,'Telekom Piac utca');
});
