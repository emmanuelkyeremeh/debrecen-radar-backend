import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPlaceSearch} from '../server/places.js';
test('place search restricts results to Debrecen and caches repeated queries',async()=>{
 let calls=0;const search=createPlaceSearch({catalog:()=>[],fetcher:async url=>{calls++;assert.equal(url.searchParams.get('bbox'),'21.48,47.43,21.79,47.66');return {ok:true,json:async()=>({features:[{geometry:{type:'Point',coordinates:[21.62,47.53]},properties:{name:'Library',street:'Piac utca',city:'Debrecen'}},{geometry:{type:'Point',coordinates:[19,47.5]},properties:{name:'Elsewhere'}}]})};}});
 assert.equal((await search('library')).places.length,1);assert.equal((await search('library')).places[0].address,'Piac utca, Debrecen');assert.equal(calls,1);assert.deepEqual(await search('a'),{places:[]});
});

test('supported main-campus aliases and hotel resolve offline to distinct physical places',async()=>{
 const search=createPlaceSearch({fetcher:()=>{throw new Error('must not need a geocoder');}});
 for(const query of ['University of Debrecen main campus','Debreceni Egyetem','Egyetem téri campus']){
  const {places}=await search(query);assert.equal(places.length,1);assert.equal(places[0].address,'Egyetem tér 1, 4032 Debrecen');assert.ok(places[0].lat>47.553);
 }
 const hotel=(await search('Campus Hotel')).places[0];assert.equal(hotel.address,'Kassai út 26, 4028 Debrecen');assert.ok(hotel.lon>21.64);
});
test('specific campuses retain their qualifier and are retrieved from the real local catalogue',async()=>{
 const search=createPlaceSearch({fetcher:()=>{throw Error('must stay local');}});
 const places=(await search('Debreceni Egyetem Kassai campus')).places;
 assert.equal(places[0].name,'Kassai úti Campus');assert.match(places[0].address,/Kassai/);assert.ok(!places.some(p=>p.exactAlias&&p.name.includes('Main building')));
});
