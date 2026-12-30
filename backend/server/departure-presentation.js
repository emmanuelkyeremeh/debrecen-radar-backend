// Timetable lists are formatted from returned calls, never extrapolated headways.
export function groundedDeparturesReply(text,data,language='en'){
 const hu=language==='hu';
 if(data.status==='outside_coverage')return hu?'A betöltött menetrend nem tartalmazza ezt a napot; az aznapi közlekedést nem tudom ellenőrizni.':'The loaded timetable does not cover that date, so I cannot verify service for that day.';
 const rows=data.departures||[],names=[...new Set((data.boardingStops||[]).map(s=>s.name))].join(' / '),times=rows.map(d=>data.line?d.departure:`${d.line}: ${d.departure}`).join(', ');
 const intro=String(text).replace(/\[\[departures\]\]/g,'').split(/\n\s*\n/).filter(b=>b.trim()&&!/\p{N}/u.test(b)).slice(0,1).join('\n\n');
 const facts=[`${hu?'Közzétett indulások':'Published departures'}${data.line?` · ${data.line}`:''} · ${data.date} · ${hu?'ettől':'from'} ${data.time}${names?`\n\n**${names}**`:''}`,times||(hu?'Ebben az ellenőrzött időablakban nem kaptam indulást.':'No departures were returned in the checked window.')];
 if(data.truncated)facts.push(hu?`${rows.length} indulást mutatok az ellenőrzött ${data.windowMinutes} perces időablak ${data.totalMatching} találatából; a későbbi találatok kimaradtak.`:`Showing ${rows.length} of ${data.totalMatching} matching calls in the checked ${data.windowMinutes}-minute window; later calls are omitted.`);
 if(data.platformExpanded)facts.push(hu?'A kért járat a közeli, azonos nevű állomás villamosperonjairól indul; a fenti megállónevet használd.':'This line uses the nearby same-named station platforms; use the boarding stop named above.');
 facts.push(hu?'Ezek menetrendi indulások, nem garantált élő érkezések.':'These are published timetable departures, not guaranteed live arrivals.');
 return [intro,...facts].filter(Boolean).join('\n\n');
}
