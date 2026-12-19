import type {ProductBundle} from "@commerce/storefront-contract/commerce";
import "server-only";
import {readFile} from "node:fs/promises";
import {cache} from "react";
import {connection} from "next/server";
import {notFound} from "next/navigation";
import type {Template,Store,ThemeManifest,Product,Category} from "@commerce/storefront-contract";

import {contentSection} from "./content";

type Revision={epoch:string;catalog:number;content:number};
export const storefrontRuntimeFeatures=['scoped-preview-v1'] as const;
export type CommerceConfig={apiURL?:string;siteURL?:string;cacheSeconds?:number};
export function createCommerceStorefront(config:CommerceConfig={}){
 const apiURL=()=>{const api=config.apiURL||process.env.INTERNAL_API_URL;if(!api)throw new Error("INTERNAL_API_URL is required");return api.replace(/\/$/,"")};
 async function uncached<T>(path:string):Promise<T>{await connection();const response=await fetch(apiURL()+path,{cache:"no-store",signal:AbortSignal.timeout(8000)});if(response.status===404)notFound();if(!response.ok)throw new Error(`Commerce API returned ${response.status}`);return(await response.json()).data as T}
 const revision=cache(()=>uncached<Revision>("/storefront/revision"));
 const publicData=cache(async<T>(path:string,options?:{missing:T}):Promise<T>=>{
  if(!/^\/(?:products(?:[/?]|$)|categories(?:[/?]|$)|store-profile(?:[?]|$)|catalog\/sitemap(?:[?]|$)|content-pages(?:[/?]|$)|collections(?:[/?]|$)|hero-slides(?:[?]|$)|storefront\/(?:templates\/resolve|themes\/|pages|index-policy))/.test(path))throw new Error("Only public catalog/content endpoints may use the shared cache");
  const state=await revision();
  const catalog=/^\/(products|categories|catalog)/.test(path),both=path.startsWith('/collections')||path.startsWith('/hero-slides')||path.startsWith('/content-pages')||path.startsWith('/storefront/templates/resolve')||path.startsWith('/storefront/index-policy');
  const generation=`${state.epoch}:${both?`${state.catalog}:${state.content}`:catalog?state.catalog:state.content}`;
  const url=new URL(apiURL()+path);url.searchParams.set('_commerce_revision',generation);
  const response=await fetch(url,{cache:"force-cache",next:{revalidate:config.cacheSeconds??300},signal:AbortSignal.timeout(8000)});
  if(response.status===404){if(options)return options.missing;notFound()}if(!response.ok)throw new Error(`Commerce API returned ${response.status}`);return(await response.json()).data as T;
 });
 const getProductBundles=cache((productID="")=>uncached<ProductBundle[]>("/product-bundles?"+new URLSearchParams({product_id:productID})));
 const getStore=cache(()=>publicData<Store>("/store-profile"));
 const candidatePages=cache(async()=>{
  const file=process.env.COMMERCE_CANDIDATE_PAGE_FILE;
  if(process.env.COMMERCE_CANDIDATE!=='1'||!file)return undefined;
  const theme=process.env.STOREFRONT_THEME,version=process.env.STOREFRONT_THEME_VERSION;
  if(!theme||!version)throw new Error('Candidate theme identity is required');
  const pages:unknown=JSON.parse(await readFile(file,'utf8'));
  if(!Array.isArray(pages)||pages.length===0||pages.length>30)throw new Error('Invalid candidate page definitions');
  const seen=new Set<string>();
  for(const page of pages){
   if(!page||typeof page!=='object'||!['home','product','category','page'].includes(page.kind)||typeof page.key!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(page.key)||(page.kind!=='page'&&page.key!=='default'))throw new Error('Invalid candidate page identity');
   const identity=`${page.kind}/${page.key}`,document=page.document;
   if(seen.has(identity)||!document||document.version!==1||document.theme!==theme||document.theme_version!==version||!Array.isArray(document.sections)||!document.seo||typeof document.seo.title!=='string'||typeof document.seo.description!=='string')throw new Error('Candidate page document does not match the prepared theme');
   seen.add(identity);
  }
  return pages as Array<{kind:Template['kind'];key:string;document:Template['document']}>;
 });
 const candidateSelection=cache(async()=>{
  const file=process.env.COMMERCE_CANDIDATE_SELECTION_FILE;
  if(!file)throw new Error('Candidate selection is required; prepare the preview again');
  const plan=JSON.parse(await readFile(file,'utf8')) as {scope:string[];templates:Array<{id:string;kind:Template['kind'];key:string;scope:string}>};
  if(!plan||!Array.isArray(plan.scope)||!plan.scope.length||plan.scope.length>100||plan.scope.some(scope=>typeof scope!=='string')||!Array.isArray(plan.templates)||plan.templates.some(template=>!template||typeof template.id!=='string'||typeof template.scope!=='string'||typeof template.key!=='string'||!['home','product','category','page'].includes(template.kind)))throw new Error('Invalid candidate selection');
  return plan;
 });
 const getTemplate=cache(async(kind:Template["kind"],resource=""):Promise<Template>=>{
  const path=`/storefront/templates/resolve?${new URLSearchParams({kind,resource})}`;
  if(process.env.COMMERCE_CANDIDATE!=='1')return publicData<Template>(path);
  const [pages,selection,template]=await Promise.all([candidatePages(),candidateSelection(),publicData<Template|null>(path,{missing:null})]);
  // Resolve the actual published template first, preserving resource-specific
  // assignments and pages excluded from the prepared activation scope.
  const identity=template?selection.templates.find(item=>item.id===template.id):undefined;
  const key=identity?.key??(kind==='page'?resource:'default');
  const page=pages?.find(item=>item.kind===kind&&item.key===key);
  const scope=identity?.scope??(kind==='page'?`page:${key}`:kind);
  if(template&&!identity)throw new Error('Published templates changed; prepare the preview again');
  if(!selection.scope.includes(scope)){if(!template)notFound();return template}
  if(page)return {id:template?.id??`candidate-${kind}-${page.key}`,kind,document:page.document};
  if(!template)notFound();
  const theme=process.env.STOREFRONT_THEME,version=process.env.STOREFRONT_THEME_VERSION;
  if(!theme||!version)throw new Error('Candidate theme identity is required');
  return {...template,document:{...template.document,theme,theme_version:version}};
 });
 const getContent=cache(async(kind:Template["kind"],resource="")=>{const template=await getTemplate(kind,resource);return {template,section:(id:string)=>contentSection(template,id)}});
 const getProduct=cache((slug:string)=>publicData<Product>(`/products/${encodeURIComponent(slug)}`));
 const getManifest=cache((id:string,version="1.0.0")=>publicData<ThemeManifest>(`/storefront/themes/${encodeURIComponent(id)}/${encodeURIComponent(version)}`));
 const getProducts=cache((category="",limit=12,query="",offset=0)=>publicData<Product[]>(`/products?${new URLSearchParams({view:"card",category,limit:String(limit),offset:String(offset),q:query})}`));
 const getCategories=cache(()=>publicData<Category[]>("/categories"));
 const getPreview=cache((id:string,token:string)=>uncached<Template>(`/storefront/previews/${encodeURIComponent(id)}?${new URLSearchParams({token})}`));
 return{publicData,uncached,revision,getProductBundles,getStore,getTemplate,getContent,getProduct,getManifest,getProducts,getCategories,getPreview,origin:()=>new URL(config.siteURL||process.env.PUBLIC_URL||"http://localhost:3021")};
}
export type CommerceStorefront=ReturnType<typeof createCommerceStorefront>;
