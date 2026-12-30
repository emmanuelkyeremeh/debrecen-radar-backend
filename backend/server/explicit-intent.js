// Literal numbers and clocks are deterministic. AI handles place names and the
// surrounding prose. This helper is not applied over conversational model output.
export function explicitIntent(text,today){
 let s=text.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
 const numbers={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,egy:1,ket:2,ketto:2,harom:3,negy:4,ot:5,hat:6};
 s=s.replace(/\b(zero|one|two|three|four|five|six|egy|ketto|ket|harom|negy|ot|hat)\b/g,w=>numbers[w]);
 const out={},clauses=s.split(/[.;!?]|\band\b|\bbut\b|\bes\b/);
 for(const c of clauses){
  for(const [mode,key] of [['bus(?:es|z|zt|zok)?','maxBusRides'],['tram(?:s)?|villamos\w*','maxTramRides'],['trolley\w*|troli\w*','maxTrolleybusRides']]){
   const re=new RegExp('(?:maximum|max|at most|no more than|up to|legfeljebb)\\s*(?:of\\s*)?(\\d+)\\s*(?:'+mode+')\\b','g');for(const m of c.matchAll(re))out[key]=+m[1];
  }
  for(const [mode,minKey,maxKey] of [['trams?|villamos\\w*','minTramRides','maxTramRides'],['trolley(?:bus(?:es)?|buses|s)?|troli\\w*','minTrolleybusRides','maxTrolleybusRides'],['bus(?:es|z|zt|zok)?','minBusRides','maxBusRides']]){
   const exact=new RegExp('\\b(\\d+)\\s+(?:'+mode+')(?:\\s+rides?)?\\b','g');
   for(const m of c.matchAll(exact)){const before=c.slice(0,m.index);if(/(?:at least|minimum|legalabb)\s*$/.test(before))out[minKey]=+m[1];else if(!/(?:maximum|max|at most|no more than|up to|legfeljebb)\s*(?:of\s*)?$/.test(before)){out[minKey]=+m[1];out[maxKey]=+m[1];}}
  }
  if(/walk|gyalog/.test(c)&&!/(?:at least|minimum|legalabb)\s*\d+/.test(c))for(const m of c.matchAll(/(\d+)\s*(?:metres?|meters?|m)\b/g))out[/each|single|szakaszonkent/.test(c)?'maxWalkLeg':'maxWalk']=+m[1];
  for(const m of c.matchAll(/(?:avoid|exclude|keruld|kerulje)\s*(?:line\s*|bus\s*|tram\s*)?(\d+[a-z]*)\b/g))out.excludedLines=[...(out.excludedLines||[]),m[1].toUpperCase()];
 }
 const exactModes=['bus','tram','trolleybus'].filter(m=>out[({bus:'minBusRides',tram:'minTramRides',trolleybus:'minTrolleybusRides'})[m]]);
 if(exactModes.length===1){const m=exactModes[0],key=({bus:'minBusRides',tram:'minTramRides',trolleybus:'minTrolleybusRides'})[m];if(out[key]===1&&out[({bus:'maxBusRides',tram:'maxTramRides',trolleybus:'maxTrolleybusRides'})[m]]===1&&/by taking|taking|with|using|kozvetlen/.test(s)&&!s.includes('transfer'))out.maxTransfers=0;}
 const clock=[...s.matchAll(/\b(?:by|before|legkesobb)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/g)].at(-1);
 if(clock){let hour=+clock[1];if(clock[3]==='pm'&&hour<12)hour+=12;if(clock[3]==='am'&&hour===12)hour=0;out.time=`${String(hour).padStart(2,'0')}:${clock[2]||'00'}`;out.arriveBy=true;}
 if(today){const iso=[...s.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g)].at(-1);if(iso)out.date=iso[1];else if(/\btomorrow\b|\bholnap\b/.test(s))out.date=new Date(Date.parse(today+'T12:00Z')+86400000).toISOString().slice(0,10);else if(/\btoday\b|\bma\b/.test(s))out.date=today;}
 return out;
}
