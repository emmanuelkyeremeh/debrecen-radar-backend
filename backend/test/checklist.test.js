import test from 'node:test';import assert from 'node:assert/strict';
import {readChecklist,extractChecklist,checklistNeedsAudit} from '../server/trip-checklist.js';
import {createInterpreter,readIntent} from '../server/ai.js';
const feed={stops:[{id:'a',name:'Debrecen, Nagyállomás'},{id:'b',name:'Debrecen, Egyetem'},{id:'c',name:'Debrecen, Segner tér'}],routes:[{name:'1'},{name:'22'}]};
const blank=()=>({places:[],rides:[],modes:[],rules:[],clear:[],reset:false});
const envelope=c=>({result:{response:c}});
test('checklist compiles numbered rides and refuses invented evidence',()=>{
 const c=blank();c.rides=[{mode:'tram',comparison:'atLeast',count:1,quote:'at least one tram'}];
 const p=readIntent(envelope(readChecklist(envelope(c),'Take at least one tram')),feed);assert.equal(p.minTramRides,1);assert.equal(p.maxTramRides,undefined);
 assert.throws(()=>readChecklist(envelope(c),'Just a bus please'),/evidence/);
});
test('soft preference clauses cannot compile into hard transfer or walking caps',()=>{
 const c=blank();c.rules=[{field:'maxTransfers',value:0,quote:'No changes if possible'},{field:'maxWalk',value:500,quote:'Ideally walk under 500 m'}];
 const p=readChecklist(envelope(c),'No changes if possible. Ideally walk under 500 m.');assert.equal(p.maxTransfers,undefined);assert.equal(p.objective,'fewestTransfers');assert.equal(p.maxWalk,undefined);assert.equal(p.preferLessWalking,true);
});
test('an exclusive mode and conflicting ride both survive to clarification',async()=>{
 const c=blank();c.places=[{role:'from',query:'Nagyállomás',quote:'from Nagyállomás',stayMinutes:0},{role:'to',query:'Egyetem',quote:'to Egyetem',stayMinutes:0}];c.modes=[{relation:'only',values:['tram'],quote:'Trams only'}];c.rides=[{mode:'bus',comparison:'atLeast',count:1,quote:'at least one bus'}];
 const interpret=createInterpreter({env:{CLOUDFLARE_ACCOUNT_ID:'test',CLOUDFLARE_WORKERS_AI_TOKEN:'test'},searchPlaces:async()=>({places:[]}),fetcher:async(_,init)=>({ok:true,json:async()=>envelope(JSON.parse(init.body).response_format.json_schema.name==='transport_check'?{rides:c.rides,modes:c.modes}:c)})});
 const d=await interpret('Trams only from Nagyállomás to Egyetem, but at least one bus',feed);assert.equal(d.clarification.field,'requirements');assert.deepEqual(d.constraints.allowedModes,['tram']);assert.equal(d.constraints.minBusRides,1);
});
test('source-side audit catches risks even when extraction omitted every requirement',()=>{
 for(const t of ["Don't take me to that branch",'At least one tram','Only buses','Ideally no changes'])assert.equal(checklistNeedsAudit(t,{}),true);
});
test('focused audit re-reads the original prompt and can recover an omitted tram',async()=>{
 const c=blank(),fixed=blank();fixed.rides=[{mode:'tram',comparison:'atLeast',count:1,quote:'at least one tram'}];let calls=0;
 const {patch}=await extractChecklist({request:async options=>{calls++;assert.equal(options.text,'at least one tram');return envelope(options.name==='transport_check'?{rides:fixed.rides,modes:fixed.modes}:c);},text:'at least one tram',feed,readIntent,today:'2026-12-28',previous:{}});
 assert.equal(calls,3);assert.equal(patch.minTramRides,1);
});
test('production default uses checklist and caches audited interpretation',async()=>{
 const c=blank();c.places=[{role:'from',query:'Nagyállomás',quote:'From Nagyállomás',stayMinutes:0},{role:'to',query:'Egyetem',quote:'to Egyetem',stayMinutes:0}];let calls=0;
 const interpret=createInterpreter({env:{CLOUDFLARE_ACCOUNT_ID:'test',CLOUDFLARE_WORKERS_AI_TOKEN:'test'},searchPlaces:async()=>({places:[]}),fetcher:async(_,init)=>{calls++;assert.equal(JSON.parse(init.body).response_format.json_schema.name,'trip_checklist');return {ok:true,json:async()=>envelope(c)};}});
 const a=await interpret('From Nagyállomás to Egyetem',feed),b=await interpret('From Nagyállomás to Egyetem',feed);assert.equal(a.ready,true);assert.equal(b.to,'b');assert.equal(calls,1);
});
test('quota failure is not retried as a language-format repair',async()=>{
 let calls=0;const interpret=createInterpreter({env:{CLOUDFLARE_ACCOUNT_ID:'test',CLOUDFLARE_WORKERS_AI_TOKEN:'test'},searchPlaces:async()=>({places:[]}),fetcher:async()=>{calls++;return {ok:false,status:429};}});
 await assert.rejects(interpret('A complex trip please',feed),/limit/);assert.equal(calls,1);
});

test('a requested ride cannot become optional without soft wording in its evidence',()=>{
 const c=blank();c.modes=[{relation:'prefer',values:['trolleybus'],quote:'I want a troli ride'}];
 const p=readChecklist(envelope(c),'I want a troli ride');assert.deepEqual(p.requiredModes,['trolleybus']);assert.equal(p.preferredModes,undefined);
 c.modes[0].quote='I would prefer a troli ride';const soft=readChecklist(envelope(c),'I would prefer a troli ride');assert.deepEqual(soft.preferredModes,['trolleybus']);assert.equal(soft.requiredModes,undefined);
});
