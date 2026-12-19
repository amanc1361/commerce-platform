import {CommerceSections} from '@commerce/next-storefront/render';
import {sharedRegion,previewRegion,type SharedRegionDefinition} from '@commerce/next-storefront/shared-regions';
import type {Template} from '@commerce/storefront-contract';
import {commerce,getStore,getTemplate,getCategories} from '@/lib/data';
import {installedThemes} from '@/lib/themes';
import {sharedRegions} from '@/lib/shared-regions';

export type RegionProps={themeId?:string;pathname?:string;previewTemplate?:Template};
export function resolveRegion(slot:SharedRegionDefinition['slot'],theme:string,pathname:string,previewTemplate?:Template){
 if(previewTemplate){
  const region=previewRegion(sharedRegions,previewTemplate);
  if(!region||region.slot!==slot||region.theme!==theme)throw Error('Preview document does not belong to this shared region');return region;
 }
 return sharedRegion(sharedRegions,slot,theme,pathname);
}
export async function SharedRegion({region,previewTemplate}:{region:SharedRegionDefinition;previewTemplate?:Template}){
 const [template,store,categories]=await Promise.all([previewTemplate??getTemplate('page',region.key),getStore(),getCategories().catch(()=>[])]);
 if(template.kind!=='page'||template.document.theme!==region.theme||!template.document.sections.some(section=>section.id===region.marker))throw Error('Shared content identity does not match the installed theme');
 return <div data-commerce-region={region.key} data-commerce-preview-ignore={previewTemplate?undefined:'true'}>
  <CommerceSections commerce={commerce} template={template} themes={installedThemes} context={{store,categories}} preview={!!previewTemplate}/>
 </div>;
}
