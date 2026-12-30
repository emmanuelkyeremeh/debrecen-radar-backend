import {enrichOrganization} from './place-organizations.js';
import {nearbyPlaces} from './place-proximity.js';
import {createSemanticSearch} from './semantic-places.js';
import {canonicalPlaceQuery} from './place-aliases.js';
import {searchLandmarks} from './landmarks.js';
import {searchCatalog,catalogMeta} from './place-catalog.js';
import {rankPlaces,validPlace,matchesPlaceIdentity,navigablePlace} from './place-text.js';
// The bundled city catalogue is the primary source. The remote provider is a
// bounded, cached fallback only, configurable without a frontend release.
export function createPlaceSearch({fetcher=fetch,endpoint=process.env.PHOTON_URL||'https://photon.komoot.io/api/',catalog=searchCatalog,remoteEnabled=process.env.PLACE_REMOTE_FALLBACK!=='false',semanticSearch=createSemanticSearch()}={}) {
 const cache=new Map(),inFlight=new Map();let queue=Promise.resolve(),last=0,pending=0;
 return async function search(query) {
  const q=canonicalPlaceQuery(String(query||'').trim());if(q.length<3||q.length>120)return {places:[]};
  const nearby=nearbyPlaces(q,catalog);if(nearby!==null)return {places:nearby,attribution:'© OpenStreetMap contributors · Local geographic proximity search',catalog:catalogMeta};
  const supported=searchLandmarks(q);if(supported.length)return {places:supported,attribution:'© OpenStreetMap contributors · Supported Debrecen landmarks'};
  const local=catalog(q).filter(p=>navigablePlace(q,p)&&matchesPlaceIdentity(q,p));const strong=rankPlaces(q,local).filter(r=>r.covered);
  if(strong.length)return {places:local,attribution:'© OpenStreetMap contributors · Local place catalogue',catalog:catalogMeta};
  let semantic=[];try{semantic=(await semanticSearch(q)).map(enrichOrganization).filter(p=>navigablePlace(q,p));}catch{}
  const hybrid=[...new Map([...local,...semantic].map(p=>[p.id||p.name+'|'+p.address,p])).values()];
  if(semantic.length)return {places:hybrid,attribution:'© OpenStreetMap contributors · Local hybrid place search',catalog:catalogMeta};
  if(!remoteEnabled)return {places:local,attribution:'© OpenStreetMap contributors · Local place catalogue',catalog:catalogMeta};
  const key=q.toLocaleLowerCase(),cached=cache.get(key);if(cached&&cached.until>Date.now())return cached.result;
  if(inFlight.has(key))return inFlight.get(key);
  const run=async()=>{
   const delay=Math.max(0,1200-(Date.now()-last));if(delay)await new Promise(r=>setTimeout(r,delay));last=Date.now();
   const url=new URL(endpoint);url.search=new URLSearchParams({q,lat:'47.5316',lon:'21.6273',bbox:'21.48,47.43,21.79,47.66',limit:'8'});
   const r=await fetcher(url,{headers:{'User-Agent':'DebrecenRadar/0.1 (occasional fallback place search)'},signal:AbortSignal.timeout(7000)});if(!r.ok)throw new Error('Place search is temporarily unavailable. Search a DKV stop instead.');
   const data=await r.json();const places=(data.features||[]).filter(f=>f.geometry?.type==='Point').map(f=>{
    const p=f.properties||{},[lon,lat]=f.geometry.coordinates;
    return {id:p.osm_id?`osm:${({N:'node',W:'way',R:'relation'}[p.osm_type]||p.osm_type)}/${p.osm_id}`:undefined,name:p.name||[p.street,p.housenumber].filter(Boolean).join(' '),aliases:Object.entries(p).filter(([k])=>/^name:|^alt_name$|^old_name$/.test(k)).flatMap(([,v])=>String(v).split(';')),city:p.city||null,address:[p.street,p.housenumber,p.postcode,p.city||p.district].filter(Boolean).join(', '),lon,lat,kind:p.osm_value||'place',source:'OpenStreetMap'};
   }).map(enrichOrganization).filter(p=>validPlace(p)&&navigablePlace(q,p)&&(!p.city||p.city.toLowerCase()==='debrecen')&&matchesPlaceIdentity(q,p));
   const unique=[...new Map([...local,...places].map(p=>[p.id||p.name+'|'+p.address,p])).values()];
   const result={places:rankPlaces(q,unique).slice(0,12).map(r=>r.candidate),attribution:'© OpenStreetMap contributors · Local catalogue / Photon'};
   if(cache.size>=200)cache.delete(cache.keys().next().value);cache.set(key,{result,until:Date.now()+(places.length?86400000:300000)});return result;
  };
  if(pending>=4){if(local.length)return {places:local};throw new Error('Place search is busy. Please try again in a moment.');}pending++;
  const result=queue.then(run).catch(error=>{if(local.length)return {places:local,partial:true};throw error;}).finally(()=>{pending--;inFlight.delete(key);});queue=result.catch(()=>{});inFlight.set(key,result);return result;
 };
}
