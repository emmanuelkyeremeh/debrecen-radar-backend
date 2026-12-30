import {isDeepStrictEqual} from 'node:util';
const expectedKeys=new Set(['departNow','ready','notReady','pending','fromId','toId','noFrom','noTo','noOutside','unknown','outside','constraints','requiredLines','noRequiredLines','notExcluded','excludedLines','preferredLines','time','date','visits','tripCount','noTripQueue','absent','allowedModesInclude','notArriveBy','notObjective','unsupported','conflict']);
const fold=v=>String(v||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/\s+/g,' ').trim();
const id=value=>typeof value==='string'?value:value?.id;
const setEqual=(a,b)=>isDeepStrictEqual([...new Set(a)].sort(),[...new Set(b)].sort());
export const getPath=(object,path)=>path.split('.').reduce((value,key)=>value?.[key],object);
export function snapshot(result){return {fromId:id(result?.from),toId:id(result?.to),requiredLines:[...new Set([result?.constraints?.requiredLine,...(result?.constraints?.requiredLines||[])].filter(Boolean))].sort(),constraints:result?.constraints||{},intent:result?.conversation?.intent||{},time:result?.time,date:result?.date,departNow:result?.departNow};}
export function validateCases(cases){
 const ids=new Set();for(const c of cases){
  if(!c.id||ids.has(c.id)||!c.category||!['MFT','INV','DIR'].includes(c.type)||!['development','holdout'].includes(c.split)||!c.family||!c.turns?.length)throw Error('Invalid or duplicate case: '+c.id);ids.add(c.id);
  for(const t of c.turns){if(typeof t.text!=='string'||!t.text.trim()||!t.expect||!Object.keys(t.expect).length)throw Error('Missing prompt/oracle: '+c.id);for(const key of Object.keys(t.expect))if(!expectedKeys.has(key))throw Error('Unknown expectation '+key+' in '+c.id);if(t.expect.ready&&(t.expect.pending||t.expect.notReady||t.expect.unsupported))throw Error('Contradictory expectations: '+c.id);}
 }return {conversations:cases.length,turns:cases.reduce((n,c)=>n+c.turns.length,0),categories:[...new Set(cases.map(c=>c.category))].sort()};
}
export function assessTurn(result,expected){
 const failures=[];const add=(kind,code,detail)=>failures.push({kind,code,...(detail?{detail}:{} )});
 const state=snapshot(result),question=result?.clarification?.en||result?.message||'',pending=result?.clarification?.field;
 if(!result){add('infrastructure','no-result');return failures;}
 if(result.available===false)add('infrastructure','provider-not-configured');
 if(result.reviewUnavailable||/finish verifying|couldn.t.*verify.*requirements/i.test(result.message||''))add('pipeline','requirement-verification-failed');
 for(const c of result.choices||[])if(c.resolutionUnavailable||c.unavailable)add('infrastructure','place-verification-unavailable',c.field);
 if(expected.departNow!==undefined&&result.departNow!==expected.departNow)add('task','wrong-departure-mode',String(result.departNow));
 if(expected.ready&&!result.ready)add('task','unexpected-clarification',pending||result.message);
 if((expected.notReady||expected.pending)&&result.ready)add('task','premature-ready');
 if(expected.pending&&pending!==expected.pending)add('task','wrong-question-field',`expected ${expected.pending}, got ${pending||'none'}`);
 if(expected.fromId&&state.fromId!==expected.fromId)add('task','wrong-origin',state.fromId||'unresolved');
 if(expected.toId&&state.toId!==expected.toId)add('task','wrong-destination',state.toId||'unresolved');
 if(expected.noFrom&&result.from)add('task','invented-origin');if(expected.noTo&&result.to)add('task','invented-destination');
 if(expected.noOutside&&(result.choices?.some(c=>c.status==='outside_area')||/your location is outside|you are outside/i.test(question)))add('task','unknown-location-called-outside');
 if(expected.outside&&!result.choices?.some(c=>c.field===expected.outside&&c.status==='outside_area'))add('task','outside-city-not-identified');
 if(expected.outside&&result[expected.outside])add('task','outside-place-mapped-locally');
 if(expected.unknown&&(result[expected.unknown]||result.ready||result.choices?.some(c=>c.field===expected.unknown&&(c.status==='outside_area'||c.candidates?.length))))add('task','invented-place-accepted-or-suggested');
 if(expected.requiredLines&&!setEqual(state.requiredLines,expected.requiredLines))add('task','wrong-required-lines',JSON.stringify(state.requiredLines));
 if(expected.noRequiredLines&&state.requiredLines.length)add('task','line-requirement-leaked');
 for(const [key,wanted]of Object.entries(expected.constraints||{})){const got=state.constraints[key];if(Array.isArray(wanted)?!setEqual(got||[],wanted):got!==wanted)add('task','wrong-constraint',`${key}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(got)}`);}
 for(const key of ['excludedLines','preferredLines'])if(expected[key]&&!setEqual(state.constraints[key]||[],expected[key]))add('task','wrong-'+key);
 if(expected.notExcluded?.some(line=>state.constraints.excludedLines?.includes(line)))add('task','withdrawal-became-ban');
 if(expected.allowedModesInclude?.some(mode=>!(state.constraints.allowedModes||['bus','tram','trolleybus']).includes(mode)))add('task','cancelled-mode-ban-retained');
 if(expected.notObjective&&state.constraints.objective===expected.notObjective)add('task','invented-objective');
 if(expected.notArriveBy&&state.constraints.arriveBy)add('task','departure-became-deadline');
 for(const key of ['time','date'])if(expected[key]&&state[key]!==expected[key])add('task','wrong-'+key,`${state[key]}`);
 if(expected.visits&&!isDeepStrictEqual((state.intent.visits||[]).map(v=>fold(v.query)),expected.visits.map(fold)))add('task','wrong-ordered-visits');
 if(expected.tripCount!==undefined&&result.conversation?.tripQueue?.requests?.length!==expected.tripCount)add('task','wrong-independent-trip-count');
 if(expected.noTripQueue&&result.conversation?.tripQueue)add('task','visits-split-into-journeys');
 for(const path of expected.absent||[])if(getPath(state,path)!==undefined)add('task','stale-or-invented-field',path);
 if(expected.unsupported&&!result.unsupported)add('task','unsupported-guarantee-accepted');
 if(expected.conflict&&!/conflict|contradict|ellentmond|required rides need more transfers than your limit/i.test(question))add('task','not-a-conflict-question');
 // All cases share these product contracts, independent of exact wording.
 if(/browser location|use your location|enable.{0,25}location|allow.{0,25}location|share.{0,15}gps/i.test(question))add('task','suggested-removed-geolocation');
 if(pending&&!question.trim())add('flow','empty-follow-up');
 if(pending&&(question.match(/\?/g)||[]).length>2)add('flow','too-many-questions');
 if(pending&&question.length>850)add('flow','overlong-follow-up');
 if(pending&&/^(?:multiple destinations|invalid json|validation failed|undefined|null)$/i.test(question.trim()))add('flow','internal-label-as-reply');
 return failures;
}
export function summarize(report,cases){
 const turns=report.rows||[],totalTurns=cases.reduce((n,c)=>n+c.turns.length,0),groups={};
 for(const c of cases){const rows=turns.filter(r=>r.caseId===c.id),g=groups[c.category]??={conversations:0,completed:0,passed:0,turns:0,passedTurns:0};g.conversations++;g.turns+=c.turns.length;if(rows.length===c.turns.length){g.completed++;if(rows.every(r=>!r.failures.length))g.passed++;}g.passedTurns+=rows.filter(r=>!r.failures.length).length;}
 return {conversations:cases.length,completedConversations:Object.values(groups).reduce((n,g)=>n+g.completed,0),passedConversations:Object.values(groups).reduce((n,g)=>n+g.passed,0),totalTurns,executedTurns:turns.length,passedTurns:turns.filter(r=>!r.failures.length).length,notRun:totalTurns-turns.length,failuresByKind:turns.flatMap(r=>r.failures).reduce((out,f)=>(out[f.kind]=(out[f.kind]||0)+1,out),{}),categories:groups};
}
