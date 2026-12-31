import {createConversationAgent} from './conversation-agent.js';
import {createConversationClient} from './conversation-client.js';
import {createPlaceDiscovery} from './place-discovery.js';
import {AsyncLocalStorage} from 'node:async_hooks';
import {createQuota} from './anonymous-quota.js';
import 'dotenv/config';
import {createResourceMonitor,containerLimits} from './resources.js';
import {attachAlignments} from './alignments.js';
import {createTripUpdateCache} from './trip-updates.js';
import express from 'express';
import { readFile,writeFile,rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createPlaceSearch } from './places.js';
import { demoFeed } from './demo.js';
import { createRouter } from './router.js';
import { createLiveCache } from './live.js';
import { createInterpreter,aiConfigured,aiConfiguration } from './ai.js';
const backendRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
// Load local timetable and bundled route geometry at startup.
// Load server-local credentials; no sibling folders are used.
const {config}=await import('dotenv');config({path:path.join(backendRoot,'.env'),quiet:true});
const resources=createResourceMonitor({token:process.env.METRICS_TOKEN||'',logMs:process.env.METRICS_LOG_INTERVAL_SECONDS==='0'?0:Math.max(10,Number(process.env.METRICS_LOG_INTERVAL_SECONDS)||60)*1000,limits:await containerLimits()});
let feed;
try {if(process.env.DEMO_MODE==='true')throw new Error('Demo requested');const json=await readFile(path.join(backendRoot,'data/feed.json'),'utf8');feed=resources.measureSync('feed_load',()=>JSON.parse(json));}catch {feed=demoFeed();console.log('DEMO: Original synthetic timetable; run npm run feed:refresh for DKV data.');}
if(!feed.meta.demo)try{const catalog=JSON.parse(await readFile(path.join(backendRoot,'geometry/osm-routes.json'),'utf8'));console.log(`Road/track alignments: ${attachAlignments(feed,catalog)} trips`);}catch{console.log('Route geometry unavailable; using labeled stop-to-stop lines.');}
const snapshotPath=path.join(backendRoot,'data/vehicles-snapshot.pb');
const router=resources.measureSync('router_init',()=>createRouter(feed)),live=createLiveCache(feed,{enabled:!feed.meta.demo&&process.env.ENABLE_LIVE_FEED!=='false',loadSnapshot:()=>readFile(snapshotPath),saveSnapshot:async bytes=>{await writeFile(snapshotPath+'.tmp',bytes);await rename(snapshotPath+'.tmp',snapshotPath);}});
void live(); // Warm the cache immediately; concurrent cold-start requests share this fetch.
const tripUpdates=createTripUpdateCache(feed,{enabled:!feed.meta.demo&&process.env.ENABLE_LIVE_FEED!=='false'});
const agentEnabled=process.env.AI_ARCHITECTURE==='agent'&&aiConfiguration().provider==='nvidia';
const app=express();app.disable('x-powered-by');
app.use(resources.middleware);
app.get('/internal/resources',resources.handler);
const allowedOrigins=new Set((process.env.FRONTEND_ORIGINS||'http://localhost:5173,http://127.0.0.1:5173').split(',').map(s=>s.trim()).filter(Boolean));
app.use((req,res,next)=>{const origin=req.headers.origin;if(origin){if(!allowedOrigins.has(origin))return res.status(403).json({error:'Origin is not allowed.'});res.set('Access-Control-Allow-Origin',origin);res.vary('Origin');res.set('Access-Control-Allow-Methods','GET,POST,OPTIONS');res.set('Access-Control-Allow-Headers','Content-Type, Authorization');}if(req.method==='OPTIONS')return res.sendStatus(204);next();});
app.use(express.json({limit:'32kb'}));
const stopRoutes=new Map();for(const trip of feed.trips)for(const call of trip.stops){if(!stopRoutes.has(call.stopId))stopRoutes.set(call.stopId,new Set());stopRoutes.get(call.stopId).add(trip.routeId);}
app.get('/api/network',(req,res)=>res.json({stops:feed.stops.map(s=>({...s,routeIds:[...(stopRoutes.get(s.id)||[])]})),routes:feed.routes,meta:feed.meta,aiArchitecture:agentEnabled?'agent':'interpreter',aiAvailable:aiConfigured(),aiProvider:aiConfiguration().provider,aiModel:aiConfiguration().model,landmarks:[{name:'Great Church · Nagytemplom',lat:47.5325,lon:21.6244},{name:'University main building',lat:47.5538,lon:21.6212},{name:'Nagyerdei Stadium',lat:47.5545,lon:21.6339},{name:'Debrecen Airport',lat:47.489,lon:21.616}]}));
app.get('/api/vehicles',async(req,res,next)=>{try{res.set('Cache-Control','no-store');res.json(await live());}catch(e){next(e);}});
app.post('/api/service-options',(req,res,next)=>{try{res.set('Cache-Control','no-store');res.json(resources.measureSync('service_options',()=>router.serviceOptions(req.body)));}catch(e){next(e);}});
app.post('/api/plan',async(req,res,next)=>{try{const snapshot=await tripUpdates();res.set('Cache-Control','no-store');res.json(resources.measureSync('route_plan',()=>router.plan(req.body,snapshot)));}catch(e){next(e);}});
const searchPlaces=createPlaceSearch();
app.get('/api/places',async(req,res,next)=>{try{res.json(await searchPlaces(req.query.q));}catch(e){next(e);}});
const turnUsage=new AsyncLocalStorage();
const quota=createQuota({directory:process.env.NVIDIA_QUOTA_DIRECTORY||path.join(backendRoot,'data/private')});
const bearer=req=>String(req.headers.authorization||'').replace(/^Bearer /,'');
app.post('/api/session',(req,res)=>{res.set('Cache-Control','no-store');res.json(quota.session(bearer(req)));});
const interpretSearch=['nvidia','gemini'].includes(aiConfiguration().provider)?createPlaceSearch({remoteEnabled:false,semanticSearch:async()=>[]}):searchPlaces;
const interpretRequest=createInterpreter({searchPlaces:interpretSearch,placeDiscovery:process.env.AI_PLACE_TOOLS==='false'?undefined:createPlaceDiscovery(),onUsage:usage=>{resources.recordModel(usage);if(['nvidia','gemini'].includes(usage.provider)&&turnUsage.getStore())turnUsage.getStore().calls++;},fetcher:(...args)=>resources.measureAsync('ai_provider',()=>fetch(...args))});
const agentRequest=agentEnabled?createConversationAgent({feed,router,searchPlaces:interpretSearch,live,tripUpdates,directory:path.join(backendRoot,'data/private/conversations'),request:createConversationClient({onUsage:usage=>{resources.recordModel(usage);if(turnUsage.getStore())turnUsage.getStore().calls++;},fetcher:(...args)=>resources.measureAsync('ai_provider',()=>fetch(...args))})}):null;
app.post('/api/route-selection',async(req,res,next)=>{try{if(!agentRequest)return res.status(503).json({error:'The conversational assistant is not configured.'});const owner=quota.validate(bearer(req));res.set('Cache-Control','no-store');res.json(await agentRequest.selectRoute(req.body,owner));}catch(error){next(error);}});
app.post('/api/chat',async(req,res,next)=>{
 let reservation,heartbeat;const usage={calls:0};let streaming=false;
 const send=event=>{if(!res.destroyed&&!res.writableEnded)res.write(JSON.stringify(event)+'\n');};
 try{
  if(!agentRequest)return res.status(503).json({error:'The conversational assistant is not configured.'});
  reservation=quota.begin(bearer(req));
  streaming=String(req.headers.accept||'').includes('application/x-ndjson');
  if(streaming){res.set({'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'});res.flushHeaders();heartbeat=setInterval(()=>send({type:'heartbeat'}),10000);}
  const result=await turnUsage.run(usage,()=>agentRequest(req.body,bearer(req),data=>{if(streaming)send({type:'progress',data});}));
  const allowance=reservation.finish(usage.calls>0),data={...result,quota:allowance};
  if(streaming){send({type:'result',data});res.end();}else{res.set('Cache-Control','no-store');res.json(data);}
 }catch(error){
  const allowance=reservation?.finish(usage.calls>0);
  if(streaming){send({type:'error',error:error.message,status:error.status||400,retryAt:error.retryAt,quota:allowance});res.end();}else next(error);
 }finally{clearInterval(heartbeat);}
});
app.post('/api/interpret',async(req,res,next)=>{let reservation;const usage={calls:0};try{
 if(agentEnabled)return res.status(409).json({error:'The conversational assistant has been upgraded. Refresh this page to use it.'});
 if(['nvidia','gemini'].includes(aiConfiguration().provider))reservation=quota.begin(bearer(req));
 const result=await turnUsage.run(usage,()=>interpretRequest(req.body.text,feed,req.body.context));
 const allowance=reservation?.finish(usage.calls>0&&result.available!==false);
 res.set('Cache-Control','no-store');res.json({...result,...(allowance?{quota:allowance}:{})});
 }catch(e){reservation?.finish(false);if(e.quota)res.set('Retry-After',String(Math.max(1,Math.ceil((Date.parse(e.quota.resetAt)-Date.now())/1000))));next(e);}});
app.use('/api',(req,res)=>res.status(404).json({error:'Unknown API endpoint.'}));
app.get('/',(_req,res)=>res.json({ok:true,service:'Debrecen Radar API',health:'/health'}));
app.get('/health',(_req,res)=>res.json({ok:true}));
app.use((err,req,res,next)=>{console.error(err.message);if(err.retryAt)res.set('Retry-After',String(Math.max(1,Math.ceil((err.retryAt-Date.now())/1000))));res.status(err.status||400).json({...(err.quota?{quota:err.quota}:{}),error:err.type==='entity.parse.failed'?'Invalid JSON request.':err.message||'Request failed.'});});
const port=process.env.PORT||3001;app.listen(port,process.env.HOST||'127.0.0.1',()=>console.log(`Debrecen Radar API: http://127.0.0.1:${port} · ${feed.stops.length} stops · ${feed.meta.demo?'DEMO':'DKV timetable'}`));
