import type {Section,Template,FieldDefinition,ThemeManifest,Context} from '@commerce/storefront-contract';
import {value,safeURL} from '@commerce/storefront-contract';
import {validateContentList} from './content-rules.mjs';

/** Typed bindings for developer-owned layouts; backed by existing editable sections. */
export type ContentFields=Record<string,Omit<FieldDefinition,"key">>;
export function defineContent<const T extends ContentFields>(fields:T){return fields}
export type ContentValues<T extends ContentFields>={
  [K in keyof T]: T[K]['type'] extends 'checkbox'?boolean:T[K]['type'] extends 'number'?number|undefined:string
};
export function readContent<T extends ContentFields>(section:Section|undefined,fields:T,context?:Context,defaults:Partial<Record<keyof T,string>>={}):ContentValues<T>{
  const values:Record<string,string|number|boolean|undefined>={};
  const active=section&&!section.hidden?section:undefined;
  for(const [key,field] of Object.entries(fields)){
    const stored=active&&Object.hasOwn(active.settings,key)?active.settings[key]:active&&field.fallback?defaults[key as keyof T]??'':'';
    const resolved=context?value(stored,context):stored;
    const raw=field.type==='image'||field.type==='url'?safeURL(resolved):resolved;
    values[key]=field.type==='checkbox'?raw==='true':field.type==='number'?(raw!==''&&Number.isFinite(Number(raw))?Number(raw):undefined):raw;
  }
  return values as ContentValues<T>;
}
export function contentSection(template:Template,id:string){return template.document.sections.find(section=>section.id===id&&!section.hidden)}
export function contentDefinition(type:string,label:string,fields:ContentFields,kinds: NonNullable<ThemeManifest['sections'][number]['kinds']> = ['page']){
  return {type,label,kinds,fields:Object.entries(fields).map(([key,field])=>({...field,key}))};
}

/** Validated list rows for hand-authored layouts. Kept separate so existing
 * readContent consumers continue to receive raw list strings. */
export function readContentList(section:Section|undefined,key:string,field:FieldDefinition,kind:Template['kind'],context?:Context,fallback="[]"):Array<Record<string,string>>{
  if(field.type!=="list"||field.key!==key||!Array.isArray(field.item_fields)||field.item_fields.length<1||field.item_fields.length>12)
    throw new Error("readContentList requires a matching list definition");
  const keys=new Set<string>();
  for(const child of field.item_fields){
    if(!/^[A-Za-z0-9_-]{1,80}$/.test(child.key)||["id","__proto__","constructor","prototype"].includes(child.key)||keys.has(child.key)||child.type==="list")
      throw new Error("Invalid content list item definition");
    keys.add(child.key);
  }
  // An absent or hidden section is not permission to resurrect design content.
  if(!section||section.hidden)return [];
  const raw=Object.hasOwn(section.settings,key)?section.settings[key]:field.fallback?fallback:"";
  if(Array.from(raw).length>12000)throw new Error("Content list exceeds the supported size");
  const rows:Record<string,string>[]=validateContentList(raw,kind,field);
  return rows.map(row=>({id:row.id,...Object.fromEntries((field.item_fields??[]).map(child=>{
    const stored=row[child.key]??"",resolved=context?value(stored,context):stored;
    return [child.key,child.type==="image"||child.type==="url"?safeURL(resolved):resolved];
  }))}));
}
