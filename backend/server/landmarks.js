import {matchPlace,placeTokens,placeCategories,descriptivePlaceWords} from './place-text.js';
import {catalogRecords} from './place-catalog.js';
// Supported physical landmarks, shared by manual search and AI resolution.
// Addresses: https://unideb.hu/en/campus-hotel (also identifies the main campus).
// Coordinates: OpenStreetMap/Photon records, plus explicitly sourced official arrival points.
// BMW: https://www.bmwgroup-werke.com/debrecen/en.html publishes HG9G+F4 Debrecen (8GV3HG9G+F4).
const normal=s=>String(s||'').replace(/['’]s\b/gi,'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const sameName=(a,b)=>normal(a).split(' ').sort().join(' ')===normal(b).split(' ').sort().join(' ');
const airportTerminal=catalogRecords.find(p=>p.kind==='terminal'&&/debrecen/i.test(p.name));
const landmarks=[
 ...(airportTerminal?[{...airportTerminal,aliases:[...(airportTerminal.aliases||[]),'Debrecen airport','the Debrecen airport','Debrecen international airport','Debrecen repülőtér','Debrecen nemzetközi repülőtér','airport','repülőtér']}]:[]),
 {id:'official:bmw-debrecen-arrival',name:'BMW Group Plant Debrecen',address:'BMW körút 1, 4002 Debrecen',city:'Debrecen',lat:47.5686875,lon:21.5253125,kind:'factory',source:'BMW Group official arrival coordinates',sourceUrl:'https://www.bmwgroup-werke.com/debrecen/en.html',position:'published-arrival-point',aliases:['BMW factory','BMW plant','BMW Group Plant Debrecen','BMW factory Debrecen','BMW gyár','BMW gyár Debrecen','BMW üzem','BMW Werk Debrecen']},
 {name:'University of Debrecen · Main building',address:'Egyetem tér 1, 4032 Debrecen',city:'Debrecen',lat:47.5539501,lon:21.6215676,kind:'university',aliases:['University of Debrecen','University of Debrecen main campus','University of Debrecen main building','Debrecen university main campus','university main campus','university main building','main university building','Debreceni Egyetem','Debreceni Egyetem főépület','Debreceni Egyetem fő campusa','Debreceni Egyetem főcampus','Debreceni Egyetem main campus','Debreceni Egyetem Egyetem téri campus','Egyetem téri campus','Egyetem téri kampusz']},
 {name:'Campus Hotel',address:'Kassai út 26, 4028 Debrecen',city:'Debrecen',lat:47.5452548,lon:21.6405854,kind:'dormitory',aliases:['Campus Hotel','Campus Hotel Debrecen','Debrecen Campus Hotel']}
];
// Names qualified by their published street still refer to the same venue.
// Generate these aliases from catalogue addresses rather than choosing a nearby
// timetable stop and losing the walk to the user's actual destination.
for(const place of landmarks){const street=String(place.address||'').split(',')[0].replace(/\s+\d+[\w/–-]*\s*$/u,'').trim();if(street&&place.aliases){const aliases=[...place.aliases];place.qualifiedAliases=[...new Set(aliases.map(alias=>alias+' '+street))];}}
export function searchLandmarks(query){
 const q=normal(query);if(q.length<3)return [];
 const matches=landmarks.map(({aliases,...place})=>({place,exact:[...aliases,...(place.qualifiedAliases||[])].some(a=>sameName(a,query)),partial:aliases.some(a=>normal(a).includes(q))}));
 const exact=matches.filter(m=>m.exact),partial=matches.filter(m=>m.partial);
 const tokens=placeTokens(query),distinctive=tokens.some(t=>t.length>=4&&!placeCategories.has(t)&&!descriptivePlaceWords.has(t));
 const fuzzy=!exact.length&&!partial.length&&tokens.length>=2&&distinctive?matches.filter(m=>{const score=matchPlace(query,{...m.place,aliases:landmarks.find(p=>p.name===m.place.name)?.aliases||[]});return score.covered&&score.nameCoverage.every(value=>value>=.78);}):[];
 return (exact.length?exact:partial.length?partial:fuzzy).map(m=>({...m.place,aliases:landmarks.find(p=>p.name===m.place.name)?.aliases||[],exactAlias:m.exact}));
}

export function exactLandmarks(query){const q=normal(query);return landmarks.filter(p=>[...p.aliases,...(p.qualifiedAliases||[])].some(a=>sameName(a,query)));}
