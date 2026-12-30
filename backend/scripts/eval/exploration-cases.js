// Capability-level coverage: bounded discovery, missing endpoints, language,
// corrections, exclusions and the planner's supported time horizon.
export function explorationCases(P){
 const make=(id,turns)=>({id,category:'exploration',family:id,type:'MFT',turns:turns.map(([text,expect])=>({text,expect}))});
 const bounds={time:'10:00',constraints:{maxDuration:180},absent:['constraints.autoDuration']};
 return [
  make('exploration-window-dialogue',[
   ['Between 10am tomorrow and 1pm tomorrow, I want to explore debrecen. which buses do you recommend?',{...bounds,pending:'from',noFrom:true,noTo:true,absent:[...bounds.absent,'intent.allowedModes','intent.requiredModes','intent.minBusRides','intent.maxBusRides']}],
   ['Campus Hotel. Buses only, please.',{...bounds,pending:'to',fromId:P.hotel,noTo:true,constraints:{maxDuration:180,allowedModes:['bus']}}],
   ['Bring me back to Campus Hotel at the end.',{...bounds,ready:true,fromId:P.hotel,toId:P.hotel,constraints:{maxDuration:180,allowedModes:['bus']}}]
  ]),
  make('bounded-point-to-point-window',[
   ['Tomorrow I can leave Campus Hotel at 09:30 and need to be at Forum by 11:00. No sightseeing, just get me there.',{ready:true,fromId:P.hotel,toId:P.forum,time:'09:30',constraints:{maxDuration:90},notObjective:'longest'}]
  ]),
  make('exploration-window-start-correction',[
   ['Tomorrow, explore by bus from Campus Hotel to Forum between 10am and 1pm.',{...bounds,ready:true,fromId:P.hotel,toId:P.forum}],
   ['Actually start at 11am. Keep the 1pm finish.',{ready:true,fromId:P.hotel,toId:P.forum,time:'11:00',constraints:{maxDuration:120},absent:['constraints.autoDuration']}]
  ]),
  make('exploration-window-hungarian',[
   ['Holnap 10 és 13 óra között szeretnék várost nézni Debrecenben. Melyik buszt ajánlod?',{...bounds,pending:'from',noFrom:true,noTo:true}]
  ]),
  make('exploration-window-too-long',[
   ['I want to explore Debrecen tomorrow from 10am until 4pm.',{pending:'time',noFrom:true,noTo:true,notReady:true}]
  ]),
  make('exploration-no-window-no-endpoints',[
   ['Can you suggest a bus trip to explore Debrecen? I have not decided where to start or finish.',{pending:'from',noFrom:true,noTo:true,noOutside:true}]
  ]),
  make('deadline-without-exploration',[
   ['Campus Hotel to Forum, arrive by 1pm tomorrow. No sightseeing or detours.',{ready:true,fromId:P.hotel,toId:P.forum,time:'13:00',constraints:{arriveBy:true},notObjective:'longest',absent:['intent.timeWindow']}]
  ])
 ];
}
