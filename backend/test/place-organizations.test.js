import test from 'node:test';import assert from 'node:assert/strict';
import {createPlaceSearch} from '../server/places.js';import {resolvePlace} from '../server/ai.js';import {inferPlace} from '../server/place-inference.js';import {createPlaceCatalog} from '../server/place-catalog.js';
const search=createPlaceSearch({remoteEnabled:false,semanticSearch:async()=>[]});
const groups=[
 ['osm:way/243788375',['otemeto campus of unideb','Unideb Ótemető campus','Ótemető street campus of the University of Debrecen','engineering campus of unideb','Uni Deb Otemeto campus','Debreceni Egyetem Ótemető utcai campus']],
 ['osm:relation/3295998',['Kassai campus of unideb','UniDeb Kassai street campus','Kassai úti campus of University of Debrecen']],
 ['osm:relation/3783763',['Unideb main campus','University of Debrecen Egyetem square campus']]
];
for(const [id,queries] of groups)for(const query of queries)test('organization-qualified campus: '+query,async()=>{
 const candidates=await resolvePlace(query,{stops:[]},search);const result=inferPlace(query,candidates);assert.equal(result?.id,id);assert.ok(result.value.lat);assert.ok(result.value.lon);
});
test('parent organization names do not erase campus or institution qualifiers',async()=>{
 for(const query of ['Otemeto campus of imaginary university','Kassai campus of Szeged University','Böszörményi campus of unideb']){
  const result=inferPlace(query,await resolvePlace(query,{stops:[]},search));assert.notEqual(result?.id,'osm:way/243788375',query);assert.notEqual(result?.id,'osm:relation/3295998',query);
 }
});
test('bare organization abbreviation remains ambiguous across its distinct campuses',async()=>assert.equal(inferPlace('Unideb',await resolvePlace('Unideb',{stops:[]},search)),null));
test('relationships retain source provenance and original factual coordinates',()=>{
 const search=createPlaceCatalog([{id:'osm:way/243788375',name:'Ótemető utcai Campus',kind:'university',lat:47.537,lon:21.641}]);const result=search('Unideb Ótemető campus')[0];assert.equal(result.lat,47.537);assert.equal(result.lon,21.641);assert.deepEqual(result.organizationIds,['university-of-debrecen']);assert.ok(result.organizationSources.every(url=>url.includes('unideb.hu')));
});
