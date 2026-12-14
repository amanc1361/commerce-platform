import {cache} from 'react';
import {createCommerceStorefront} from '@commerce/next-storefront/server';
import type {Document,Template,ThemeManifest} from '@commerce/storefront-contract';
import {contentSection} from '@commerce/next-storefront/content';
import manifest from '@/theme/manifest.json';
import localPages from '@/theme/pages.json';
import contentPages from '@/theme/content-pages.json';
import type {Product,Category} from './types';
const remote=createCommerceStorefront();
// Design is independent of the currently published theme. Production always
// resolves the merchant's published documents, including worker candidates.
const design=process.env.NODE_ENV==='development'&&process.env.COMMERCE_DESIGN_MODE!=='0';
const resolve=cache(async(kind:Template['kind'],resource=''):Promise<Template>=>{
 if(!design)return remote.getTemplate(kind,resource);
 const document=(kind==='page'?(contentPages as Record<string,Document>)[resource]:undefined)||(localPages as unknown as Partial<Record<Template['kind'],Document>>)[kind];
 if(!document)throw new Error(`Missing local design layout for ${kind}`);
 return {id:`design-${kind}:${resource}`,kind,document:{...document,theme:manifest.id,theme_version:manifest.version}};
});
const getManifest=cache(async(id:string,version='1.0.0'):Promise<ThemeManifest>=>{
 if(!design||id!==manifest.id)return remote.getManifest(id,version);
 const base=manifest.inherits==='commerce:v1'?(await remote.getManifest('reference','1.0.0')).sections:[];
 const sections=new Map(base.map(section=>[section.type,section]));
 for(const section of manifest.sections)sections.set(section.type,section as ThemeManifest['sections'][number]);
 return {...manifest,contract_version:1,inherits:'commerce:v1',sections:[...sections.values()]} as ThemeManifest;
});
export const commerce={...remote,getTemplate:resolve,getManifest,getContent:cache(async(kind:Template['kind'],resource='')=>{const template=await resolve(kind,resource);return {template,section:(id:string)=>contentSection(template,id)}})};
export const data=commerce.publicData;
export const getStore=commerce.getStore;
export const getTemplate=commerce.getTemplate;
export const getProduct=commerce.getProduct as (slug:string)=>Promise<Product>;
export const getCategories=commerce.getCategories as ()=>Promise<Category[]>;
export const getProducts=commerce.getProducts as (category?:string,limit?:number,query?:string,offset?:number)=>Promise<Product[]>;
export const getPreview=commerce.getPreview;
export const origin=commerce.origin;
