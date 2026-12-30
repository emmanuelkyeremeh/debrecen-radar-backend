import {catalogRecords} from './place-catalog.js';
import {canonicalPlaceQuery} from './place-aliases.js';
import {rankPlaces,placeText,placeTokens,placeCategories,descriptivePlaceWords,tokenSimilarity} from './place-text.js';
export function inferPlace(query,candidates){
 const ranked=rankPlaces(canonicalPlaceQuery(query),candidates).filter(r=>r.covered);
 const first=ranked[0];if(!first)return null;
 const next=ranked.find(r=>!samePlace(first.candidate,r.candidate));
 // A branch or similarly named facility needs a clear winner, not search order.
 if(next&&(first.score-next.score<12||(!first.candidate.aliasMatch&&placeTokens(canonicalPlaceQuery(query)).every(w=>placeCategories.has(w)))))return null;
 return first.candidate;
}
export function samePlace(a,b){
 if(a.id&&a.id===b.id)return true;
 if(typeof a.value==='string'||typeof b.value==='string')return a.value===b.value;
 return placeText(a.label)===placeText(b.label)&&Math.abs(a.value?.lat-b.value?.lat)<.00025&&Math.abs(a.value?.lon-b.value?.lon)<.00035;
}
const kindVocabulary=new Set(catalogRecords.flatMap(p=>placeTokens(p.kind)));
const vocabulary=new Set(catalogRecords.flatMap(p=>placeTokens([p.name,p.address,...(p.aliases||[])].join(' '))).filter(w=>w.length>=3&&!placeCategories.has(w)&&!descriptivePlaceWords.has(w)&&!kindVocabulary.has(w)&&!['entrance','bejarat','fobejarat'].includes(w)));
export function plausibleCandidate(query,candidate,{semantic=false}={}){
 const q=placeTokens(canonicalPlaceQuery(query)),names=placeTokens([candidate.label,...(candidate.aliases||[]),candidate.address].join(' '));
 const qualifiers=q.filter(w=>!placeCategories.has(w)&&!descriptivePlaceWords.has(w));
 // Semantic retrieval may bridge unknown descriptive vocabulary, but it may
 // never erase a known brand or street qualifier from the city corpus.
 const anchors=semantic||candidate.semanticScore>=.5?qualifiers.filter(w=>vocabulary.has(w)):qualifiers;
 if(!anchors.every(w=>names.some(n=>tokenSimilarity(w,n)>=.78)))return false;
 // Semantic descriptions may bridge vocabulary, but an entirely unmatched
 // name cannot become an arbitrary real place just because it has the same category.
 if((semantic||candidate.semanticScore>=.5)&&qualifiers.length&&!anchors.length&&!qualifiers.some(w=>names.some(n=>tokenSimilarity(w,n)>=.78)))return false;
 const types=q.filter(w=>placeCategories.has(w));
 const kind=placeTokens(candidate.kind);
 if(types.includes('hotel')&&kind.some(k=>['egyetem','stadion','bicycle','rental'].includes(k)))return false;
 return semantic||candidate.semanticScore>=.5||rankPlaces(canonicalPlaceQuery(query),[candidate])[0]?.score>=25;
}
