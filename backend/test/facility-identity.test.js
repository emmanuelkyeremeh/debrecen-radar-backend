import test from 'node:test';import assert from 'node:assert/strict';
import {matchesPlaceIdentity,placeText} from '../server/place-text.js';
import {createPlaceSearch} from '../server/places.js';
import {resolvePlace} from '../server/ai.js';
import {inferPlace} from '../server/place-inference.js';
const food={id:'food',name:'Food Factory',kind:'restaurant',address:'Darabos utca 12',lat:47.53,lon:21.63};
const road={id:'road',name:'BMW körút',kind:'unclassified',address:'Debrecen',lat:47.57,lon:21.52};
const site={id:'site',name:'BMW Manufacturing Hungary Kft.',aliases:['BMW'],kind:'industrial',address:'BMW körút 1',lat:47.57,lon:21.52};
test('factory synonyms work generally without turning a matching generic word into company identity',()=>{
 assert.equal(placeText('factory'),placeText('plant'));assert.equal(placeText('gyár'),placeText('industrial'));
 assert.equal(matchesPlaceIdentity('BMW factory',food),false);assert.equal(matchesPlaceIdentity('Food Factory',food),true);assert.equal(matchesPlaceIdentity('BMW factory',road),false);assert.equal(matchesPlaceIdentity('BMW factory',site),true);
 assert.equal(matchesPlaceIdentity('TEVA factory',site),false);
});
test('unrelated category matches cannot enter the clarification candidate list',async()=>{
 const candidates=await resolvePlace('ACME factory',{stops:[]},async()=>({places:[food,{...road,name:'ACME road'}]}));
 assert.deepEqual(candidates,[]);
});
test('the reported BMW destination uses official arrival coordinates rather than a road or communication-centre centroid',async()=>{
 const search=createPlaceSearch({remoteEnabled:false,fetcher:()=>{throw Error('offline');}});
 for(const q of ['BMW factory','BMW plant','BMW gyár','BMW Group Plant Debrecen']){
  const r=await search(q),p=r.places[0];assert.equal(p.id,'official:bmw-debrecen-arrival',q);assert.equal(p.name,'BMW Group Plant Debrecen');assert.equal(p.position,'published-arrival-point');assert.match(p.sourceUrl,/bmwgroup-werke/);assert.equal(p.lat,47.5686875);assert.equal(p.lon,21.5253125);
  const c=await resolvePlace(q,{stops:[]},search);assert.equal(inferPlace(q,c).value.name,p.name);
 }
});
test('remote or local weak factory matches cannot be advertised as plausible choices',async()=>{
 const search=createPlaceSearch({catalog:()=>[food,road],fetcher:async()=>({ok:true,json:async()=>({features:[{geometry:{type:'Point',coordinates:[21.63,47.53]},properties:{name:'Food Factory',city:'Debrecen',osm_value:'restaurant'}}]})})});
 const r=await search('DifferentCompany factory');assert.deepEqual(r.places,[]);
});
