import {groundedFailureReply} from './failure-presentation.js';
const clock=s=>`${String((Math.floor(s/3600)%24+24)%24).padStart(2,'0')}:${String((Math.floor(s/60)%60+60)%60).padStart(2,'0')}${s>=86400?' (+1 day)':s<0?' (-1 day)':''}`;
function journeyNotes(option,query,hu){if(!option)return '';const notes=[],day=offset=>query?.date?new Date(Date.parse(query.date+'T12:00:00Z')+offset*86400000).toISOString().slice(0,10):null;if(option.departure<0&&day(-1))notes.push(hu?`A felszállás az előző napon történik (${day(-1)}).`:`Boarding is on the previous day (${day(-1)}).`);if(option.arrival>=86400&&day(Math.floor(option.arrival/86400)))notes.push(hu?`Ez éjszakai út, érkezés: ${day(Math.floor(option.arrival/86400))}.`:`This is an overnight itinerary, arriving on ${day(Math.floor(option.arrival/86400))}.`);if(option.waitSeconds>=1800)notes.push(hu?`Körülbelül ${Math.round(option.waitSeconds/60)} perc várakozást tartalmaz.`:`It includes about ${Math.round(option.waitSeconds/60)} minutes of waiting.`);return notes.join(' ');}
export function routeFact(result,index=0,language='en'){
 const o=result?.options?.[index];if(!o)return null;
 const lines=o.legs.filter(l=>l.type==='ride').map(l=>l.route.name).join(' → '),hu=language==='hu';
 return `${hu?'Lehetőség':'Option'} ${index+1}: **${Math.round(o.totalSeconds/60)} ${hu?'perc összesen':'min total'}** · ${hu?'felszállás':'board'} ${clock(o.departure)} → ${clock(o.arrival)} · ${lines} · ${Math.round(o.walk)} m ${hu?'gyalog':'walk'} · ${o.transfers} ${hu?'átszállás':'transfer'+(o.transfers===1?'':'s')}`;
}
// Numeric route facts are rendered from the same result used by cards/map.
// The model supplies conversational qualitative text and typed route references.
// Legacy unreferenced numeric claims are omitted without another provider call.
export function groundedRouteReply(text,result,{language='en',roundTrip=null,selectedRouteId=null,query={},failurePreviews=[],partial=false}={}){
 if(!result)return {text,filtered:false};if(!result.options?.length)return groundedFailureReply(text,result,query,failurePreviews,language);
 let filtered=false;const facts=new Map(),referenced=new Set();let value=String(text).replace(/\[\[route:(option-[1-9]\d*)\]\]/g,(_,id)=>{if(referenced.has(id)||referenced.size>=2)return '';referenced.add(id);const fact=routeFact(result,Number(id.slice(7))-1,language);if(!fact){filtered=true;return '';}const marker=`ROUTEFACT${String.fromCharCode(65+facts.size)}TOKEN`;facts.set(marker,fact);return marker;});
 const blocks=value.split(/\n\s*\n/).filter(block=>{if(/\p{N}/u.test(block)){filtered=true;return false;}return true;});value=blocks.join('\n\n');
 for(const [marker,fact]of facts)value=value.replaceAll(marker,fact);
 if(partial)return {text:value,filtered};
 if(!value.trim())value=language==='hu'?'Az útvonalkártyák mutatják az ellenőrzött lehetőségeket.':'The route cards show the verified options.';
 if(filtered&&!facts.size)value+='\n\n'+routeFact(result,Number(/^option-([1-9]\d*)$/.exec(selectedRouteId||'')?.[1]||1)-1,language);
 const selectedIndex=Number(/^option-([1-9]\d*)$/.exec(selectedRouteId||roundTrip?.outboundRouteId||'')?.[1]||1)-1,notes=journeyNotes(result.options[selectedIndex],query,language==='hu');if(notes)value+='\n\n'+notes;
 for(const [field,en,huLabel]of [['from','origin','Indulás'],['to','destination','Érkezés']]){const point=query?.[field];if(['bus_stop','tram_stop','platform'].includes(point?.resolvedKind))value+='\n\n'+(language==='hu'?`${huLabel}: a rendelkezésre álló ${point.name} megálló helyét használom; az épület bejáratához vezető gyalogutat nem ellenőriztem.`:`The ${en} uses the available ${point.name} stop location; entrance-level walking has not been verified.`);}
 if(result.tour){const tour=result.tour,hu=language==='hu';value+='\n\n'+(hu?'Érintett területek: ':'Corridors covered: ')+(tour.coverage||[]).join('; ')+'. '+(hu?'Ez a város egy részét érinti, nem egész Debrecent. A helyek nyitvatartását nem ellenőriztem.':'This covers part of Debrecen. Venue opening hours are not verified.');}
 if(roundTrip){const back=routeFact(roundTrip.result,0,language);value+='\n\n'+(language==='hu'?'Visszaút':'Proposed return')+(roundTrip.query?.date&&roundTrip.query.date!==query?.date?` (${roundTrip.query.date})`:'')+(Number.isInteger(roundTrip.stayMinutes)?(language==='hu'?` (${roundTrip.stayMinutes} perc ott-tartózkodás után)`:` (after ${roundTrip.stayMinutes} min at the destination)`):'')+': '+(back|| (language==='hu'?'Nem találtam megfelelő visszautat.':'No matching return was found in the checked timetable.'));const backNotes=journeyNotes(roundTrip.result?.options?.[0],roundTrip.query,language==='hu');if(backNotes)value+='\n\n'+backNotes;value+='\n\n'+(language==='hu'?'A visszaút a kiválasztott odaút érkezésétől függ; másik odaút választásakor újraszámolom.':'The return is tied to the selected outbound arrival; choosing another outbound recalculates it.');}
 return {text:value,filtered};
}
