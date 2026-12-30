import {fold,matchPlace,matchesPlaceIdentity} from './place-text.js';
export function proximityQuery(query){
 const q=fold(query);const match=q.match(/^(.+?)\s+(?:near(?:\s+to)?|close\s+to|next\s+to|by|around|beside)\s+(?:the\s+)?(.+)$/);
 if(match)return {target:match[1],anchor:match[2]};
 const hu=q.match(/^(.+?)\s+(?:kozeleben|mellett|kozel)\s+(?:levo\s+)?(.+)$/);
 return hu?{target:hu[2],anchor:hu[1]}:null;
}
const distance=(a,b)=>{const lat=(a.lat+b.lat)*Math.PI/360;return Math.hypot((a.lat-b.lat)*111195,(a.lon-b.lon)*111195*Math.cos(lat));};
// Resolve the requested entity and reference landmark separately. Coordinates
// come exclusively from the factual local catalogue, never from model output.
export function nearbyPlaces(query,catalog){
 const relation=proximityQuery(query);if(!relation)return null;
 const anchors=catalog(relation.anchor).filter(p=>matchPlace(relation.anchor,p).covered&&matchesPlaceIdentity(relation.anchor,p));
 if(!anchors.length)return [];
 const first=anchors[0];if(anchors.some(p=>distance(first,p)>350))return [];
 const center={lat:anchors.reduce((n,p)=>n+p.lat,0)/anchors.length,lon:anchors.reduce((n,p)=>n+p.lon,0)/anchors.length};
 const requestedStop=/\b(stop|station|megallo|allomas)\b/.test(relation.target);
 const places=catalog(relation.target).filter(p=>matchPlace(relation.target,p).covered&&matchesPlaceIdentity(relation.target,p)&&(requestedStop||!['bus_stop','bus_station','tram_stop','stop_position','platform'].includes(p.kind))).map(p=>({...p,meters:distance(p,center)})).filter(p=>p.meters<=1200).sort((a,b)=>a.meters-b.meters);
 const winner=places[0];if(!winner)return [];
 const distinct=places.find(p=>distance(winner,p)>100);
 const confident=!distinct||distinct.meters-winner.meters>=250;
 return places.map(({meters,...p},index)=>({...p,proximity:{query:fold(query),target:relation.target,anchor:first.name,meters:Math.round(meters),confident:confident&&index===0}}));
}
