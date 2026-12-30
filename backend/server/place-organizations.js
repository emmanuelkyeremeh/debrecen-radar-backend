// Factual organization relationships, not whole-query aliases. Coordinates
// remain those of the existing OSM place; membership comes from the university.
export const organizations=[{
 id:'university-of-debrecen',
 names:['Unideb','Uni Deb','University of Debrecen','Debrecen University','Debreceni Egyetem'],
 sources:['https://edu.unideb.hu/p/faculties','https://edu.unideb.hu/p/registrars-office'],
 members:{
  'osm:way/243788375':{aliases:['Ótemető street campus','Engineering campus','Faculty of Engineering campus']},
  'osm:relation/3295998':{aliases:['Kassai street campus']},
  'osm:relation/3783763':{aliases:['Main campus','Egyetem téri Campus','Egyetem square campus']}
 }
}];
export function enrichOrganization(place){
 const memberships=organizations.filter(org=>Object.hasOwn(org.members,place.id));
 if(!memberships.length)return place;
 return {...place,organizationIds:memberships.map(org=>org.id),organizationSources:memberships.flatMap(org=>org.sources),aliases:[...new Set([...(place.aliases||[]),...memberships.flatMap(org=>[...org.names,...org.members[place.id].aliases])])]};
}
