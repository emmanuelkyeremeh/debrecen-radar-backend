// Independent postcondition checks over the actual itinerary before it is returned.
export function journeyMeetsRequirements(journey,c,stops){
 const legs=journey.legs,rides=legs.filter(l=>l.type==='ride'),counts={bus:0,tram:0,trolleybus:0};
 if(!rides.length||legs.some(l=>l.arrival<l.departure))return false;
 for(const l of rides){if(!c.allowedModes.includes(l.route.mode)||c.excludedLines.includes(l.route.name))return false;counts[l.route.mode]++;}
 for(const [mode,min,max] of [['bus','minBusRides','maxBusRides'],['tram','minTramRides','maxTramRides'],['trolleybus','minTrolleybusRides','maxTrolleybusRides']])if(counts[mode]<c[min]||counts[mode]>c[max]||(c.requiredModes.includes(mode)&&!counts[mode]))return false;
 if(rides.length-1>c.maxTransfers||journey.walk>c.maxWalk||journey.arrival-journey.startTime>c.maxDuration*60)return false;
 if((c.requiredLines||[]).some(name=>!rides.some(l=>l.route.name===name)))return false;
 if(c.requiredLine&&!rides.some(l=>l.route.name===c.requiredLine))return false;
 if(c.via&&!rides.slice(1).some(l=>l.from.name===stops.get(c.via)?.name))return false;
 const events=[];
 for(const leg of legs){
  if(leg.type==='ride')for(const call of leg._trip?.stops.slice(leg.fromIndex,leg.toIndex+1)||leg.calls||[])events.push({place:call.stopId?stops.get(call.stopId):{name:call.name},at:call.arrival,until:call.arrival});
  else {events.push({place:leg.from,at:leg.departure,until:leg.type==='visit'?leg.arrival:leg.departure});events.push({place:leg.to,at:leg.arrival,until:leg.arrival});}
 }
 events.sort((a,b)=>a.at-b.at);let cursor=-Infinity;
 for(const waypoint of c.waypoints){
  const place=waypoint.point||stops.get(waypoint.stopId);
  const match=events.find(e=>e.at>=cursor&&(waypoint.point?Math.abs(e.place?.lat-place.lat)<1e-6&&Math.abs(e.place?.lon-place.lon)<1e-6:e.place?.name===place?.name)&&e.until-e.at>=waypoint.stayMinutes*60);
  if(!match)return false;cursor=match.until;
 }
 return true;
}
