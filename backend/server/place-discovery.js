import {searchCatalog} from './place-catalog.js';
import {searchLandmarks} from './landmarks.js';
import {rankPlaces,navigablePlace,validPlace} from './place-text.js';
// Discovery returns ranked factual candidates, not a yes/no identity verdict.
// This lets the model compare evidence and try a shorter or translated query.
export function createPlaceDiscovery({catalog=searchCatalog}={}){
 return async query=>{
  if(typeof query!=='string'||query.trim().length<3||query.length>120)return [];
  const points=[...searchLandmarks(query),...catalog(query)].filter(p=>validPlace(p)&&navigablePlace(query,p));
  return [...new Map(rankPlaces(query,points).map(({candidate:p})=>[p.id||p.name+'|'+p.lat+'|'+p.lon,p])).values()].slice(0,10).map(p=>({id:p.id||'place:'+p.lat+':'+p.lon,label:p.name,address:p.address,aliases:p.aliases||[],kind:p.kind,organizationIds:p.organizationIds||[],organizationSources:p.organizationSources||[],source:p.source,value:{id:p.id||'place:'+p.lat+':'+p.lon,name:p.name,address:p.address,lat:p.lat,lon:p.lon}}));
 };
}
