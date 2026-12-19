import {safeURL,value,type Context,type Section,type FieldDefinition,type Template} from "@commerce/storefront-contract";
import {formatMoney} from "@commerce/storefront-contract/money";
import {validateDataMapping} from "./binding-policy.mjs";
import {validateImageDescriptors} from "./responsive-images.mjs";
import {validateContentList} from "./content-rules.mjs";
import type {CSSProperties} from "react";
export type EditableScope={section:Section;context:Context};
export type EditableScopeProp={__commerce?:EditableScope};
export function attachedScope(section:Section,context:Context):EditableScope{
 // Keep event handlers and purchase controls out of the content payload passed
 // across a Server/Client boundary. Business controls are explicit component props.
 return {section,context:{store:context.store,product:context.product,category:context.category,categories:context.categories,products:context.products}};
}
export function contentValue<T>(scope:EditableScope|undefined,key:string,fallback:T):T{
 if(!scope||!Object.hasOwn(scope.section.settings,key))return fallback;
 return value(scope.section.settings[key],scope.context) as unknown as T;
}
export function contentURL<T>(scope:EditableScope|undefined,key:string,fallback:T):T{
 if(!scope||!Object.hasOwn(scope.section.settings,key))return fallback;
 return safeURL(value(scope.section.settings[key],scope.context)) as unknown as T;
}
export function withoutScope<T extends object>(props:T):Omit<T,"__commerce">{
 const {__commerce:ignored,...rest}=props as T&EditableScopeProp;void ignored;return rest;
}
const listCache=new WeakMap<EditableScope,Map<string,{raw:string;original:readonly object[];keys:string;result:object[]}>>();
export function contentRows<T extends object>(scope:EditableScope|undefined,key:string,original:readonly T[],keys:readonly string[],definition?:FieldDefinition,kind?:Template["kind"]):T[]{
 if(!scope||!Object.hasOwn(scope.section.settings,key))return original as T[];
 const raw=scope.section.settings[key],signature=JSON.stringify([keys,definition,kind]);
 const cache=listCache.get(scope)??new Map();listCache.set(scope,cache);
 const saved=cache.get(key);if(saved&&saved.raw===raw&&saved.original===original&&saved.keys===signature)return saved.result as T[];
 if(Array.from(raw).length>12000)throw new Error('Editable list exceeds the supported size');
 const allowed=new Set(keys);
 if(allowed.size!==keys.length||keys.some(field=>!/^[A-Za-z0-9_-]{1,80}$/.test(field)||['__proto__','constructor','prototype','id','key'].includes(field)))throw new Error('Invalid editable list columns');
 let rows:Record<string,string>[];
 if(definition){
  if(definition.key!==key||definition.type!=='list'||!Array.isArray(definition.item_fields)||definition.item_fields.some(field=>!allowed.has(field.key))||definition.item_fields.length!==keys.length)throw new Error('Editable list definition does not match its columns');
  rows=validateContentList(raw,kind??(scope.context.product?'product':scope.context.category?'category':'home'),definition);
 }else{
  try{rows=raw===''?[]:JSON.parse(raw)}catch{throw new Error('Invalid editable list content')}
  const ids=new Set<string>();
  if(!Array.isArray(rows)||rows.length>50||rows.some(row=>{
   if(!row||Array.isArray(row)||typeof row.id!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(row.id)||ids.has(row.id)||Object.keys(row).some(field=>field!=='id'&&!allowed.has(field))||Object.values(row).some(v=>typeof v!=='string'))return true;
   ids.add(row.id);return false;
  }))throw new Error('Invalid editable list rows');
 }
 const itemFields=new Map(definition?.item_fields?.map(field=>[field.key,field])??[]);
 const originals=new Map(original.map((item,index)=>{const row=item as Record<string,unknown>;return [typeof row.id==='string'?row.id:typeof row.key==='string'?row.key:'row-'+(index+1),item] as const}));
 const usedIDs=new Set(original.map(item=>(item as Record<string,unknown>).id).filter((id):id is number=>typeof id==='number'));
 const usedKeys=new Set(original.map(item=>(item as Record<string,unknown>).key).filter((id):id is number=>typeof id==='number'));
 const numericID=(id:string,used:Set<number>)=>{
  let numeric=0;for(const letter of id)numeric=(numeric*31+letter.charCodeAt(0))%2147483647;
  while(used.has(numeric))numeric=(numeric+1)%2147483647;
  used.add(numeric);return numeric;
 };
 const result=rows.map(row=>{
  const base=(originals.get(row.id)??original[0]??{}) as Record<string,unknown>;
  const next={...base};
  for(const field of keys){
   if(['__proto__','constructor','prototype','id','key'].includes(field))continue;
   const resolved=value(row[field]??'',scope.context);
   const type=itemFields.get(field)?.type;
   const text=type==='image'||type==='url'?safeURL(resolved):resolved;
   next[field]=type==='number'?(text===''?undefined:Number(text)):type==='checkbox'?text==='true':typeof base[field]==='number'?Number(text):typeof base[field]==='boolean'?text==='true':text;
  }
  if(typeof base.id==='string')next.id=row.id;
  if(typeof base.key==='string')next.key=row.id;
  if(!originals.has(row.id)){
   if(typeof base.id==='number')next.id=numericID(row.id,usedIDs);
   if(typeof base.key==='number')next.key=numericID(row.id,usedKeys);
  }
  return next as unknown as T;
 });
 cache.set(key,{raw,original,keys:signature,result});return result;
}
export function contentStyle(scope:EditableScope|undefined,variables:Record<string,string>,existing?:CSSProperties):CSSProperties{
 const style:Record<string,string|number|undefined>={...existing};
 if(scope)for(const [variable,field]of Object.entries(variables)){
  if(!variable.startsWith('--commerce-')||!Object.hasOwn(scope.section.settings,field))continue;
  const url=safeURL(value(scope.section.settings[field],scope.context));
  style[variable]=url?'url("'+url.replaceAll('"','%22')+'")':'none';
 }
 return style as CSSProperties;
}
export function scopeFrom(props:unknown):EditableScope|undefined{
 if(!props||typeof props!=='object')return undefined;
 const scope=(props as EditableScopeProp).__commerce;
 return scope?.section&&scope.context?scope:undefined;
}
// Deliberately omit the private transport prop from the component's public type.
// This keeps existing third-party Props declarations and ref signatures intact.
export function scopeProp(scope:EditableScope|undefined):Record<never,never> {return scope?{__commerce:scope}:{}}
export function attachedData(context:Context,source:keyof Context,mapping:Record<string,string>={}){
 if(Object.keys(mapping).length)validateDataMapping(source,mapping);
 const raw=context[source];
 const resolve=(item:unknown,path:string):unknown=>{
  if(!item||typeof item!=='object')return undefined;
  const row=item as Record<string,unknown>;
  if(path==='url')return typeof row.slug==='string'?(source==='category'||source==='categories'?'/category/':'/product/')+encodeURIComponent(row.slug):'';
  if(path==='priceToman'){const price=row.price as {amount?:number;currency?:string}|undefined;return price?.currency==='IRR'&&Number.isSafeInteger(price.amount)&&price.amount!>0?formatMoney(price.amount,'IRT'):''}
  let value:unknown=item;for(const key of path.split('.')){if(['__proto__','constructor','prototype'].includes(key)||!value||typeof value!=='object')return undefined;value=(value as Record<string,unknown>)[key]}
  return value;
 };
 const adapt=(item:unknown)=>{
  if(!item||typeof item!=='object')return item;
  const result={...item} as Record<string,unknown>;
  for(const [key,path]of Object.entries(mapping)){if(key==='price_rial'&&Object.hasOwn(result,key))continue;result[key]=resolve(item,path);}
  return result;
 };
 return Object.keys(mapping).length?Array.isArray(raw)?raw.map(adapt):adapt(raw):raw;
}
export function contentBackground(scope:EditableScope|undefined,mapping:Record<string,string>,fallback:string):string{
 return fallback.replace(/url\(\s*(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^()\s]+))\s*\)/g,(original,a,b,c)=>{
  const key=mapping[a??b??c];if(!scope||!key||!Object.hasOwn(scope.section.settings,key))return original;
  const url=safeURL(value(scope.section.settings[key],scope.context));return url?'url("'+url.replaceAll('"','%22')+'")':'none';
 });
}
export function contentSrcSet(scope:EditableScope|undefined,key:string,fallback:string):string{
 if(!scope||!Object.hasOwn(scope.section.settings,key))return fallback;
 const raw=scope.section.settings[key];
 if(raw==='')return '';
 if(Array.from(raw).length>12000)throw new Error('Responsive images exceed the supported size');
 let rows:Record<string,string>[];try{rows=JSON.parse(raw)}catch{throw new Error('Invalid responsive image list')}
 const ids=new Set<string>();
 if(!Array.isArray(rows)||rows.length>10||rows.some(row=>{
  if(!row||Array.isArray(row)||typeof row.id!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(row.id)||ids.has(row.id)||typeof row.image!=='string'||row.descriptor!==undefined&&typeof row.descriptor!=='string'||Object.keys(row).some(key=>!['id','image','descriptor'].includes(key)))return true;
  ids.add(row.id);return false;
 }))throw new Error('Invalid responsive image rows or descriptors');
 validateImageDescriptors(rows.map(row=>row.descriptor??''));
 return rows.flatMap(row=>{
  const url=safeURL(value(row.image,scope.context)),descriptor=row.descriptor??'';
  return url&&!/[\s,]/.test(url)&&/^(?:[1-9][0-9]*w|(?:[1-9][0-9]*|0\.[0-9]+|[1-9][0-9]*\.[0-9]+)x)?$/.test(descriptor)?[url+(descriptor?' '+descriptor:'')]:[];
 }).join(', ');
}
export function contentCompare<P>(compare:(before:Readonly<P>,after:Readonly<P>)=>boolean){
 return (before:Readonly<P>,after:Readonly<P>)=>scopeFrom(before)===scopeFrom(after)&&compare(before,after);
}
