import 'dotenv/config';
import {writeFile,readFile,rename} from 'node:fs/promises';
import {catalogRecords} from '../server/place-catalog.js';
import {createEmbedder,embeddingModel,placeDocument,corpusHash} from '../server/semantic-places.js';
const dir=new URL('../data/places/',import.meta.url),checkpoint=new URL('semantic-build.json',dir),hash=corpusHash(catalogRecords);
let state;try{state=JSON.parse(await readFile(checkpoint,'utf8'));}catch{}
if(state?.hash!==hash)state={hash,ids:[],vectors:[],neurons:0};
// Embedding responses may omit usage. Track a labelled estimate as well so
// missing telemetry cannot turn the build budget into an unbounded loop.
const estimate=()=>Math.ceil((catalogRecords.slice(0,state.ids.length).reduce((n,p)=>n+Buffer.byteLength(placeDocument(p)),0)/3+state.ids.length*8)*.001073);
const embed=createEmbedder({onUsage:({usage})=>{state.neurons+=Number(usage.neurons)||0;}});
for(let i=state.ids.length;i<catalogRecords.length;i+=64){
 if(Math.max(state.neurons,estimate())>600)throw Error('Embedding build budget reached; rerun after daily reset.');
 const batch=catalogRecords.slice(i,i+64),vectors=await embed(batch.map(placeDocument));
 for(let k=0;k<batch.length;k++){const v=vectors[k],max=Math.max(...v.map(Math.abs));state.ids.push(batch[k].id);state.vectors.push(v.map(x=>Math.max(-127,Math.min(127,Math.round(x/max*127)))));}
 await writeFile(checkpoint,JSON.stringify(state));if(i%640===0)console.log(JSON.stringify({indexed:state.ids.length,total:catalogRecords.length,reportedNeurons:state.neurons,estimatedNeurons:estimate()}));
}
const dimensions=state.vectors[0].length,meta={model:embeddingModel,hash,dimensions,ids:state.ids};
await writeFile(new URL('semantic.i8.tmp',dir),Buffer.from(Int8Array.from(state.vectors.flat()).buffer));await rename(new URL('semantic.i8.tmp',dir),new URL('semantic.i8',dir));
await writeFile(new URL('semantic.json.tmp',dir),JSON.stringify(meta));await rename(new URL('semantic.json.tmp',dir),new URL('semantic.json',dir));
console.log(JSON.stringify({indexed:state.ids.length,reportedNeurons:state.neurons,estimatedNeurons:estimate(),complete:true}));
