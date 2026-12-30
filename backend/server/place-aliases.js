import {exactLandmarks} from './landmarks.js';
const normal=s=>String(s||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[.,]/g,'').trim().replace(/^the /,'');
// City-scoped named-place aliases, not guesses about a user's device location.
const station=new Set(['railway station','train station','main station','main railway station','main train station','station','central station','central railway station','central train station','debrecen railway station','debrecen train station','debrecen main station','debrecen main railway station','nagyallomas','vasutallomas','debrecen vasutallomas']);
function stripPlaceDescriptors(query){
 return String(query||'').trim().replace(/^(?:a|az|the)\s+/i,'').replace(/^(?:(?:bus|tram|trolleybus)\s+stop\s+(?:at\s+)?)/i,'').replace(/\s+(?:(?:bus|tram|trolleybus)\s+stop|(?:busz|villamos|troli)?\s*meg[aá]ll[oó](?:hely)?)$/i,'').trim();
}
export function placeQueryVariants(query){
 const articleFree=stripPlaceDescriptors(query);
 const cityFree=articleFree.replace(/^Debrecen,?\s+/i,'').replace(/(?:\s+in)?\s+Debrecen$/i,'');
 const folded=normal(cityFree),uninflected=folded.replace(/(?:tol|bol|rol|nal|nel|hoz|hez|nak|nek|ra|re|ba|be|ig)$/,'');
 return [...new Set([query,articleFree,cityFree,folded,uninflected])];
}
const church=new Set(['great church','debrecen great church','reformed great church','protestant great church','reformatus nagytemplom','nagytemplom']);
export function canonicalPlaceQuery(query){
 for(const variant of placeQueryVariants(query))if(church.has(normal(variant)))return 'Nagytemplom';
 for(const variant of placeQueryVariants(query))if(station.has(normal(variant))||station.has(normal(variant).replace(/^debrecen /,'').replace(/(?: in)? debrecen$/,'')))return 'Nagyállomás';
 for(const variant of placeQueryVariants(query))if(exactLandmarks(variant).length)return variant;
 return stripPlaceDescriptors(query);
}

