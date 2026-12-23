import 'dotenv/config';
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
import { interpretRequest } from './ai.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
// Load local timetable and bundled route geometry at startup.
// Load the root .env as well as a backend-local .env, without exposing either to Vite.
const {config}=await import('dotenv');config({path:path.join(root,'.env'),quiet:true});
let feed;
try {if(process.env.DEMO_MODE==='true')throw new Error('Demo requested');feed=JSON.parse(await readFile(path.join(root,'backend/data/feed.json'),'utf8'));}catch {feed=demoFeed();console.log('DEMO: Original synthetic timetable; run npm run feed:refresh for DKV data.');}
if(!feed.meta.demo)try{const catalog=JSON.parse(await readFile(path.join(root,'backend/geometry/osm-routes.json'),'utf8'));console.log(`Road/track alignments: ${attachAlignments(feed,catalog)} trips`);}catch{console.log('Route geometry unavailable; using labeled stop-to-stop lines.');}
const snapshotPath=path.join(root,'backend/data/vehicles-snapshot.pb');
const router=createRouter(feed),live=createLiveCache(feed,{enabled:!feed.meta.demo&&process.env.ENABLE_LIVE_FEED!=='false',loadSnapshot:()=>readFile(snapshotPath),saveSnapshot:async bytes=>{await writeFile(snapshotPath+'.tmp',bytes);await rename(snapshotPath+'.tmp',snapshotPath);}});
void live(); // Warm the cache immediately; concurrent cold-start requests share this fetch.
const tripUpdates=createTripUpdateCache(feed,{enabled:!feed.meta.demo&&process.env.ENABLE_LIVE_FEED!=='false'});
const app=express();app.disable('x-powered-by');app.use(express.json({limit:'8kb'}));
const stopRoutes=new Map();for(const trip of feed.trips)for(const call of trip.stops){if(!stopRoutes.has(call.stopId))stopRoutes.set(call.stopId,new Set());stopRoutes.get(call.stopId).add(trip.routeId);}
app.get('/api/network',(req,res)=>res.json({stops:feed.stops.map(s=>({...s,routeIds:[...(stopRoutes.get(s.id)||[])]})),routes:feed.routes,meta:feed.meta,aiAvailable:!!(process.env.CLOUDFLARE_ACCOUNT_ID&&process.env.CLOUDFLARE_API_TOKEN),landmarks:[{name:'Great Church · Nagytemplom',lat:47.5325,lon:21.6244},{name:'University main building',lat:47.5538,lon:21.6212},{name:'Nagyerdei Stadium',lat:47.5545,lon:21.6339},{name:'Debrecen Airport',lat:47.489,lon:21.616}]}));
app.get('/api/vehicles',async(req,res,next)=>{try{res.set('Cache-Control','no-store');res.json(await live());}catch(e){next(e);}});
app.post('/api/plan',async(req,res,next)=>{try{const snapshot=await tripUpdates();res.set('Cache-Control','no-store');res.json(router.plan(req.body,snapshot));}catch(e){next(e);}});
const searchPlaces=createPlaceSearch();
app.get('/api/places',async(req,res,next)=>{try{res.json(await searchPlaces(req.query.q));}catch(e){next(e);}});
let aiBusy=false,lastAi=0;
app.post('/api/interpret',async(req,res,next)=>{try{if(aiBusy||Date.now()-lastAi<5000)return res.status(429).json({error:'Please wait a few seconds before another preference request.'});aiBusy=true;lastAi=Date.now();res.json(await interpretRequest(req.body.text,feed,c=>router.validate({from:feed.stops[0].id,to:feed.stops[1].id,date:'2026-12-23',time:'12:00',constraints:c})));}catch(e){next(e);}finally{aiBusy=false;}});
app.use('/api',(req,res)=>res.status(404).json({error:'Unknown API endpoint.'}));
app.use(express.static(path.join(root,'frontend/dist')));
app.get('/{*path}',(req,res)=>res.sendFile(path.join(root,'frontend/dist/index.html')));
app.use((err,req,res,next)=>{console.error(err.message);res.status(400).json({error:err.type==='entity.parse.failed'?'Invalid JSON request.':err.message||'Request failed.'});});
const port=process.env.PORT||3001;app.listen(port,'127.0.0.1',()=>console.log(`Debrecen Radar API: http://127.0.0.1:${port} · ${feed.stops.length} stops · ${feed.meta.demo?'DEMO':'DKV timetable'}`));
