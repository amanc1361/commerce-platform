import type { ReactNode } from "react";
import type {Product as CommerceProduct,Category as CommerceCategory,StoreProfile} from "./commerce";
import {formatMoney} from "./money";

export type Block = { id: string; title: string; text: string; image?:string; href?:string };
export type Section = { id: string; type: string; hidden?: boolean; settings: Record<string,string>; blocks?: Block[] };
export type Document = { version: 1; theme: string; theme_version?: string; seo: { title: string; description: string; noindex?: boolean }; sections: Section[] };
export type Template = { id: string; kind: "home"|"product"|"category"|"page"; document: Document; release_id?: string; revision?: number };
export type SEO={title?:string;description?:string;canonicalUrl?:string;robots?:string;ogImage?:string};
export type Category={id:string;slug:string;name:string;description?:string;seo?:SEO};
export type Product = Partial<Omit<CommerceProduct,"id"|"slug"|"name"|"price">> & {seo?:SEO; id:string;slug:string;name:string;image?:string;description?:string;shortDescription?:string;brand?:string;price?:{amount:number;currency:string}|null;purchasable?:boolean;specifications?:Array<{code?:string;name:string;value:string}> };
export type Store = Partial<StoreProfile> & {name:string;logo_url?:string;seo_title?:string;seo_description?:string;phone?:string;address?:string};
export type Context = {store:Store;product?:Product;category?:{name:string;description?:string};categories?:CommerceCategory[];products?:Product[];purchase?:ReactNode;productDescription?:ReactNode;document?:Document};
export type SectionComponent = (props:{section:Section;context:Context})=>ReactNode;
export type Theme = {id:string;contractVersion:1;label:string;sections:Record<string,SectionComponent>;contentOnlySections?:string[];Header:(props:{store:Store})=>ReactNode;Footer:(props:{store:Store})=>ReactNode};
export type FieldDefinition={key:string;label:string;type:"text"|"textarea"|"number"|"select"|"checkbox"|"image"|"url"|"list";fallback?:boolean;item_fields?:Omit<FieldDefinition,"item_fields">[];required?:boolean;options?:string[];min?:number;max?:number};
export type SectionDefinition={type:string;label:string;fields:FieldDefinition[];blocks?:boolean;block_images?:boolean;kinds?:Array<Template["kind"]>;data?:"products"};
export type ThemeManifest={id:string;version:string;label:string;contract_version:1;inherits?:"commerce:v1";sections:SectionDefinition[]};

export function value(raw:string|undefined,context:Context):string {
 if (!raw) return "";
 if (!raw.startsWith("{{") || !raw.endsWith("}}")) return raw;
 if(raw==="{{product.priceToman}}"){
  const price=context.product?.price;
  if(!price||price.currency!=="IRR"||!Number.isSafeInteger(price.amount)||price.amount<=0)return "استعلام قیمت";
  return formatMoney(price.amount,"IRT");
 }
 const [resource,key]=raw.slice(2,-2).split(".");
 const object=resource==="store"?context.store:resource==="product"?context.product:resource==="category"?context.category:undefined;
 if (!object) return "";
 const result=(object as unknown as Record<string,unknown>)[key];
 return typeof result==="string"?result:"";
}
export function safeURL(raw:string):string {
 if(!raw||/[\\\r\n\t]/.test(raw))return "";
 try {const url=new URL(raw,"https://relative.invalid");return raw.startsWith("/")&&!raw.startsWith("//")||raw.startsWith("https://")&&url.protocol==="https:"&&!url.username&&!url.password?raw:""}catch{return ""}
}
