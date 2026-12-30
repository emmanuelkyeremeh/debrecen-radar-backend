import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlaceSearch} from '../server/places.js';
import {resolvePlace} from '../server/ai.js';
import {inferPlace} from '../server/place-inference.js';
const search=createPlaceSearch({remoteEnabled:false,semanticSearch:async()=>[]});
const feed={stops:[{id:'segner',name:'Debrecen, Segner tér'}]};
for(const query of ['tesco near segner ter','tesco near snegner ter','Tesco next to Segner square','the Tesco close to Segner tér','tesco by segner ter','Segner tér mellett lévő Tesco'])test(`resolves entity plus nearby landmark: ${query}`,async()=>{
 const candidates=await resolvePlace(query,feed,search);const selected=inferPlace(query,candidates);
 assert.equal(selected?.label,'Tesco Extra');assert.match(selected.value.address,/Kishegyesi/);assert.notEqual(selected.value,'segner');assert.ok(selected.value.lat>47.53);
});
test('nearby queries preserve the requested brand and reject missing anchors',async()=>{
 for(const query of ['Imaginaryshop near Segner tér','Tesco near imaginarylandmark'])assert.equal((await search(query)).places.length,0);
 const candidates=await resolvePlace('Tesco near Segner tér',feed,search);assert.ok(candidates.every(c=>/tesco/i.test(c.label)));
});
test('semantic score cannot turn a nearby landmark into the requested shop',async()=>{
 const candidates=await resolvePlace('tesco near snegner ter',feed,async()=>({places:[{id:'wrong',name:'Segner tér',kind:'place',lat:47.529,lon:21.613,semanticScore:.95}]}));assert.equal(candidates.length,0);
});
import {explicitCityTour,extractChecklist} from '../server/trip-checklist.js';
for(const text of ['I want to take a tour of debrecen before i get there','Take me on a city tour','I would like some sightseeing before Tesco'])test(`positive tour request is preserved: ${text}`,()=>assert.equal(explicitCityTour(text),true));
for(const text of ["I don't want to take a tour of debrecen before I get there",'No city tour please','Avoid sightseeing trips','A detour is okay if necessary','I want Tesco, not a city tour'])test(`does not invent a tour: ${text}`,()=>assert.equal(explicitCityTour(text),false));
test('an omitted explicit tour survives model extraction and independent audit',async()=>{
 const result=await extractChecklist({text:'I want to take a tour of debrecen before i get there',feed:{},readIntent:data=>data.result.response,today:'2026-12-26',previous:{},request:async()=>({result:{response:{places:[],rides:[],modes:[],rules:[],clear:[],reset:false}}})});assert.equal(result.patch.objective,'longest');
});
