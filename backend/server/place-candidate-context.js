import {matchesPlaceIdentity} from './place-text.js';
import {distance} from './router.js';
// A nearby venue cluster is an area-resolution hint, never a substitute for an
// explicitly requested building or branch. Distant same-name branches stay ambiguous.
export function candidateAreaContext(candidates,stopMap,{exactVenue=false}={}){
 if(exactVenue)return null;
 const anchor=candidates.find(c=>c.aliasMatch&&c.kind==='stop');if(!anchor)return null;
 const point=c=>typeof c.value==='string'?stopMap.get(c.value):c.value,a=point(anchor),points=candidates.map(point);
 if(!a||points.some(p=>!Number.isFinite(p?.lat)||!Number.isFinite(p?.lon)))return null;
 const radiusMeters=Math.ceil(Math.max(0,...points.map(p=>distance(a,p))));if(radiusMeters>250)return null;
 return {kind:'co_located_area',anchorId:anchor.id,anchorName:anchor.label,radiusMeters,instruction:'An exact canonical area/stop anchor is available and these matches are nearby. For a broad area-based starting point or city tour, use that anchor and state the assumption rather than asking which nearby building. For an explicitly requested building, entrance or branch, resolve its own point instead. Different distant branches still require clarification.'};
}

// A new user turn gets a fresh guard. Within one turn, failed identity lookups
// must be resolved rather than silently ignored to plan a different journey.
export function createPlaceResolutionGuard(){
 let queries=[];
 return {
  observe(query,candidates){if(candidates.length)queries=queries.filter(q=>!candidates.some(c=>matchesPlaceIdentity(q,c)));else if(!queries.includes(query))queries.push(query);},
  pending(){return [...queries];},
  assertResolved(){if(queries.length)throw Object.assign(Error('A requested place is still unresolved: '+queries.join('; ')+'. Refine the same identity or ask the user before substituting a different endpoint.'),{unresolvedPlaces:true});}
 };
}
export function unresolvedPlaceReply(queries,language='en'){
 const names=queries.map(q=>`**${q}**`).join(', ');
 return language==='hu'?`Nem találtam meg ezeket a helyeket a debreceni katalógusban: ${names}. Nem terveztem helyettük másik útvonalat. Adj meg egy címet vagy közeli nevezetességet, vagy erősíts meg egy másik debreceni végpontot.`:`I couldn't resolve ${names} in the Debrecen catalogue. I haven't planned a substitute journey. Please give an address or nearby landmark, or confirm a different Debrecen endpoint for the local leg.`;
}
