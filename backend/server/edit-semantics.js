const fold=value=>String(value||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').replace(/[’‘]/g,"'").toLowerCase();
const lineFields=new Set(['requiredLine','requiredLines','excludedLines','preferredLines']);
const withdrawal=/\b(?:(?:don't|do not|no longer)\s+(?:need|require)|no need|not\s+(?:required|necessary|a must)|optional|(?:remove|drop|cancel|forget)\s+(?:the\s+)?(?:requirement|need)|nem\s+(?:kell|szukseges|kotelezo))\b/;
const ban=/\b(?:avoid|exclude|ban|without|(?:don't|do not|never)\s+(?:use|take|ride|want)|no\s+(?:line|tram|bus)|keruld|ne\s+(?:hasznald|hasznalj))\b/;
const permission=/\b(?:(?:is|are)\s+(?:fine|okay|ok|allowed)|(?:fine|okay|ok)\s+(?:if|to)|(?:don't|do not)\s+mind|(?:may|can)\s+(?:be\s+)?used)\b/;
const escape=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function evidenceForLine(quote,line){
 const clauses=fold(quote).split(/[.;!?,]|\b(?:but|and|de|es)\b/),pattern=new RegExp('(^|[^a-z0-9])'+escape(fold(line))+'(?=$|[^a-z0-9])');
 const matching=clauses.filter(clause=>pattern.test(clause));
 return matching.length?matching:!/[0-9]/.test(quote)?clauses:[];
}
// Requirement removal and permission never become a hard exclusion. Only
// already source-quoted line IDs are transformed; no new line is introduced.
export function normalizeLineEdits(rules){
 const output=[];
 for(const rule of rules){
  if(!lineFields.has(rule.field)||!['set','remove',undefined].includes(rule.operation)){output.push(rule);continue;}
  const values=Array.isArray(rule.value)?rule.value:[rule.value];
  if(!values.length||values.some(value=>typeof value!=='string')){output.push(rule);continue;}
  const unchanged=[];
  for(const value of values){
   const evidence=evidenceForLine(rule.quote,value),withdrawn=evidence.some(s=>withdrawal.test(s)),banned=evidence.some(s=>ban.test(s)),permitted=evidence.some(s=>permission.test(s));
   if(withdrawn)output.push({...rule,field:'requiredLines',operation:'remove',value:[value]});
   if(permitted&&!banned)output.push({...rule,field:'excludedLines',operation:'remove',value:[value]});
   if(banned&&rule.operation!=='remove'){output.push({...rule,field:'excludedLines',operation:'set',value:[value]});continue;}
   if(!withdrawn&&!permitted)unchanged.push(value);
  }
  if(unchanged.length)output.push(rule.operation==='remove'&&rule.field==='requiredLine'?{...rule,field:'requiredLines',value:unchanged}:{...rule,value:Array.isArray(rule.value)?unchanged:unchanged[0]});
 }
 // Compose all removals to a collection before applying replacements. This
 // also prevents duplicate model claims from undoing an earlier removal.
 const groups=new Map(),result=[];
 for(const rule of output){
  if(!lineFields.has(rule.field)||!Array.isArray(rule.value)||rule.value.some(v=>typeof v!=='string')){result.push(rule);continue;}
  const key=rule.field+':'+(rule.operation||'set');
  if(groups.has(key)){const existing=groups.get(key);existing.value=[...new Set([...existing.value,...rule.value])];}
  else{const copy={...rule,value:[...rule.value]};groups.set(key,copy);result.push(copy);}
 }
 return result;
}
const clocks=new Set(['time','arrivalDeadline','departureTime','arriveBy']);
const arrival=/\b(?:arriv\w*|deadline|get there|be there|erkez\w*|odaer\w*)\b|\b(?:by|before|legkesobb)\s+\d/i;
const departure=/\b(?:departure|depart\w*|leav\w*|set off|indul\w*)\b|\bstart(?:ing)?\s+at\s+\d/i;
const neutralLeave=/\bleave\s+(?:everything|anything|all|the rest|it|them|that|(?:the|my|our)\s+(?:rest|walking|limit|limits|settings|constraints|requirements|preferences|clock|time|date))\b[^.!?;,]{0,100}?\b(?:unchanged|alone|as is)\b/g;
function clockInClause(clause,clock){
 return [...clause.matchAll(/\b(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?\b/g)].some(match=>{
  if(clause[match.index-1]==='-'||clause[match.index+match[0].length]==='-')return false;
  let hour=Number(match[1]);if(match[3]==='pm'&&hour<12)hour+=12;if(match[3]==='am'&&hour===12)hour=0;
  return hour<24&&`${String(hour).padStart(2,'0')}:${match[2]||'00'}`===clock;
 });
}
// A clock value and its relation are independent. Neutral clock edits inherit
// the existing relation; explicitly sourced arrival/departure edits replace it.
export function preserveClockRelation(patch,rules,text,previous){
 if(patch.timeWindow!==undefined)return patch;
 const values=[patch.time,patch.arrivalDeadline,patch.departureTime].filter(value=>value!==undefined);
 if(new Set(values).size>1)throw Error('Conflicting clock values in the latest correction');
 const clock=values[0];if(!clock)return patch;
 const quotes=rules.filter(r=>clocks.has(r.field)).map(r=>fold(r.quote));
 const clauses=fold(text).split(/[.!?;,]|\b(?:but|and|de|es)\b/).filter(clause=>clockInClause(clause,clock));
 const evidence=[...quotes,...clauses].map(clause=>clause.replace(neutralLeave,''));
 const hasArrival=evidence.some(s=>arrival.test(s)),hasDeparture=evidence.some(s=>departure.test(s));
 if(hasArrival&&hasDeparture)return patch;
 let role=hasArrival?true:hasDeparture?false:undefined;
 if(role===undefined&&!patch.resetTrip&&!patch.clearFields?.some(k=>['time','arriveBy'].includes(k))&&typeof previous.arriveBy==='boolean')role=previous.arriveBy;
 if(role===undefined)return patch;
 const result={...patch,time:clock,arriveBy:role};delete result.arrivalDeadline;delete result.departureTime;return result;
}
