import {seconds} from './gtfs.js';
export function applyArrivalDeadline(result,query,deadline){
 if(!deadline)return result;
 const dayOffset=(Date.parse(deadline.date+'T00:00:00Z')-Date.parse(query.date+'T00:00:00Z'))/86400000;
 const limit=dayOffset*86400+seconds(deadline.time.length===5?deadline.time+':00':deadline.time);
 if(!Number.isFinite(limit))throw Error('Invalid arrival deadline.');
 const options=result.options.filter(o=>o.arrival<=limit);
 return {...result,options,arrivalDeadline:deadline,diagnostics:{...result.diagnostics,...(!options.length?{code:'arrival_deadline',checkedOptions:result.options.length}:{}),arrivalDeadline:deadline},reason:options.length?result.reason:'No route found that leaves at the requested time and meets the arrival deadline in the checked timetable.'};
}
