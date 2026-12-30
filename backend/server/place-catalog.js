import {enrichOrganization} from './place-organizations.js';
import {readFileSync} from 'node:fs';
import {rankPlaces,validPlace,placeText,navigablePlace} from './place-text.js';
let bundled;try{bundled=JSON.parse(readFileSync(new URL('../data/places/debrecen.json',import.meta.url),'utf8'));}catch{bundled={places:[],meta:{unavailable:true}};}
export const catalogMeta=bundled.meta;
export const catalogRecords=(bundled.places||[]).filter(validPlace);
export function createPlaceCatalog(places=bundled.places){
 const records=places.filter(validPlace);
 // The city snapshot is compact: normalized records stay in process and need
 // no cloud database, embedding API or per-search provider request.
 const prepared=records.map(p=>enrichOrganization({...p,aliases:p.aliases||[]}));
 return query=>{
  const ranked=rankPlaces(query,prepared.filter(p=>navigablePlace(query,p))).filter(r=>r.covered||r.score>=25&&r.nameCoverage.some(s=>s>=.78));
  const seen=new Set(),out=[];
  for(const {candidate:p} of ranked){
   const road=['residential','tertiary','secondary','primary','unclassified','living_street','pedestrian','service','footway'].includes(p.kind);
   const key=road?'street:'+placeText(p.name):p.id;
   if(seen.has(key))continue;seen.add(key);out.push(p);if(out.length>=12)break;
  }
  return out;
 };
}
export const searchCatalog=createPlaceCatalog();
