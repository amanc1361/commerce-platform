import {definitions,validateDocument,bindingOptions} from '@commerce/next-storefront/theme-tools';

// A source-only simulation of the backend's migration rules. Never render code.
const pair=(section,field)=>section+'/'+field;
const bindings=new Set(['home','product','category','page'].flatMap(kind=>['text','textarea','image'].flatMap(type=>bindingOptions(kind,type).map(option=>'{{'+option.key+'}}'))));
export const liveSource=value=>bindings.has(value);
function migrateList(value,field,itemMap={}){
 if(value==='')return value;
 const rows=JSON.parse(value);if(!Array.isArray(rows))throw Error('فهرست قبلی قابل خواندن نیست.');
 const allowed=new Set(field.item_fields.map(child=>child.key));
 return JSON.stringify(rows.map(row=>{
  const next={id:row.id},assigned=new Set();
  for(const [key,text]of Object.entries(row)){
   if(key==='id')continue;const destination=itemMap[key]??key;
   if(!allowed.has(destination)){if(text!=='')throw Error('ستون فهرست '+key+' مقصد ندارد.');continue}
   if(assigned.has(destination))throw Error('دو ستون به یک مقصد اشاره دارند: '+destination);assigned.add(destination);
   Object.defineProperty(next,destination,{value:text,writable:true,enumerable:true,configurable:true});
  }
  return next;
 }));
}
export function migratePage(previous,document,manifest,kind,mapping={}){
 const result=structuredClone(document);result.seo=structuredClone(previous.seo);
 const defs=definitions(manifest),targets=new Map(result.sections.map(section=>[section.id,section]));
 const sectionTargets=new Set(),fieldSources=new Set(),fieldTargets=new Set();
 for(const [from,to]of Object.entries(mapping.section_map??{})){
  if(!/^[A-Za-z0-9_-]{1,80}$/.test(from)||!targets.has(to)||sectionTargets.has(to))throw Error('نگاشت بخش نامعتبر یا تکراری است.');sectionTargets.add(to);
 }
 for(const rule of mapping.field_map??[]){
  const source=pair(rule.from_section,rule.from_field),destination=pair(rule.to_section,rule.to_field);
  const field=defs.get(targets.get(rule.to_section)?.type)?.fields.find(field=>field.key===rule.to_field);
  if(!field||![rule.from_section,rule.from_field].every(value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value))||fieldSources.has(source)||fieldTargets.has(destination))throw Error('نگاشت فیلد نامعتبر یا تکراری است.');
  fieldSources.add(source);fieldTargets.add(destination);
  if(rule.item_map){
   if(field.type!=='list'||typeof rule.item_map!=='object'||Array.isArray(rule.item_map)||Object.keys(rule.item_map).length>12)throw Error('نگاشت ستون فقط برای فهرست مجاز است.');
   const used=new Set();for(const [from,to]of Object.entries(rule.item_map)){if(!/^[A-Za-z0-9_-]{1,80}$/.test(from)||from==='id'||!field.item_fields.some(child=>child.key===to)||used.has(to))throw Error('نگاشت ستون معتبر نیست.');used.add(to)}
  }
 }
 const assigned=new Map(),visibility=new Map();
 const put=(key,source)=>{if(assigned.has(key)&&assigned.get(key)!==source)throw Error('دو مقدار به یک مقصد اشاره دارند: '+key);assigned.set(key,source)};
 for(const source of previous.sections){
  const mapped=mapping.section_map?.[source.id],candidate=targets.get(mapped??source.id);
  const target=candidate&&(mapped||candidate.type===source.type)?candidate:undefined;
  if(target){
   if(visibility.has(target.id)&&visibility.get(target.id)!==source.id)throw Error('وضعیت دو بخش به یک مقصد اشاره دارد: '+target.id);
   visibility.set(target.id,source.id);target.hidden=!!source.hidden;
  }else if(source.hidden)throw Error('بخش پنهان '+source.id+' مقصد ندارد.');
  for(const [key,value]of Object.entries(source.settings)){
   if(liveSource(value))continue;
   const rule=mapping.field_map?.find(rule=>rule.from_section===source.id&&rule.from_field===key);
   const destination=rule?targets.get(rule.to_section):target,destinationKey=rule?.to_field??key;
   const field=destination&&defs.get(destination.type)?.fields.find(field=>field.key===destinationKey);
   if(!destination||!field){if(value!=='')throw Error('محتوای '+source.id+'.'+key+' مقصد ندارد.');continue}
   if(liveSource(destination.settings[destinationKey])){if(value!=='')throw Error('مقصد '+destination.id+'.'+destinationKey+' به دادهٔ زنده متصل است.');continue}
   put(pair(destination.id,destinationKey),pair(source.id,key));
   Object.defineProperty(destination.settings,destinationKey,{value:field.type==='list'?migrateList(value,field,rule?.item_map):value,writable:true,enumerable:true,configurable:true});
  }
  if(source.blocks?.length||target&&defs.get(target.type)?.blocks){
   if(!target||!defs.get(target.type)?.blocks)throw Error('محتوای تکراری بخش '+source.id+' مقصد ندارد.');
   put(pair(target.id,'blocks'),source.id);target.blocks=structuredClone(source.blocks??[]);
  }
 }
 validateDocument(result,kind,manifest);return result;
}
