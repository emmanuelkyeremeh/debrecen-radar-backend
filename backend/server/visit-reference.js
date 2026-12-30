const fold=s=>String(s||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/\s+/g,' ').trim();
const ordinals={first:0,'1st':0,second:1,'2nd':1,third:2,'3rd':2,elso:0,masodik:1,harmadik:2};
// Bind an ordinal edit to a previously validated visit. This is not a general
// relaxation of quotation evidence: the operation and list index must both be
// supplied by the current source, and the proposed query must match that slot.
export function visitRemovalTarget(text,visits=[]){
 if(!visits.length)return null;const source=fold(text);
 const match=source.match(/\b(skip|remove|drop|omit|leave out|hagyd ki|torold)\s+(?:the\s+|a\s+|az\s+)?(first|second|third|last|1st|2nd|3rd|elso|masodik|harmadik|utolso)\s+(?:(?:intermediate|planned|koztes)\s+)?(?:stop|visit|one|megallo\w*|latogatas\w*)\b/);
 if(!match)return null;
 const before=source.slice(Math.max(0,match.index-24),match.index),after=source.slice(match.index+match[0].length);
 if(/\b(?:not|don't|dont|never|nem|ne)\s*$/.test(before)||/\b(?:actually|instead|do not|don't|never|megsem|first|second|third|last|1st|2nd|3rd)\b/.test(after))return null;
 const index=['last','utolso'].includes(match[2])?visits.length-1:ordinals[match[2]];
 return index<visits.length?visits[index].query:null;
}

export function hasVisitRemovalEvidence(query,text,visits=[]){const target=visitRemovalTarget(text,visits);return target!==null&&fold(query)===fold(target);}
