// Original synthetic CC0 fixture. These are illustrative services, never real departures.
export function demoFeed() {
  const stops = [
    ['station','Nagyállomás',47.5191,21.6286],['petofi','Petőfi tér',47.5213,21.6277],['kossuth','Kossuth tér',47.5315,21.6242],['kalvin','Kálvin tér',47.5348,21.6247],['plaza','Debrecen Plaza',47.5366,21.6244],['bem','Bem tér',47.5445,21.6244],['university','Egyetem',47.5533,21.6215],['klinika','Klinikák',47.5565,21.6316],['doboz','Dobozi lakótelep',47.5354,21.653],['tocos','Tócóskert',47.5208,21.5947],['segen','Segner tér',47.5301,21.6136],['malom','Malompark',47.5455,21.6092],['airport','Airport terminal',47.489,21.616]
  ].map(([id,name,lat,lon]) => ({id,name,lat,lon}));
  const lines = [ ['demo-1','1','tram',['station','petofi','kossuth','kalvin','bem','university','klinika'],[0,2,6,8,13,19,23]], ['demo-2','2','tram',['station','petofi','kossuth','kalvin','plaza','malom','university'],[0,2,6,8,10,19,25]], ['demo-10','10','bus',['station','segen','malom','university'],[0,7,15,22]], ['demo-5','5','trolleybus',['tocos','segen','kossuth','doboz'],[0,10,16,27]], ['demo-A','Airport','bus',['airport','station'],[0,15]] ];
  const routes = lines.map(([id,name,mode]) => ({id,name,mode,longName:'Illustrative service'}));
  const trips=[];
  for (const [routeId,, ,ids,offsets] of lines) for (let departure=5*3600; departure<24*3600; departure+=15*60) for (const reverse of [false,true]) {
    const order=reverse ? [...ids].reverse():ids;
    const times=reverse ? offsets.map((_,i)=>offsets.at(-1)-offsets[offsets.length-1-i]):offsets;
    trips.push({id:`${routeId}-${departure}-${reverse}`,routeId,serviceId:'demo',headsign:stops.find(s=>s.id===order.at(-1)).name,stops:order.map((stopId,i)=>({stopId,arrival:departure+times[i]*60,departure:departure+times[i]*60,sequence:i,pickup:true,dropoff:true}))});
  }
  return {meta:{demo:true,agency:'Original synthetic demo · CC0',startDate:'20200101',endDate:'20991231',fetchedAt:new Date().toISOString(),shapes:false,reuse:'Original synthetic fixture, CC0. Not a real DKV timetable.'},stops,routes,trips,dates:[],calendar:[{service_id:'demo',start_date:'20200101',end_date:'20991231',monday:'1',tuesday:'1',wednesday:'1',thursday:'1',friday:'1',saturday:'1',sunday:'1'}]};
}
