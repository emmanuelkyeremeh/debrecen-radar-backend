// Evidence from this loaded timetable only. These checks do not claim that
// every possible path was searched or that published service actually ran.
export function diagnoseNoTrip({q,c,stops,trips,routes,distance}){
 const near=point=>stops.map(stop=>({stop,meters:Math.ceil(distance(point,stop)*1.3)})).sort((a,b)=>a.meters-b.meters);
 const origins=near(q.from),destinations=near(q.to);const minimumWalk=(origins[0]?.meters||0)+(destinations[0]?.meters||0);
 const origin=origins.filter(v=>v.meters<=c.maxWalk&&v.meters<=c.maxWalkLeg).slice(0,16);
 const destination=destinations.filter(v=>v.meters<=c.maxWalk&&v.meters<=c.maxWalkLeg).slice(0,16);
 const start=c.arriveBy?q.time-c.maxDuration*60:q.time,end=c.arriveBy?q.time:q.time+c.maxDuration*60;
 const accessible=new Map(origin.map(v=>[v.stop.id,v]));
 const eligible=trips.filter(trip=>{const route=routes.get(trip.routeId);return route&&c.allowedModes.includes(route.mode)&&!c.excludedLines.includes(route.name);});
 const departures=eligible.flatMap(trip=>trip.stops.filter(call=>call.pickup&&accessible.has(call.stopId)&&call.departure>=start+Math.ceil(accessible.get(call.stopId).meters/1.25)).map(call=>({at:call.departure,stop:accessible.get(call.stopId).stop.name,line:routes.get(trip.routeId).name}))).sort((a,b)=>a.at-b.at);
 const waypointAccess=(c.waypoints||[]).map(w=>{const place=w.point||stops.find(s=>s.id===w.stopId),n=place?near(place)[0]:null;return {place:place?.name,nearestStop:n?.stop.name,approximateMeters:n?.meters??null,withinWalkingLeg:!!n&&n.meters<=c.maxWalkLeg};});
 const common={waypointAccess,maxTransfers:c.maxTransfers,basis:'loaded published timetable',windowMinutes:c.maxDuration,maxWalk:c.maxWalk,maxWalkLeg:c.maxWalkLeg,minimumEndpointWalk:minimumWalk,endpointAccess:{origin:{place:q.from.name,nearestStop:origins[0]?.stop.name,approximateMeters:origins[0]?.meters??null},destination:{place:q.to.name,nearestStop:destinations[0]?.stop.name,approximateMeters:destinations[0]?.meters??null}},requiredLines:c.requiredLines||[]};
 const minimumVisitAccess=waypointAccess.reduce((n,w)=>n+2*(w.approximateMeters||0),0);common.minimumVisitAccessWalk=minimumVisitAccess;
 if(minimumVisitAccess+minimumWalk>c.maxWalk&&minimumVisitAccess)return {...common,code:'visit_walking_limit'};
 if(minimumWalk>c.maxWalk&&distance(q.from,q.to)*1.3>c.maxWalk)return {...common,code:'walking_limit',nearestOrigin:origins[0]?.stop.name,nearestDestination:destinations[0]?.stop.name};
 if(!origin.length||!destination.length)return {...common,code:'walking_leg_limit'};
 if(!departures.some(d=>d.at<=end))return {...common,code:'no_origin_departure',nearestOrigin:origin[0]?.stop.name,nextDeparture:departures[0]&&departures[0].at<86400?departures[0]:null};
 return {...common,code:'requirements_or_connections'};
}
