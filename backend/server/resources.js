import {performance, monitorEventLoopDelay, PerformanceObserver} from 'node:perf_hooks';
import {readFile} from 'node:fs/promises';
import {timingSafeEqual, createHash} from 'node:crypto';
import os from 'node:os';

const ROUTES = new Set(['/api/network','/api/vehicles','/api/plan','/api/service-options','/api/places','/api/interpret','/api/chat','/health']);
const BUCKETS = [5,10,25,50,100,250,500,1000,2500,5000,10000,30000,60000];
const fixed = value => Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
const mib = bytes => fixed(bytes / 1048576);
const aggregate = () => ({count:0,errors:0,totalMs:0,maxMs:0,cpuMs:0,buckets:Array(BUCKETS.length+1).fill(0)});
function add(stats, ms, error=false, cpuMs=0) {
  stats.count++; stats.errors+=Number(error); stats.totalMs+=ms; stats.maxMs=Math.max(stats.maxMs,ms); stats.cpuMs+=cpuMs;
  const index=BUCKETS.findIndex(bound=>ms<=bound);stats.buckets[index<0?BUCKETS.length:index]++;
}
function summary(stats) {
  let cumulative=0, p95=0;
  if(stats.count)for(let i=0;i<stats.buckets.length;i++){cumulative+=stats.buckets[i];if(cumulative>=Math.ceil(stats.count*.95)){p95=BUCKETS[i]??stats.maxMs;break;}}
  return {count:stats.count,errors:stats.errors,meanMs:fixed(stats.totalMs/(stats.count||1)),maxMs:fixed(stats.maxMs),p95UpperBoundMs:fixed(p95),cpuMs:fixed(stats.cpuMs)};
}
async function textFile(path) {try{return (await readFile(path,'utf8')).trim();}catch{return '';}}
export async function containerLimits() {
  if(process.platform!=='linux')return {source:'host',memoryMiB:null,cpuCores:null};
  const [memory2,cpu2,memory1,quota1,period1]=await Promise.all([
    textFile('/sys/fs/cgroup/memory.max'),textFile('/sys/fs/cgroup/cpu.max'),
    textFile('/sys/fs/cgroup/memory/memory.limit_in_bytes'),textFile('/sys/fs/cgroup/cpu/cpu.cfs_quota_us'),textFile('/sys/fs/cgroup/cpu/cpu.cfs_period_us')
  ]);
  const memory=Number(memory2||memory1),[quota,period]=(cpu2||`${quota1} ${period1}`).split(/\s+/).map(Number);
  return {source:'cgroup',memoryMiB:memory>0&&memory<2**60?mib(memory):null,cpuCores:quota>0&&period>0?fixed(quota/period):null};
}

