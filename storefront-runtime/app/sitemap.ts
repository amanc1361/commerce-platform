import type { MetadataRoute } from "next";
import { data,getCategories,origin } from "@/lib/data";
import {sharedRegions} from '@/lib/shared-regions';
import {contentPagePath} from '@/lib/page-routes';
export const dynamic="force-dynamic";
export default async function sitemap():Promise<MetadataRoute.Sitemap>{
 const [categories,pages,policies]=await Promise.all([getCategories(),data<Array<{key:string}>>("/storefront/pages"),data<Array<{kind:string;resource_key:string;noindex:boolean}>>("/storefront/index-policy")]);
 const defaults=new Map(policies.filter(p=>!p.resource_key).map(p=>[p.kind,!p.noindex]));
 const overrides=new Map(policies.filter(p=>p.resource_key).map(p=>[`${p.kind}:${p.resource_key}`,!p.noindex]));
 const indexable=(kind:string,key="")=>overrides.get(`${kind}:${key}`)??defaults.get(kind)??false;
 const sharedKeys=new Set(sharedRegions.map(region=>region.key));
 const paths=[...(indexable("home")?["/"]:[]),"/shop",...categories.filter(c=>indexable("category",c.slug)&&!c.seo?.robots?.toLowerCase().includes("noindex")&&(!c.seo?.canonicalUrl||new URL(c.seo.canonicalUrl,origin()).href===new URL(`/category/${encodeURIComponent(c.slug)}`,origin()).href)).map(c=>`/category/${encodeURIComponent(c.slug)}`),...pages.filter(p=>!sharedKeys.has(p.key)).map(p=>contentPagePath(p.key))];
 let after="";
 for(;;){const entries=await data<Array<{slug:string;canonical:string}>>(`/catalog/sitemap?after=${encodeURIComponent(after)}`);for(const p of entries){if(!indexable("product",p.slug))continue;const path=`/product/${encodeURIComponent(p.slug)}`;if(!p.canonical||new URL(p.canonical,origin()).href===new URL(path,origin()).href)paths.push(path)}if(entries.length<500)break;after=entries[entries.length-1].slug}
 return [...new Set(paths)].map(path=>({url:new URL(path,origin()).href}));
}
