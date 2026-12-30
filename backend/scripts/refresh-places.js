import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {validPlace,cityBounds} from '../server/place-text.js';
// Manual preparation only. Runtime searches never call Overpass. Accept an
// offline Overpass-compatible JSON export with --input to rebuild reproducibly.
const input=process.argv.indexOf('--input'),root=new URL('../data/places/',import.meta.url);
let raw;
if(input>=0)raw=JSON.parse(await readFile(process.argv[input+1],'utf8'));
else{
 const {south,west,north,east}=cityBounds;
 const query=`[out:json][timeout:60];(nwr["name"](${south},${west},${north},${east});nwr["brand"](${south},${west},${north},${east});nwr["operator"]["landuse"="industrial"](${south},${west},${north},${east});nwr["operator"]["man_made"="works"](${south},${west},${north},${east}););out tags center;`;
 const r=await fetch(process.env.OVERPASS_URL||'https://overpass-api.de/api/interpreter',{method:'POST',body:new URLSearchParams({data:query}),headers:{'User-Agent':'DebrecenRadar/0.1 (manual city place catalogue preparation)'},signal:AbortSignal.timeout(80000)});
 if(!r.ok)throw Error(`Place snapshot HTTP ${r.status}; existing catalogue preserved.`);raw=await r.json();
}
if(raw.remark)throw Error('Incomplete Overpass response; existing catalogue preserved.');
const places=[],seen=new Set();
for(const e of raw.elements||[]){
 const t=e.tags||{},pos=e.center||e,name=t.name||t.brand||t.operator;if(!name||t.boundary||['administrative','political','route','route_master','restriction'].includes(t.type)||t['addr:city']&&t['addr:city']!=='Debrecen')continue;
 const aliases=[...new Set(Object.entries(t).filter(([k])=>/^(?:name(?::[^:]+)?|alt_name|old_name|short_name|official_name|brand|operator)$/.test(k)).flatMap(([,v])=>v.split(';')).map(s=>s.trim()).filter(s=>s&&s!==name))];
 const p={id:`osm:${e.type}/${e.id}`,name,aliases,kind:t.amenity||t.shop||t.leisure||t.tourism||t.healthcare||t.aeroway||t.highway||t.railway||t.office||t.industrial||t.man_made||t.building||t.landuse||'place',city:t['addr:city']||'Debrecen',address:[t['addr:street'],t['addr:housenumber'],t['addr:postcode'],t['addr:city']||'Debrecen'].filter(Boolean).join(', '),lat:pos.lat,lon:pos.lon,source:'OpenStreetMap',position:e.center?'feature-center':'node'};
 if(validPlace(p)&&!seen.has(p.id)){seen.add(p.id);places.push(p);}
}
if(places.length<100)throw Error('Implausibly small catalogue; existing file preserved.');
const meta={source:'OpenStreetMap',license:'ODbL-1.0',attribution:'© OpenStreetMap contributors',licenseUrl:'https://www.openstreetmap.org/copyright',snapshotAt:raw.osm3s?.timestamp_osm_base||null,extractSource:raw.source||'Overpass city snapshot',extractedAt:raw.extractedAt||null,preparedAt:new Date().toISOString(),bounds:cityBounds,count:places.length,coverage:'Named, brand-labelled and operator-labelled OSM facilities within the Debrecen urban-area bounding box; coverage is not exhaustive. Feature centers are approximate destination points.'};
await mkdir(root,{recursive:true});const dest=new URL('debrecen.json',root);await writeFile(new URL('debrecen.json.tmp',root),JSON.stringify({meta,places}));await rename(new URL('debrecen.json.tmp',root),dest);console.log(JSON.stringify({file:fileURLToPath(dest),...meta},null,2));
