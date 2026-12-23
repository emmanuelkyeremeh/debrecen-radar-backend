// Occasional hackathon searches only. Endpoint can be replaced without a frontend release.
export function createPlaceSearch({fetcher=fetch,endpoint=process.env.PHOTON_URL||'https://photon.komoot.io/api/'}={}) {
 const cache=new Map();let queue=Promise.resolve(),last=0,pending=0;
 return async function search(query) {
  const q=String(query||'').trim();if(q.length<3||q.length>120)return {places:[]};
  const key=q.toLocaleLowerCase();if(cache.has(key))return cache.get(key);
  const run=async()=>{if(cache.has(key))return cache.get(key);const delay=Math.max(0,1200-(Date.now()-last));if(delay)await new Promise(r=>setTimeout(r,delay));last=Date.now();
   const url=new URL(endpoint);url.search=new URLSearchParams({q,lat:'47.5316',lon:'21.6273',bbox:'21.3,47.3,22,47.8',limit:'8'});
   const r=await fetcher(url,{headers:{'User-Agent':'DebrecenRadar/0.1 (local hackathon transit planner)'},signal:AbortSignal.timeout(7000)});if(!r.ok)throw new Error('Place search is temporarily unavailable. Search a DKV stop instead.');
   const data=await r.json();const places=(data.features||[]).filter(f=>f.geometry?.type==='Point').map(f=>{const p=f.properties,[lon,lat]=f.geometry.coordinates;return {name:p.name||[p.street,p.housenumber].filter(Boolean).join(' '),city:p.city||null,address:[p.street,p.housenumber,p.postcode,p.city||p.district].filter(Boolean).join(', '),lon,lat,kind:p.osm_value||'place'};}).filter(p=>p.name&&(!p.city||p.city.toLowerCase()==='debrecen')&&p.lat>=47.3&&p.lat<=47.8&&p.lon>=21.3&&p.lon<=22);
   const unique=[...new Map(places.map(p=>[p.name+'|'+p.address,p])).values()];
   const result={places:unique,attribution:'© OpenStreetMap contributors · Photon'};if(cache.size>=200)cache.delete(cache.keys().next().value);cache.set(key,result);return result;};
  if(pending>=4)throw new Error('Place search is busy. Please try again in a moment.');pending++;
  const result=queue.then(run).finally(()=>pending--);queue=result.catch(()=>{});return result;
 };
}
