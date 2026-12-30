// A model's approximate-position flag needs source evidence. A valid place
// name alone never proves that the rider is somewhere near it.
const fold=s=>String(s||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[’']/g,"'");
const uncertain=/\b(?:somewhere|roughly|approximately|not sure|unsure|might be|may be|maybe|not (?:actually |exactly )?at|valahol|nem tudom|bizonytalan|nagyjabol|korulbelul|talan)\b/;
const before=/\b(?:near|around|close to|next to|by|beside|opposite|nearby|vicinity of|a few streets (?:away )?from|down the road from|a short walk from|walking distance from)\s+(?:the\s+)?$/;
const after=/^(?:tol|bol|rol|nal|nel|hoz|hez|nak|nek|ra|re|ba|be|ig)?\s*(?:nearby|kozeleben|kornyeken|mellett|kozel|szomszedsagaban)\b/;
const beforeHungarian=/\bkozel\s+(?:a\s+|az\s+)?$/;
const distanceFrom=/\b(?:\d+|a|a few|a couple of|two|three)\s+(?:blocks?|streets?|minutes?|metres?|meters?)\s+(?:away\s+)?from\s+(?:the\s+)?$/;
export function approximateOrigin(query,quote,text){
 const sources=[fold(quote),...fold(text).split(/[.!?;]|\b(?:but|and then)\b/)];
 const names=[fold(query),fold(quote)].filter(Boolean);
 for(const source of sources)for(const name of names){const at=source.indexOf(name);if(at<0)continue;const prefix=source.slice(Math.max(0,at-80),at),suffix=source.slice(at+name.length,at+name.length+65);
  if(/\b(?:not|never|nem|ne)\s+(?:somewhere\s+)?(?:near|around|close to)\s+(?:the\s+)?$/.test(prefix))continue;
  if(before.test(prefix)||beforeHungarian.test(prefix)||distanceFrom.test(prefix)||after.test(suffix)||uncertain.test(prefix+' '+name+' '+suffix))return true;
 }
 return false;
}
