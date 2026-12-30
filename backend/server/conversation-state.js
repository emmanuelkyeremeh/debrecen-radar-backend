import {applyTimeWindow,windowMinutes} from './time-window.js';
import {minimumBoardings} from './preferences.js';
import {isGroundedPlace} from './intent-grounding.js';
import {searchLandmarks} from './landmarks.js';
import {canonicalPlaceQuery} from './place-aliases.js';
const normal=s=>String(s||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/^debrecen[, ]+/,'').replace(/[^a-z0-9]+/g,' ').trim();
export const clearableFields=['originApproximate','fromQuery','fromEvidence','toQuery','viaName','requiredLine','requiredLines','objective','allowedModes','requiredModes','preferredModes','excludedLines','preferredLines','maxBusRides','maxTramRides','maxTrolleybusRides','minBusRides','minTramRides','minTrolleybusRides','maxTransfers','maxWalk','maxWalkLeg','minTransferMinutes','maxWaitMinutes','maxDuration','extraMinutes','preferLessWalking','date','time','timeWindow','departNow','arriveBy','visits','useLocation','unsupported'];
export const pendingFields=['from','to','via','visit0','visit1','visit2','time','requirements','visits','journeys'];
export function mergeIntent(previous,patch){
 const next=patch.resetTrip?{}:{...previous};
 if(patch.clearFields?.some(k=>['time','arriveBy'].includes(k)))delete next.timeWindow;
 for(const field of patch.clearFields||[])delete next[field];
 const {clearFields,resetTrip,...changes}=patch;Object.assign(next,changes);
 // Explicit single-deadline edits leave bounded-outing mode. Neutral departure
 // clock edits move its start while preserving its end, not a stale duration.
 if(changes.timeWindow===undefined&&next.timeWindow){
  if(changes.arriveBy===true)delete next.timeWindow;
  else if(changes.time!==undefined)next.timeWindow={...next.timeWindow,start:changes.time};
 }
 if((patch.clearFields||[]).includes('timeWindow')){
  if(changes.time===undefined)delete next.time;
  if(changes.arriveBy===undefined)delete next.arriveBy;
 }
 if(changes.arriveBy===false&&changes.objective===undefined&&next.objective==='latestDeparture')delete next.objective;
 if(changes.fromQuery&&changes.fromEvidence===undefined)delete next.fromEvidence;
 if(changes.fromQuery&&changes.originApproximate===undefined)delete next.originApproximate;
 if((patch.clearFields||[]).includes('fromQuery'))delete next.fromEvidence;
 // A newly banned line supersedes an older requirement, but a requirement
 // explicitly restated in the same patch remains a conflict to clarify.
 if(changes.excludedLines){
  const banned=new Set(changes.excludedLines);
  if(changes.requiredLines===undefined&&next.requiredLines)next.requiredLines=next.requiredLines.filter(line=>!banned.has(line));
  if(changes.requiredLine===undefined&&banned.has(next.requiredLine))delete next.requiredLine;
 }
 // New explicit mode exclusions supersede old mandatory modes and their counts.
 // An explicit new contradictory requirement is retained and clarified below.
 if(changes.allowedModes){
  if(changes.requiredModes===undefined&&next.requiredModes)next.requiredModes=next.requiredModes.filter(m=>changes.allowedModes.includes(m));
  for(const [mode,min,max] of [['bus','minBusRides','maxBusRides'],['tram','minTramRides','maxTramRides'],['trolleybus','minTrolleybusRides','maxTrolleybusRides']])if(!changes.allowedModes.includes(mode)){
   if(changes[min]===undefined)delete next[min];if(changes[max]===undefined)delete next[max];
  }
 }
 if(changes.departNow===true){
  for(const key of ['date','time','timeWindow','arriveBy'])delete next[key];
  if(next.objective==='latestDeparture')delete next.objective;
 }else if(changes.time!==undefined||changes.date!==undefined||changes.timeWindow!==undefined||changes.arriveBy===true)delete next.departNow;
 return applyTimeWindow(next);
}
export function exactPlaceAnswer(text,pending,feed){
 if(!['from','to','via','visit0','visit1','visit2'].includes(pending)||text.length>120)return null;
 const query=canonicalPlaceQuery(text),q=normal(query);
 const known=feed.stops.some(s=>normal(s.name)===q)||searchLandmarks(query).some(p=>normal(p.name)===q||normal(text)==='university of debrecen main campus');
 if(!known)return null;
 if(pending==='from')return {fromQuery:text,fromEvidence:text};
 if(pending==='to')return {toQuery:text};
 if(pending==='via')return {viaName:text};
 return null; // Ordered visits need their existing order and duration preserved by the model.
}
export function groundPatch(patch,text,pending,groundIntent,{previous={},history=[],question}={}){
 // A short answer to an origin question has an explicit conversational role.
 if(pending==='from'&&patch.fromQuery&&isGroundedPlace(patch.fromQuery,text)&&patch.fromEvidence===undefined)patch={...patch,fromEvidence:text};
 const grounded=groundIntent(patch,text);
 const sources=[previous.fromQuery,previous.toQuery,previous.viaName,...(previous.visits||[]).map(v=>v.query),...history.filter(m=>m.role==='user').map(m=>m.text),question].filter(Boolean);
 const known=query=>sources.some(source=>isGroundedPlace(query,source));
 for(const field of ['fromQuery','toQuery','viaName'])if(patch[field]&&!grounded[field]&&(known(patch[field])||pending===({fromQuery:'from',toQuery:'to',viaName:'via'})[field]&&previous[field]&&isGroundedPlace(patch[field],previous[field]+' '+text))&&(field!=='fromQuery'||patch.fromEvidence&&normal(text).includes(normal(patch.fromEvidence))))grounded[field]=patch[field];
 if(patch.visits)grounded.visits=patch.visits.filter(v=>isGroundedPlace(v.query,text)||known(v.query));
 return grounded;
}
export function clarification(draft,intent,routes=[]){
 const make=(field,en,hu)=>({field,en,hu});
 const requiredLines=[...(intent.requiredLines||[]),intent.requiredLine].filter(Boolean);
 if(requiredLines.some(line=>intent.excludedLines?.includes(line)))return make('requirements','A line is both required and excluded. Which requirement should I change?','Egy járat egyszerre kötelező és kizárt. Melyik igényt módosítsam?');
 const modes=intent.allowedModes||['bus','tram','trolleybus'];
 for(const [mode,min,max] of [['bus','minBusRides','maxBusRides'],['tram','minTramRides','maxTramRides'],['trolleybus','minTrolleybusRides','maxTrolleybusRides']]){
  if((intent[min]||0)>(intent[max]??6)||(!modes.includes(mode)&&((intent[min]||0)>0||intent.requiredModes?.includes(mode))))return make('requirements','Some transport requirements conflict. Which requirement should I change?','Néhány közlekedési igény ellentmond egymásnak. Melyiket módosítsam?');
 }
 if(intent.maxTransfers!==undefined&&minimumBoardings(intent,routes)>intent.maxTransfers+1)return make('requirements','The required rides need more transfers than your limit. Which requirement should I change?','A kért utazásokhoz több átszállás kell a megadott korlátnál. Melyik igényt módosítsam?');
 if(draft.sequenceUnresolved)return make('visits','In what order should I visit the intermediate stops?','Milyen sorrendben érintsem a köztes megállókat?');
 if(draft.reviewUnavailable)return make('requirements','I couldn’t finish verifying the transport or visit requirements. Please restate those requirements; your places are kept.','Nem sikerült ellenőrizni a közlekedési vagy köztes megállási igényeket. Kérlek, fogalmazd meg újra ezeket; a helyszínek megmaradnak.');
 if(intent.timeWindow){
  const duration=windowMinutes(intent.timeWindow);
  if(duration<10||duration>240)return make('time','I can plan outings lasting 10 minutes to 4 hours. What time window would you like within that range?','10 perces és 4 órás időtartam között tudok tervezni. Milyen időszakot szeretnél ezen belül?');
 }
 const choice=draft.choices[0];
 if(choice){
  if(choice.status==='approximate_origin')return make('from',`I don’t know your exact starting point near “${choice.query}”. What street or stop are you at?`,`Nem ismerem a pontos kiindulópontodat „${choice.query}” közelében. Melyik utcában vagy megállónál vagy?`);
  if(choice.status==='outside_area'){
   const destination=intent.toQuery&&choice.field==='from'?` to ${intent.toQuery}`:'';
   return make(choice.field,`“${choice.query}” is outside the Debrecen area I can plan. I can help with the DKV part${destination}. ${choice.field==='from'?'Where in Debrecen will you start?':choice.field==='to'?'Where in Debrecen would you like that part to end?':'Which stop in Debrecen should I use instead?'}`,`„${choice.query}” kívül esik a debreceni útvonaltervezés területén. A helyi DKV-szakaszt tudom megtervezni. ${choice.field==='from'?'Debrecenben honnan indulsz?':choice.field==='to'?'Debrecenben hol érjen véget ez a szakasz?':'Melyik debreceni megállót használjam helyette?'}`);
  }
  if(choice.status==='unverified_identity')return make(choice.field,`I couldn’t confidently identify “${choice.query}”. Do you know its street or a nearby landmark?`,`Nem tudtam biztosan azonosítani: „${choice.query}”. Tudod az utcát vagy egy közeli ismert helyet?`);
  if(choice.unavailable)return make(choice.field,`Place search is temporarily unavailable for “${choice.query}”. You can retry or give a DKV stop name.`,`A helykeresés most nem érhető el: „${choice.query}”. Próbáld újra, vagy adj meg egy DKV-megállót.`);
  if(choice.status!=='missing'&&choice.candidates?.length){
   const names=[...new Set(choice.candidates.slice(0,2).map(c=>c.label.slice(0,80)+(c.address?' ('+c.address.slice(0,90)+')':'')))].join('; ');
   return make(choice.field,`Which “${choice.query}” do you mean? Possible matches: ${names}. You can also give another street.`,`Lehetséges találatok ehhez: „${choice.query}”: ${names}. Melyikre gondoltál?`);
  }
  if(choice.resolutionUnavailable)return make(choice.field,`I couldn’t finish checking “${choice.query}” just now. Try again or give a nearby street or DKV stop.`,`Most nem sikerült ellenőrizni: „${choice.query}”. Próbáld újra, vagy adj meg egy közeli utcát vagy DKV-megállót.`);
  return make(choice.field,`I couldn’t find a reliable match for “${choice.query}”. What street or nearby landmark is it at?`,`Nem találtam megbízható találatot erre: „${choice.query}”. Melyik utcában vagy milyen ismert hely mellett van?`);
 }
 if(!draft.from&&intent.objective==='longest')return make('from',`Where in Debrecen will you start${intent.timeWindow?` for your ${intent.timeWindow.start}–${intent.timeWindow.end} outing`:''}? A stop, address or landmark is enough.`,`Honnan indulsz Debrecenben${intent.timeWindow?` a ${intent.timeWindow.start}–${intent.timeWindow.end} közötti városnézésre`:''}? Egy megálló, cím vagy ismert hely neve is elég.`);
 if(draft.from&&!draft.to&&intent.objective==='longest')return make('to','Would you like to return to your starting point after exploring, or finish somewhere else?','A városnézés után visszatérnél a kiindulópontra, vagy máshol fejeznéd be az utat?');
 if(!draft.from)return make('from','Where are you starting from?','Honnan indulsz?');
 if(!draft.to)return make('to','Where would you like to go?','Hová szeretnél menni?');
 if(draft.needsDeadline)return make('time','What time do you need to arrive by?','Meddig kell megérkezned?');
 return null;
}
