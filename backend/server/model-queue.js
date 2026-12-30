// Bound provider concurrency without immediately rejecting a short traffic burst.
// This is an internal work queue, not a per-user prompt allowance.
export function createModelQueue(worker,{concurrency=2,maxWaiting=6,timeout=30000}={}){
 let active=0;const waiting=[];
 const acquire=()=>{
  if(active<concurrency){active++;return Promise.resolve();}
  if(waiting.length>=maxWaiting)return Promise.reject(Error('Trip descriptions are busy. Try again in a moment, or plan manually.'));
  return new Promise((resolve,reject)=>{
   const entry={resolve:()=>{clearTimeout(entry.timer);resolve();}};
   entry.timer=setTimeout(()=>{const index=waiting.indexOf(entry);if(index>=0)waiting.splice(index,1);reject(Error('Trip descriptions are busy. Try again in a moment, or plan manually.'));},timeout);waiting.push(entry);
  });
 };
 return async(...args)=>{
  await acquire();try{return await worker(...args);}finally{
   const next=waiting.shift();if(next)next.resolve();else active--;
  }
 };
}
