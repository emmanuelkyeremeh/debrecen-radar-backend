import {clearableFields} from './conversation-state.js';
// Constrained generation supplements, never replaces, application validation.
const string={type:'string'},integer=(min,max)=>({type:'integer',minimum:min,maximum:max});
const modes={type:'array',items:{type:'string',enum:['bus','tram','trolleybus']},maxItems:3};
export const intentSchema={type:'object',additionalProperties:false,properties:{
 originApproximate:{type:'boolean'},fromQuery:{...string,description:'Starting place stated by the user; preserve the user place wording.'},fromEvidence:{...string,description:'Exact quotation from the user identifying their starting point, with its surrounding origin context. Null when no starting place was stated; never quote a destination as an origin.'},toQuery:{...string,description:'Destination stated by the user; preserve the user place wording, including campus or branch qualifiers.'},viaName:string,useLocation:{type:'boolean'},requiredLine:string,requiredLines:{type:'array',items:string,maxItems:6},
 objective:{type:'string',enum:['fastest','longest','leastWalking','fewestTransfers','leastWaiting','latestDeparture']},
 allowedModes:modes,requiredModes:modes,preferredModes:modes,excludedLines:{type:'array',items:string},preferredLines:{type:'array',items:string},
 maxBusRides:integer(0,9),maxTramRides:integer(0,9),maxTrolleybusRides:integer(0,9),minBusRides:integer(0,6),minTramRides:integer(0,6),minTrolleybusRides:integer(0,6),maxTransfers:{...integer(0,8),description:'Maximum changes of vehicle. Zero means direct, no changes, no transfers, átszállás nélkül. Not a bus-ride count.'},
 maxWalk:{...integer(0,2000),description:'TOTAL walking metres'},maxWalkLeg:{...integer(0,2000),description:'Each individual walking leg metres, only if explicitly requested'},
 minTransferMinutes:integer(0,30),maxWaitMinutes:integer(1,180),maxDuration:{...integer(10,240),description:'Total journey budget in minutes'},extraMinutes:integer(0,10),preferLessWalking:{type:'boolean'},date:string,time:string,arriveBy:{type:'boolean'},
 visits:{description:'ALL intermediate visit/pass-through locations in the requested first/then order. Use zero minutes for pass-through. Never put an ordered stop only in viaName.',type:'array',maxItems:3,items:{type:'object',additionalProperties:false,required:['query','stayMinutes'],properties:{query:string,stayMinutes:integer(0,120)}}},unsupported:{type:'string',enum:['accessibility','other']}
}};
intentSchema.properties.resetTrip={type:'boolean',description:'True only when explicitly starting a different complete trip; null otherwise.'};
intentSchema.properties.clearFields={type:'array',items:{type:'string',enum:clearableFields},maxItems:clearableFields.length,description:'Only fields the user explicitly cancels. Null means no cancellations.'};
// Every supported field is available to the model on every request. Null means
// unspecified; application validation removes nulls before constructing a trip.
const countFields=new Set(['time','minBusRides','maxBusRides','minTramRides','maxTramRides','minTrolleybusRides','maxTrolleybusRides']);
const generationProperties=Object.fromEntries(Object.entries(intentSchema.properties).filter(([key])=>!countFields.has(key)));
generationProperties.requiredModes={...modes,description:'Non-numeric include-a-mode requests only. Put ALL numbered mode counts in rideRequirements.'};
generationProperties.rideRequirements={type:'array',maxItems:6,description:'Every numbered ride requirement. Exactly or an unqualified N means exactly; at least N means atLeast; at most N means atMost.',items:{type:'object',additionalProperties:false,required:['mode','comparison','count'],properties:{mode:{type:'string',enum:['bus','tram','trolleybus']},comparison:{type:'string',enum:['exactly','atLeast','atMost']},count:integer(0,6)}}};
delete generationProperties.allowedModes;
generationProperties.excludedModes={...modes,description:'Explicitly forbidden transport, e.g. no trams -> [tram].'};
generationProperties.onlyModes={...modes,description:'Explicit only-mode restriction, e.g. buses only -> [bus]. Null unless explicitly requested.'};
generationProperties.arriveBy={type:'boolean',description:'Only when a deadline was requested without a clock. With an explicit clock use arrivalDeadline instead.'};
generationProperties.arrivalDeadline={type:'string',pattern:'^(?:[01]\\d|2[0-3]):[0-5]\\d$',description:'Actual arrival deadline clock as HH:MM, including the clock from a by/before statement.'};
generationProperties.departureTime={type:'string',pattern:'^(?:[01]\\d|2[0-3]):[0-5]\\d$',description:'Actual requested departure clock as HH:MM.'};
export const generationSchema={type:'object',additionalProperties:false,
 required:Object.keys(generationProperties),
 properties:Object.fromEntries(Object.entries(generationProperties).map(([key,spec])=>[key,{anyOf:[spec,{type:'null'}]}]))
};
