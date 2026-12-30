// Linguistic normalization is separate from factual identity and source evidence.
const words={factory:'gyar',plant:'gyar',manufacturing:'gyar',industrial:'gyar',automotive:'gyar',works:'gyar',uzem:'gyar',stadium:'stadion',stadiums:'stadion',street:'utca',road:'utca',ut:'utca',square:'ter',university:'egyetem',hospital:'korhaz',clinic:'klinika',cemetery:'koztemeto',airport:'repuloter',station:'allomas',church:'templom',hotel:'hotel',dormitory:'kollegium',library:'konyvtar',museum:'muzeum',market:'piac',supermarket:'szupermarket',pharmacy:'gyogyszertar',pool:'uszoda',swimming:'uszoda',garden:'kert',park:'park',shopping:'bevasarlo',mall:'bevasarlo',cinema:'mozi',school:'iskola',main:'fo',building:'epulet',campus:'campus',kampusz:'campus',arena:'arena',busstop:'megallo',bus_stop:'megallo',aerodrome:'repuloter',stadion:'stadion'};
export const descriptivePlaceWords=new Set(['sports','sport','venue','football','ground','center','centre','big','large','small','old','new','public','local','central','city','fo','epulet','utca','ter','uti']);
export const placeCategories=new Set(['gyar','stadion','egyetem','korhaz','klinika','koztemeto','repuloter','allomas','templom','hotel','kollegium','konyvtar','muzeum','piac','szupermarket','gyogyszertar','uszoda','kert','park','bevasarlo','mozi','iskola','campus','arena','megallo']);
const ignored=new Set(['the','a','az','i','my','our','please','mennek','menne','menni','szeretnek','szeretnem','indulok','indulnek','vagyok','kerlek','akarok','eljutni','jutni','debrecen','debreceni','hungary','magyarorszag','at','in','on','of']);
export const fold=s=>String(s||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export function placeTokens(text){return fold(String(text||'').replace(/['’]s\b/gi,'')).replace(/\bmain building\b/g,'fo epulet').replace(/\bfoepulet\b/g,'fo epulet').replace(/\b(?:uti|utcai)\b/g,'utca').replace(/\bteri\b/g,'ter').split(' ').filter(w=>w&&!ignored.has(w)).map(w=>words[w]||w);}
export const placeText=text=>placeTokens(text).join(' ');
export function tokenSimilarity(a,b){
 if(a===b)return 1;
 // Inflection is only accepted against an existing token, not stripped blindly.
 if(a.startsWith(b)&&/^(?:tol|bol|rol|nal|nel|hoz|hez|nak|nek|ra|re|ba|be|ig|at|et|ot|t)$/.test(a.slice(b.length)))return .96;
 if(b.startsWith(a)&&/^(?:tol|bol|rol|nal|nel|hoz|hez|nak|nek|ra|re|ba|be|ig|at|et|ot|t)$/.test(b.slice(a.length)))return .96;
 if(Math.min(a.length,b.length)<4||Math.abs(a.length-b.length)>2)return 0;
 let prev=Array.from({length:b.length+1},(_,i)=>i),before;
 for(let i=1;i<=a.length;i++){
  const row=[i];for(let j=1;j<=b.length;j++){
   row[j]=Math.min(row[j-1]+1,prev[j]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));
   if(before&&i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])row[j]=Math.min(row[j],before[j-2]+1);
  }before=prev;prev=row;
 }
 const d=prev[b.length],limit=Math.max(a.length,b.length)>=8?2:1;
 return d<=limit?1-d/Math.max(a.length,b.length):0;
}
const candidateTokenCache=new WeakMap();
function candidateTokens(candidate){
 const signature=[candidate.label||candidate.name,candidate.address,candidate.kind,...(candidate.aliases||[])].join('\0');
 const cached=candidateTokenCache.get(candidate);if(cached?.signature===signature)return cached;
 const names=[candidate.label||candidate.name,...(candidate.aliases||[])].filter(Boolean).map(placeTokens),address=placeTokens(candidate.address),kind=placeTokens(candidate.kind),nameWords=names.flat();
 const value={signature,names,kind,nameWords,all:[...nameWords,...address,...kind]};candidateTokenCache.set(candidate,value);return value;
}
export function matchPlace(query,candidate){return matchPrepared(query,placeTokens(query).filter(w=>!['football','sports'].includes(w)),candidate,tokenSimilarity);}
function matchPrepared(query,q,candidate,similarity){
 if(candidate.proximity?.query===fold(query)&&matchesPlaceIdentity(candidate.proximity.target,{...candidate,proximity:undefined})){const covered=!!candidate.proximity.confident;return {score:covered?600:100-(candidate.proximity.meters/100),covered,exact:false,coverage:[covered?1:0],nameCoverage:[1]};}
 const {names,kind,all,nameWords}=candidateTokens(candidate);
 const coverage=q.map(w=>Math.max(0,...all.map(t=>similarity(w,t))));
 const nameCoverage=q.map(w=>Math.max(0,...nameWords.map(t=>similarity(w,t))));
 const exact=names.some(n=>n.join(' ')===q.join(' '));
 const covered=q.length>0&&coverage.every(s=>s>=.78);
 const lexical=q.length?coverage.reduce((a,b)=>a+b,0)/q.length:0;
 const name=q.length?nameCoverage.reduce((a,b)=>a+b,0)/q.length:0;
 // Coverage is mandatory for automatic resolution; partial results remain
 // available to the bounded semantic fallback rather than silently discarded.
 const typeMatch=q.some(w=>placeCategories.has(w)&&(kind.includes(w)||w==='campus'&&kind.includes('egyetem')));
 const ancillary=q.some(w=>placeCategories.has(w))&&['bicycle_rental','charging_station','parking'].includes(candidate.kind);
 const excess=Math.min(...names.map(n=>n.filter(w=>!q.some(t=>similarity(w,t)>=.78)).length),10);
 const score=(exact?120:0)+lexical*60+name*30+(covered?20:0)+(candidate.aliasMatch?500:0)+(typeof candidate.value==='string'?20:0)+(typeMatch?30:0)-(ancillary?35:0)-excess*3;
 return {score,covered,exact,coverage,nameCoverage};
}
export function rankPlaces(query,candidates){
 const tokens=placeTokens(query).filter(w=>!['football','sports'].includes(w)),memo=new Map();
 const similarity=(a,b)=>{if(a===b)return 1;const key=a+'|'+b;let value=memo.get(key);if(value===undefined){value=tokenSimilarity(a,b);memo.set(key,value);}return value;};
 return candidates.map((candidate,index)=>({candidate,...matchPrepared(query,tokens,candidate,similarity),index})).sort((a,b)=>b.score-a.score||a.index-b.index);
}
export const cityBounds={south:47.43,west:21.48,north:47.66,east:21.79};
export function validPlace(p){return p&&typeof p.name==='string'&&p.name.length>0&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&p.lat>=cityBounds.south&&p.lat<=cityBounds.north&&p.lon>=cityBounds.west&&p.lon<=cityBounds.east;}

export function matchesPlaceIdentity(query,candidate){
 if(candidate.proximity?.query===fold(query))return matchesPlaceIdentity(candidate.proximity.target,{...candidate,proximity:undefined});
 const queryTokens=placeTokens(query),kindTokens=placeTokens(candidate.kind);
 const literalName=[candidate.label||candidate.name,...(candidate.aliases||[])].some(n=>placeText(n)===placeText(query));
 if(queryTokens.includes('gyar')&&!kindTokens.includes('gyar')&&!literalName)return false;
 if(queryTokens.some(w=>placeCategories.has(w))&&['bicycle_rental','charging_station','parking'].includes(candidate.kind))return false;
 const anchors=queryTokens.filter(w=>!placeCategories.has(w)&&!descriptivePlaceWords.has(w));
 if(!anchors.length)return true;
 const names=placeTokens([candidate.label||candidate.name,...(candidate.aliases||[]),candidate.address].join(' '));
 return anchors.every(w=>names.some(n=>tokenSimilarity(w,n)>=.78));
}

// Utility assets can share a business name but are not ordinary customer
// destinations. Keep them discoverable when infrastructure is requested.
const utilityKinds=new Set(['tower','mast','antenna','monitoring_station','transformer','telephone']);
export function navigablePlace(query,candidate){
 return !utilityKinds.has(candidate.kind)||/\b(?:tower|mast|antenna|monitoring|transformer|phone booth|payphone|telephone box|torony|adoallomas|kilato|telefonfulke)\b/.test(fold(query));
}
