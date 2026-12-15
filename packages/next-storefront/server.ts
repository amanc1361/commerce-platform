import type {ProductBundle} from "@commerce/storefront-contract/commerce";
import "server-only";
import {readFile} from "node:fs/promises";
import {cache} from "react";
import {connection} from "next/server";
import {notFound} from "next/navigation";
import type {Template,Store,ThemeManifest,Product,Category} from "@commerce/storefront-contract";

import {contentSection} from "./content";

type Revision={epoch:string;catalog:number;content:number};
export type CommerceConfig={apiURL?:string;siteURL?:string;cacheSeconds?:number};
export function createCommerceStorefront(config:CommerceConfig={}){
 const apiURL=()=>{const api=config.apiURL||process.env.INTERNAL_API_URL;if(!api)throw new Error("INTERNAL_API_URL is required");return api.replace(/\/$/,"")};
 async function uncached<T>(path:string):Promise<T>{await connection();const response=await fetch(apiURL()+path,{cache:"no-store",signal:AbortSignal.timeout(8000)});if(response.status===404)notFound();if(!response.ok)throw new Error(`Commerce API returned ${response.status}`);return(await response.json()).data as T}
 const revision=cache(()=>uncached<Revision>("/storefront/revision"));
 const publicData=cache(async<T>(path:string):Promise<T>=>{
  if(!/^\/(?:products(?:[/?]|$)|categories(?:[/?]|$)|store-profile(?:[?]|$)|catalog\/sitemap(?:[?]|$)|content-pages(?:[/?]|$)|collections(?:[/?]|$)|hero-slides(?:[?]|$)|storefront\/(?:templates\/resolve|themes\/|pages|index-policy))/.test(path))throw new Error("Only public catalog/content endpoints may use the shared cache");
  const state=await revision();
  const catalog=/^\/(products|categories|catalog)/.test(path),both=path.startsWith('/collections')||path.startsWith('/hero-slides')||path.startsWith('/content-pages')||path.startsWith('/storefront/templates/resolve')||path.startsWith('/storefront/index-policy');
  const generation=`${state.epoch}:${both?`${state.catalog}:${state.content}`:catalog?state.catalog:state.content}`;
  const url=new URL(apiURL()+path);url.searchParams.set('_commerce_revision',generation);
  const response=await fetch(url,{cache:"force-cache",next:{revalidate:config.cacheSeconds??300},signal:AbortSignal.timeout(8000)});
  if(response.status===404)notFound();if(!response.ok)throw new Error(`Commerce API returned ${response.status}`);return(await response.json()).data as T;
 });
 const getProductBundles=cache((productID="")=>uncached<ProductBundle[]>("/product-bundles?"+new URLSearchParams({product_id:productID})));
 const getStore=cache(()=>publicData<Store>("/store-profile"));
 const getTemplate=cache(async(kind:Template["kind"],resource="")=>{
  if(process.env.COMMERCE_CANDIDATE==='1'&&process.env.COMMERCE_CANDIDATE_PAGE_FILE){
   const pages=JSON.parse(await readFile(process.env.COMMERCE_CANDIDATE_PAGE_FILE,'utf8')) as Array<{kind:string;key:string;document:Template['document']}>;
   const page=pages.find(p=>p.kind===kind&&p.key===(kind==='page'?resource:'default'));
   if(page)return {id:`candidate-${kind}-${page.key}`,kind,document:page.document} satisfies Template;
  }
  const template=await publicData<Template>(`/storefront/templates/resolve?${new URLSearchParams({kind,resource})}`);
  if(process.env.COMMERCE_CANDIDATE==='1'){
   const theme=process.env.STOREFRONT_THEME,version=process.env.STOREFRONT_THEME_VERSION;
   if(!theme||!version)throw new Error('Candidate theme identity is required');
   return {...template,document:{...template.document,theme,theme_version:version}};
  }
  return template;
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
