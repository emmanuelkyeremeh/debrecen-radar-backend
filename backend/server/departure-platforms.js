import {distance} from './router.js';
const baseName=name=>String(name).normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/\.\s*villamos\s*$/,'').replace(/\s+/g,' ').trim();
// Related platforms must have the same station name AND be nearby. This is
// deliberately not a nearest-stop guess, nor a fallback to an unrelated stop.
export function departurePlatforms(feed,stop,line){
 const exact=feed.stops.filter(s=>s.name===stop.name&&distance(s,stop)<=250);
 if(!line)return {stops:exact,expanded:false};
 const routes=new Set(feed.routes.filter(r=>r.name===line).map(r=>r.id)),served=new Set();
 for(const trip of feed.trips)if(routes.has(trip.routeId))for(const call of trip.stops)if(call.pickup)served.add(call.stopId);
 if(exact.some(s=>served.has(s.id)))return {stops:exact,expanded:false};
 const related=feed.stops.filter(s=>baseName(s.name)===baseName(stop.name)&&distance(s,stop)<=250&&served.has(s.id));
 return related.length?{stops:related,expanded:true}:{stops:exact,expanded:false};
}
