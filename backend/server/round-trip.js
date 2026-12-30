import {applyArrivalDeadline} from './arrival-deadline.js';
const hhmm=s=>`${String(Math.floor(s/3600)%24).padStart(2,'0')}:${String(Math.floor(s/60)%60).padStart(2,'0')}`;
export function computeRoundTrip({router,query,snapshot,now,stayMinutes,outboundRouteId='option-1',arrivalDeadline=null,outboundResult=null}){
 if(!Number.isInteger(stayMinutes)||stayMinutes<0||stayMinutes>240)throw Error('Choose a stay of zero to 240 minutes.');
 if(query.constraints?.arriveBy)throw Error('Round trips currently require a departure time; clarify the outbound departure first.');
 const outbound=applyArrivalDeadline(outboundResult||router.plan(query,snapshot,now),query,arrivalDeadline),index=Number(/^option-([1-9]\d*)$/.exec(outboundRouteId)?.[1])-1;
 if(!outbound.options.length)return {outbound,returnResult:null,returnQuery:null};
 const selected=outbound.options[index];if(!selected)throw Error('Choose an outbound option returned by the latest plan.');
 const start=Math.ceil((selected.arrival+stayMinutes*60)/60)*60,date=new Date(query.date+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+Math.floor(start/86400));
 const returnQuery={from:query.to,to:query.from,date:date.toISOString().slice(0,10),time:hhmm(start),constraints:{...query.constraints,waypoints:[],arriveBy:false}};
 // A user visit belongs to the outbound journey, not automatically to its reverse.
 router.validate(returnQuery);const returnResult=router.plan(returnQuery,snapshot,now);
 return {outbound,returnResult,returnQuery,outboundRouteId,stayMinutes};
}
