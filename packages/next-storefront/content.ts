import type {Section,Template,FieldDefinition,ThemeManifest,Context} from '@commerce/storefront-contract';
import {value} from '@commerce/storefront-contract';

/** Typed bindings for developer-owned layouts; backed by existing editable sections. */
export type ContentFields=Record<string,Omit<FieldDefinition,"key">>;
export function defineContent<const T extends ContentFields>(fields:T){return fields}
export type ContentValues<T extends ContentFields>={
  [K in keyof T]: T[K]['type'] extends 'checkbox'?boolean:T[K]['type'] extends 'number'?number|undefined:string
};
export function readContent<T extends ContentFields>(section:Section|undefined,fields:T,context?:Context):ContentValues<T>{
  const values:Record<string,string|number|boolean|undefined>={};
  for(const [key,field] of Object.entries(fields)){
    const stored=section?.settings[key]??'';
    const raw=context?value(stored,context):stored;
    values[key]=field.type==='checkbox'?raw==='true':field.type==='number'?(raw!==''&&Number.isFinite(Number(raw))?Number(raw):undefined):raw;
  }
  return values as ContentValues<T>;
}
export function contentSection(template:Template,id:string){return template.document.sections.find(section=>section.id===id&&!section.hidden)}
export function contentDefinition(type:string,label:string,fields:ContentFields,kinds: NonNullable<ThemeManifest['sections'][number]['kinds']> = ['page']){
  return {type,label,kinds,fields:Object.entries(fields).map(([key,field])=>({...field,key}))};
}
