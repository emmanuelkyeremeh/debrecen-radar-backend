// Persisted records can be reloaded after eviction. In-memory-only agents retain
// their existing count policy because there is no durable copy to reload.
export function createRecordCache({persistent=false,maxEntries=100,maxBytes=8*1024*1024}={}) {
 const entries=new Map();let bytes=0;
 function remove(key){const entry=entries.get(key);if(!entry)return false;bytes-=entry.bytes;return entries.delete(key);}
 return {
  has:key=>entries.has(key),
  get(key){const entry=entries.get(key);if(!entry)return undefined;entries.delete(key);entries.set(key,entry);return entry.value;},
  set(key,value){remove(key);const size=persistent?Buffer.byteLength(JSON.stringify(value)):0;
   // An oversized durable record is used by the caller but not retained.
   if(persistent&&size>maxBytes)return;
   entries.set(key,{value,bytes:size});bytes+=size;
   while(entries.size>maxEntries||(persistent&&bytes>maxBytes))remove(entries.keys().next().value);
  },
  get size(){return entries.size;},get bytes(){return bytes;}
 };
}
