// A bounded outing is distinct from a single departure or arrival clock.
const clock=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
export function validTimeWindow(value){return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===2&&Object.keys(value).every(k=>['start','end'].includes(k))&&clock.test(value.start)&&clock.test(value.end);}
export function windowMinutes(value){if(!validTimeWindow(value))throw Error('Invalid time window');const minutes=s=>Number(s.slice(0,2))*60+Number(s.slice(3));return (minutes(value.end)-minutes(value.start)+1440)%1440;}
export function applyTimeWindow(intent){
 if(intent.timeWindow===undefined)return intent;
 if(!validTimeWindow(intent.timeWindow))throw Error('Invalid time window');
 const next={...intent,time:intent.timeWindow.start,arriveBy:false};
 if(next.objective==='latestDeparture')delete next.objective;
 return next;
}
export function windowConstraints(intent){
 if(!intent.timeWindow)return {};
 const duration=windowMinutes(intent.timeWindow);
 // The clarification layer requests a narrower window before routing if this
 // exceeds the router's supported horizon. Never silently truncate it.
 if(duration<10||duration>240)return {};
 return {maxDuration:Math.min(duration,intent.maxDuration??duration),arriveBy:false};
}
