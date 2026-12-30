const normal=s=>String(s||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/university/g,'egyetem').replace(/\bdebreceni\b/g,'debrecen').replace(/(?:main |railway |train )?station/g,'nagyallomas').replace(/great church/g,'nagytemplom').replace(/[^a-z0-9]+/g,' ').trim();
const generic=new Set(['debrecen','hungary','magyarorszag','here','there','location','current','my','ut','utca','ter','road','street','square']);
export function isGroundedPlace(query,text){
 const words=normal(query).split(' ').filter(w=>w.length>=3&&!generic.has(w));
 if(!words.length)return false;
 const source=normal(text).replaceAll(' ','');
 return words.every(w=>source.includes(w));
}
export function hasStatedOrigin(query,text,evidence){
 if(!isGroundedPlace(query,text))return false;
 // A verifiable quotation lets the language model identify the origin role in
 // varied phrasing, rather than restricting it to a regex vocabulary.
 if(evidence!==undefined)return typeof evidence==='string'&&evidence.trim().length>0&&normal(text).includes(normal(evidence))&&isGroundedPlace(query,evidence);
 const source=normal(text).replaceAll(' ',''),q=normal(query).split(' ').filter(w=>!generic.has(w)).join('');
 const index=source.indexOf(q);if(index<0)return false;
 const before=source.slice(0,index),after=source.slice(index+q.length);
 if(/(?:from|startingat|startingpointis|startinglocationis|startis|startat|startfrom|departfrom|leavingfrom|iamat|imat|currentlyat|iamin|locatedat)(?:the)?$/.test(before))return true;
 if(/^(?:tol|rol|bol|nel)/.test(after))return true;
 return index===0&&(/^(?:to|towards)/.test(after)||text.includes('→'));
}
export function groundIntent(intent,text){
 const clean={...intent};for(const key of ['fromQuery','toQuery','viaName'])if(clean[key]&&!isGroundedPlace(clean[key],text))delete clean[key];
 if(clean.fromQuery&&!hasStatedOrigin(clean.fromQuery,text,clean.fromEvidence))delete clean.fromQuery;
 if(clean.visits)clean.visits=clean.visits.filter(v=>isGroundedPlace(v.query,text));
 return clean;
}
