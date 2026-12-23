import {metresBetween} from '../../shared/route-geometry.js';
import {alignStops} from '../../shared/path-geometry.js';
export const alignmentKey=(route,trip)=>`${route.mode}:${route.name}:${trip.stops.map(s=>s.stopId).join('|')}`;
export function relationPath(data,id){
 const relation=data.elements.find(e=>e.type==='relation'&&e.id===id);if(!relation)return null;
 const nodes=new Map(data.elements.filter(e=>e.type==='node').map(n=>[n.id,n])),ways=new Map(data.elements.filter(e=>e.type==='way').map(w=>[w.id,w]));
 const members=relation.members.filter(m=>m.type==='way'&&!/platform|stop/.test(m.role)).map(m=>ways.get(m.ref));if(!members.length||members.some(w=>!w?.nodes))return null;
 let last=null;const points=[];
 for(let i=0;i<members.length;i++){let ids=[...members[i].nodes];if(i===0&&members[1]){const next=members[1].nodes;if(next.includes(ids[0])&&!next.includes(ids.at(-1)))ids.reverse();}else if(last===ids.at(-1))ids.reverse();
  if(last!==null&&last!==ids[0])return null;
  for(const id of ids){const point=nodes.get(id);if(!point)return null;if(!points.length||metresBetween(points.at(-1),point)>0.1)points.push(point);}last=ids.at(-1);
 }
 if(points.length<2)return null;
 return {id:String(id),ref:relation.tags.ref,mode:relation.tags.route,name:relation.tags.name,coordinates:points.map(p=>[p.lon,p.lat])};
}
export function buildCatalog(feed,paths){
 const routes=new Map(feed.routes.map(r=>[r.id,r])),stops=new Map(feed.stops.map(s=>[s.id,s])),patterns={},seen=new Set();
 for(const trip of feed.trips){const route=routes.get(trip.routeId);if(!route)continue;const key=alignmentKey(route,trip);if(seen.has(key))continue;seen.add(key);let best=null;
  for(const path of paths.filter(p=>p.ref===route.name&&p.mode===route.mode)){const match=alignStops(path.coordinates,trip.stops.map(s=>stops.get(s.stopId)));if(match&&(!best||match.rmsDistance<best.rmsDistance))best={pathId:path.id,...match};}
  if(best)patterns[key]=best;
 }
 const used=new Set(Object.values(patterns).map(p=>p.pathId));return {version:1,source:'OpenStreetMap contributors',license:'ODbL-1.0',attribution:'© OpenStreetMap contributors',preparedAt:new Date().toISOString(),paths:paths.filter(p=>used.has(p.id)),patterns,coverage:{patterns:seen.size,matchedPatterns:Object.keys(patterns).length}};
}
export function attachAlignments(feed,catalog){
 const routes=new Map(feed.routes.map(r=>[r.id,r])),paths=new Map((catalog.paths||[]).map(p=>[p.id,p])),geometries=new Map();let matched=0;
 for(const trip of feed.trips){const route=routes.get(trip.routeId),key=route&&alignmentKey(route,trip),match=catalog.patterns?.[key],path=match&&paths.get(match.pathId);if(!path||match.stopProgress.length!==trip.stops.length)continue;
  if(!geometries.has(key))geometries.set(key,{id:'osm:'+path.id,coordinates:path.coordinates,stopProgress:match.stopProgress});trip.geometry=geometries.get(key);matched++;
 }
 feed.meta.alignments={source:'OpenStreetMap',matchedTrips:matched,totalTrips:feed.trips.length,preparedAt:catalog.preparedAt};return matched;
}
