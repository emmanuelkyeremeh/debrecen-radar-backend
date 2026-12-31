// Checked failure facts are optional references in a conversational answer.
// They do not prove that the timetable search was exhaustive.
export function failureReferences(result,query={},previews=[],language='en'){
 const hu=language==='hu',d=result.diagnostics||{},c=query.constraints||{},visits=c.waypoints?.length>0,date=String(query.date||'').replaceAll('-',''),meta=result.meta;
 const outside=meta&&date&&(date<meta.startDate||date>meta.endDate);
 const summary=outside?(hu?'Erre a napra nincs betöltött menetrendem, ezért nem tudok megbízható útvonalat adni.':"I don’t have timetable data for that day, so I can’t give you a reliable route."):(hu?(visits?'Még nem találtam olyan teljes utat, amely minden kért helyet érint.':'Egyelőre nem találtam megfelelő útvonalat.'):(visits?"I haven’t found a complete route that keeps all your requested visits.":"I haven’t found a route that fits your request."))+(result.searchLimited?(hu?' Nem tudtam minden lehetséges csatlakozást ellenőrizni, így még lehet megfelelő út.':" I couldn’t check every possible connection, so there may still be a route."):'');
 const refs={summary};
 const minimum=d.code==='visit_walking_limit'?d.minimumVisitAccessWalk+d.minimumEndpointWalk:d.code==='walking_limit'?d.minimumEndpointWalk:null;
 if(Number.isFinite(minimum))refs.walking=hu?`A megállók és a helyszínek közötti becsült gyaloglás önmagában körülbelül ${minimum} m, több a jelenlegi ${c.maxWalk??d.maxWalk} m-es határnál.`:`Getting between the stops and the places you want to visit is estimated to need about ${minimum} m of walking alone—more than the current ${c.maxWalk??d.maxWalk} m allowance.`;
 refs.limits=hu?`Eddig ${c.maxDuration??d.windowMinutes??240} perces utakat ellenőriztem, legfeljebb ${c.maxWalk??d.maxWalk??800} m gyaloglással és ${c.maxTransfers??d.maxTransfers??2} átszállással.`:`So far I’ve checked journeys lasting up to ${c.maxDuration??d.windowMinutes??240} minutes, with up to ${c.maxWalk??d.maxWalk??800} m walking and ${c.maxTransfers??d.maxTransfers??2} transfers.`;
 for(const [i,p]of previews.entries()){
  const changes=p.changes||{},parts=[];if(changes.maxWalk!==undefined)parts.push(hu?`${changes.maxWalk} m gyaloglással`:`allowing up to ${changes.maxWalk} m of walking`);if(changes.maxTransfers!==undefined)parts.push(hu?`legfeljebb ${changes.maxTransfers} átszállással`:`at most ${changes.maxTransfers} transfers`);if(changes.maxDuration!==undefined)parts.push(hu?`${changes.maxDuration} perccel`:`up to ${changes.maxDuration} minutes`);if(changes.requiredModes!==undefined)parts.push(changes.requiredModes.length?`at least one ${changes.requiredModes.join(' and ')} ride (other permitted modes remain allowed)`:'no mandatory ride types');if(changes.allowedModes!==undefined)parts.push(`permitted vehicle types: ${changes.allowedModes.join(', ')||'none'}`);if(changes.requiredLines!==undefined)parts.push(changes.requiredLines.length?`required lines ${changes.requiredLines.join(', ')}`:'no mandatory lines');const setting=parts.join(hu?', ':', ')||(hu?'a módosított feltételekkel':'the alternative settings');
  refs['preview-'+(i+1)]=p.options?.length?(hu?`${setting}: ${p.options.length} lehetséges útvonalat találtam. Csak a jóváhagyásoddal alkalmazom a változtatást.`:`I found ${p.options.length} possible routes with ${setting}. I’ll only apply that change if you want it.`):(hu?`${setting} sem találtam teljes útvonalat.${p.searchLimited?' Ez a keresés sem volt teljes.':''}`:`I also tried ${setting}, but didn’t find a complete route.${p.searchLimited?' That search was incomplete too.':''}`);
 }
 const usable=previews.some(p=>p.options?.length),alreadyTriedWalking=previews.some(p=>p.changes?.maxWalk>=2000);
 refs.next=result.departureRange?(hu?'A mai időszak keresése nem volt teljes; ebből nem következik, hogy nincs megfelelő út.':'You already allowed any departure in this window. The search did not establish that no route exists; your ride requirements are still kept.'):outside?(hu?'Melyik, menetrenddel lefedett napon szeretnél utazni?':'Which day within the available timetable would you like to try?'):usable?(hu?'Szeretnéd valamelyik talált útvonalhoz engedélyezni a változtatást?':'Would you like to use one of those routes with the changed allowance?'):Number.isFinite(minimum)&&(c.maxWalk??d.maxWalk)<2000&&!alreadyTriedWalking?(hu?'Megnézzem legfeljebb 2000 m összes gyaloglással, minden kért hely megtartásával?':'Would you be comfortable with up to 2000 m of walking in total? I can check that while keeping every visit.'):visits?(hu?'Megpróbáljuk más indulási idővel, az összes kért hely megtartásával?':'Would you like to try a different departure time while keeping all your visits?'):(hu?'Megpróbáljuk más indulási idővel?':'Would you like to try a different departure time?');
 if(result.arrivalDeadline)refs.deadline=hu?`Az érkezési határ továbbra is ${result.arrivalDeadline.date} ${result.arrivalDeadline.time}.`:`Your latest arrival is still ${result.arrivalDeadline.date} ${result.arrivalDeadline.time}.`;
 return refs;
}
export function failureFact(result,query={},previews=[],language='en'){
 const refs=failureReferences(result,query,previews,language),parts=[refs.summary];
 if(previews.length)parts.push(...previews.map((_,i)=>refs['preview-'+(i+1)]));else if(refs.walking)parts.push(refs.walking);
 if(refs.deadline)parts.push(refs.deadline);parts.push(refs.next);return parts.join('\n\n');
}
export function groundedFailureReply(text,result,query={},previews=[],language='en'){
 const refs=failureReferences(result,query,previews,language),seen=new Set(),facts=new Map();let value=String(text||'').replace(/\[\[failure:([a-z]+(?:-\d+)?)\]\]/g,(_,key)=>{if(!refs[key]||seen.has(key))return '';seen.add(key);const marker='CHECKEDFACT'+String.fromCharCode(65+facts.size)+'TOKEN';facts.set(marker,{key,text:refs[key]});return marker;});
 const unsafe=/\p{N}|\?|unreachable|not reachable|impossible|suggests|restrictive|too strict|no (?:public |transit |bus |tram )?service|thorough|exhaustive|guarantee|because|due to|caus(?:e|al)|why no match|drop |skip |remove |unsupported/iu;
 const blocks=value.split(/\n\s*\n/).filter(b=>b.trim()&&!unsafe.test(b));value=blocks.join('\n\n');const used=new Set();for(const [marker,fact]of facts){if(value.includes(marker))used.add(fact.key);value=value.replaceAll(marker,fact.text);}
 if(!used.has('summary'))value=refs.summary+(value?'\n\n'+value:'');
 if(previews.length&&!previews.some((_,i)=>used.has('preview-'+(i+1))))value+='\n\n'+refs['preview-'+previews.length];
 if(!previews.length&&refs.walking&&!used.has('walking'))value+='\n\n'+refs.walking;
 if(refs.deadline&&!used.has('deadline'))value+='\n\n'+refs.deadline;
 if(!used.has('next'))value+='\n\n'+refs.next;
 return {text:value,filtered:value!==text};
}