// Bounded, process-local operational metrics. Never store URLs, prompts, IPs or credentials.
export function createResourceMonitor({token='',sampleMs=10000,logMs=60000,logger=console.log,limits={},historySize=360}={}) {
  const started=performance.now(), startedAt=new Date().toISOString();
  const requests=new Map(), operations=new Map(), models=new Map(), history=[];
  const initialCpu=process.cpuUsage();let lastCpu=initialCpu,lastAt=started;
  let lastElu=performance.eventLoopUtilization();
  let activeRequests=0,peakActiveRequests=0,peakRss=0,peakHeap=0,peakExternal=0;
  let gcCount=0,gcMs=0,peakEventLoopDelayMs=0,interval;
  const delay=monitorEventLoopDelay({resolution:20});delay.enable();
  const gc=new PerformanceObserver(list=>{for(const entry of list.getEntries()){gcCount++;gcMs+=entry.duration;}});gc.observe({entryTypes:['gc']});
  const captureMemory=()=>{
    const m=process.memoryUsage();peakRss=Math.max(peakRss,m.rss);peakHeap=Math.max(peakHeap,m.heapUsed);peakExternal=Math.max(peakExternal,m.external);
    // maxRSS is KiB on every platform supported by Node, including macOS.
    const lifetimePeak=process.resourceUsage().maxRSS*1024;
    return {rssMiB:mib(m.rss),heapUsedMiB:mib(m.heapUsed),heapTotalMiB:mib(m.heapTotal),externalMiB:mib(m.external),arrayBuffersMiB:mib(m.arrayBuffers),peakRssMiB:mib(Math.max(peakRss,lifetimePeak)),peakHeapUsedMiB:mib(peakHeap),peakExternalMiB:mib(peakExternal)};
  };
  let current;
  function sample() {
    const at=performance.now(),cpu=process.cpuUsage(),elapsed=Math.max(1,at-lastAt),cpuMs=(cpu.user-lastCpu.user+cpu.system-lastCpu.system)/1000;
    const elu=performance.eventLoopUtilization(),delta=performance.eventLoopUtilization(elu,lastElu);
    current={at:new Date().toISOString(),intervalMs:fixed(elapsed),memory:captureMemory(),cpu:{percentOfOneCore:fixed(cpuMs/elapsed*100),intervalCpuMs:fixed(cpuMs),totalCpuMs:fixed((cpu.user-initialCpu.user+cpu.system-initialCpu.system)/1000)},eventLoop:{utilizationPercent:fixed(delta.utilization*100),delayMeanMs:fixed(delay.mean/1e6),delayP95Ms:fixed(delay.percentile(95)/1e6),delayMaxMs:fixed(delay.max/1e6)}};
    peakEventLoopDelayMs=Math.max(peakEventLoopDelayMs,current.eventLoop.delayMaxMs);current.eventLoop.peakDelayMs=peakEventLoopDelayMs;
    lastAt=at;lastCpu=cpu;lastElu=elu;delay.reset();
    history.push(current);if(history.length>historySize)history.shift();return current;
  }
  sample();interval=setInterval(sample,Math.max(100,sampleMs));interval.unref();
  function snapshot({includeHistory=true}={}) {
    return {version:1,startedAt,uptimeSeconds:fixed((performance.now()-started)/1000),pid:process.pid,runtime:process.version,platform:process.platform,hostLogicalCpus:os.availableParallelism(),containerLimits:limits,current:{...current,memory:captureMemory()},activeRequests,peakActiveRequests,gc:{count:gcCount,totalMs:fixed(gcMs)},requests:Object.fromEntries([...requests].map(([key,value])=>[key,summary(value)])),operations:Object.fromEntries([...operations].map(([key,value])=>[key,summary(value)])),models:Object.fromEntries([...models].map(([key,value])=>[key,{calls:value.count,promptTokens:value.promptTokens||0,completionTokens:value.completionTokens||0}])),...(includeHistory?{history:[...history]}:{}),notes:['CPU percent uses one core as 100%; multiple cores can exceed 100%.','Memory peaks include Node lifetime maxRSS; heap peaks are sampled. External/array-buffer memory overlaps and must not be added to RSS.','Request durations include waiting and queueing. Only synchronous operations receive process CPU attribution.','Counters reset on restart and describe this process only. Request p95 is a histogram upper bound.','History is bounded. Container limits are best-effort; null means unavailable or unlimited.']};
  }
  const logTimer=logMs>0?setInterval(()=>logger(JSON.stringify({event:'backend_resources',...snapshot({includeHistory:false})})),Math.max(1000,logMs)):null;logTimer?.unref();
  return {
    sample,snapshot,
    middleware(req,res,next) {
      if(req.path==='/internal/resources')return next();
      const key=`${['GET','POST','OPTIONS'].includes(req.method)?req.method:'OTHER'} ${ROUTES.has(req.path)?req.path:'other'}`;
      const stats=requests.get(key)||aggregate();requests.set(key,stats);
      const began=performance.now();activeRequests++;peakActiveRequests=Math.max(peakActiveRequests,activeRequests);let done=false;
      const finish=()=>{if(done)return;done=true;activeRequests--;add(stats,performance.now()-began,res.statusCode>=400||!res.writableFinished);captureMemory();};
      res.once('finish',finish);res.once('close',finish);next();
    },
    measureSync(name,work) {
      if(!['feed_load','router_init','route_plan','service_options'].includes(name))name='other';
      const stats=operations.get(name)||aggregate();operations.set(name,stats);
      const began=performance.now(),cpu=process.cpuUsage();let error=false;
      try{return work();}catch(e){error=true;throw e;}finally{const spent=process.cpuUsage(cpu);add(stats,performance.now()-began,error,(spent.user+spent.system)/1000);captureMemory();}
    },
    async measureAsync(name,work) {
      if(name!=='ai_provider')name='other_async';
      const stats=operations.get(name)||aggregate();operations.set(name,stats);
      const began=performance.now();let error=false;
      try{const result=await work();error=result?.ok===false;return result;}catch(e){error=true;throw e;}finally{add(stats,performance.now()-began,error);}
    },
    recordModel({model,stage,usage={}}) {
      // Only a bounded number of provider/stage combinations, never user-supplied values.
      let key=`${String(model).slice(0,100)}:${String(stage).slice(0,60)}`;if(!models.has(key)&&models.size>=24)key='other';
      const stats=models.get(key)||aggregate();models.set(key,stats);add(stats,0);
      stats.promptTokens=(stats.promptTokens||0)+(Number(usage.prompt_tokens??usage.input_tokens)||0);
      stats.completionTokens=(stats.completionTokens||0)+(Number(usage.completion_tokens??usage.output_tokens)||0);
    },
    handler(req,res) {
      res.set('Cache-Control','no-store');
      if(token.length<24)return res.sendStatus(404);
      const supplied=String(req.headers.authorization||'');
      const digest=value=>createHash('sha256').update(value).digest();
      if(!timingSafeEqual(digest(supplied),digest(`Bearer ${token}`)))return res.sendStatus(401);
      // Refresh CPU and event-loop statistics at read time; polling cannot create unbounded history.
      sample();return res.json(snapshot());
    },
    close(){clearInterval(interval);clearInterval(logTimer);delay.disable();gc.disconnect();}
  };
}
