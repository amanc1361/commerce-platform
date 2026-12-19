import type {Template} from '@commerce/storefront-contract';
export type SharedRegionDefinition={key:string;label:string;slot:'header'|'footer';theme:string;marker:string;paths:string[]};
export function defineSharedRegions(input:unknown):SharedRegionDefinition[]{
 if(!Array.isArray(input)||input.length>27)throw Error('Invalid shared regions');
 const keys=new Set<string>(),markers=new Set<string>();
 for(const region of input){
  if(!region||Object.keys(region).some(key=>!['key','label','slot','theme','marker','paths'].includes(key))||!['header','footer'].includes(region.slot)||![region.key,region.theme,region.marker].every(value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value))||typeof region.label!=='string'||!region.label.trim()||!Array.isArray(region.paths)||!region.paths.length||region.paths.some((value:unknown)=>typeof value!=='string'||!value.startsWith('/')||value.startsWith('//')||value.includes('..')||value.includes('?')||value.includes('#')||value.includes('\\')||value.replace(/\/\*\*$/,'').includes('*')))throw Error('Invalid shared region definition');
  const identity=region.theme+':'+region.key,marker=region.theme+':'+region.marker;
  if(keys.has(identity)||markers.has(marker))throw Error('Duplicate shared region identity');keys.add(identity);markers.add(marker);
 }
 return input as SharedRegionDefinition[];
}
export function sharedRegion(regions:SharedRegionDefinition[],slot:SharedRegionDefinition['slot'],theme:string,pathname='/'){
 if(!pathname.startsWith('/')||pathname.startsWith('//')||/[?#\\]/.test(pathname))throw Error('Shared region needs a pathname');
 const matches=regions.filter(region=>region.theme===theme&&region.slot===slot).flatMap(region=>region.paths.filter(pattern=>pattern==='/**'||pattern===pathname||pattern.endsWith('/**')&&(pathname===pattern.slice(0,-3)||pathname.startsWith(pattern.slice(0,-2)))).map(pattern=>({region,score:pattern==='/**'?0:pattern.endsWith('/**')?pattern.length:10000+pattern.length})));
 matches.sort((a,b)=>b.score-a.score);
 if(matches[0]&&matches[1]&&matches[0].score===matches[1].score&&matches[0].region.key!==matches[1].region.key)throw Error('Ambiguous shared region route');
 return matches[0]?.region;
}
export function previewRegion(regions:SharedRegionDefinition[],template:Template){
 const matches=regions.filter(region=>template.kind==='page'&&region.theme===template.document.theme&&template.document.sections.some(section=>section.id===region.marker));
 if(matches.length>1)throw Error('Ambiguous shared region preview');return matches[0];
}
