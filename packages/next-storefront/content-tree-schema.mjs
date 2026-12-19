import {validateComponentField,encodeComponentSetting} from './component-settings.mjs';
import {validateDataMapping} from './binding-policy.mjs';

const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const reserved=new Set(['__proto__','prototype','constructor','__commerce']);
const sources=new Set(['store','category','categories','product','products','purchase','productDescription']);
const business=new Set(['product','products','store','category','categories','purchase','price','price_rial','inventory','stock','quantity','variant_id','product_id']);
function requireValue(ok,message){if(!ok)throw Error(message)}
function keyFor(path){let n=2166136261;for(const c of JSON.stringify(path))n=Math.imul(n^c.charCodeAt(0),16777619);return 'f_'+(n>>>0).toString(16)}

/** Compile nested component props into the existing, flat admin contract.
 * Objects/fixed branches preserve the design; leaf lists retain the admin's
 * native add/remove/reorder/upload controls. No nested API field is invented. */
export function compileContentTree({id,label,kind,props}){
 requireValue(/^[a-z][a-z0-9-]{0,39}$/.test(id)&&typeof label==='string'&&label.trim()&&[...label].length<=120&&['home','product','category','page'].includes(kind)&&object(props),'Invalid content tree identity');
 const sections=[],used=new Set();let nodes=0,needsProducts=false;
 function section(){
  if(!sections.length||sections.at(-1).fields.length===30){
   const index=sections.length,type=index?id+'-data-'+(index+1):id;
   sections.push({id:type,type,label:index?label+' · ادامه '+(index+1):label,fields:[],settings:{}});
  }
  return sections.at(-1);
 }
 function visit(setting,path,labels,depth){
  requireValue(object(setting)&&depth<=12&&++nodes<=1000,'Content tree is too large or deeply nested');
  requireValue(setting.label===undefined||typeof setting.label==='string','Invalid content branch label');
  if(Object.hasOwn(setting,'field')){
   requireValue(Object.keys(setting).every(key=>['field','default'].includes(key))&&Object.hasOwn(setting,'default'),'Managed leaf needs field and default');
   requireValue(!business.has(String(path.at(-1))),'Business data must use a live source');
   const field={...setting.field,key:setting.field.key??keyFor(path)};
   validateComponentField(field);
   requireValue(!used.has(field.key),'Duplicate content tree field: '+field.key);used.add(field.key);
   field.label=[...labels,field.label].filter(Boolean).join(' / ');
   validateComponentField(field);
   const owner=section(),raw=encodeComponentSetting(field,setting.default,kind);
   owner.fields.push(field);owner.settings[field.key]=raw;
   return {type:'field',path,section:owner.id,field,fallback:setting.default};
  }
  if(Object.hasOwn(setting,'object')){
   requireValue(Object.keys(setting).every(key=>['object','label'].includes(key))&&object(setting.object),'Invalid content object');
   return {type:'object',entries:Object.fromEntries(Object.entries(setting.object).map(([key,value])=>{
    requireValue(/^[A-Za-z_$][\w$]*$/.test(key)&&!reserved.has(key)&&!/^on[A-Z]/.test(key),'Invalid content property');
    return [key,visit(value,[...path,key],setting.label?[...labels,setting.label]:labels,depth+1)];
   }))};
  }
  if(Object.hasOwn(setting,'items')){
   requireValue(Object.keys(setting).every(key=>['items','label'].includes(key))&&Array.isArray(setting.items)&&setting.items.length<=50,'Invalid fixed content branches');
   const ids=setting.items.map(item=>item?.object?.id?.value);
   requireValue(ids.every(id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(id))&&new Set(ids).size===ids.length,'Each fixed branch needs a unique stable object.id.value');
   return {type:'array',ids,items:setting.items.map((item,index)=>visit(item,[...path,ids[index]],[...labels,...(setting.label?[setting.label]:[])],depth+1))};
  }
  if(Object.hasOwn(setting,'source')){
   requireValue(Object.keys(setting).every(key=>['source','map'].includes(key))&&sources.has(setting.source),'Invalid live content source');
   if(setting.map)validateDataMapping(setting.source,setting.map);
   if(setting.source==='products')needsProducts=true;
   return {type:'source',source:setting.source,...(setting.map?{map:setting.map}:{})};
  }
  requireValue(Object.keys(setting).length===1&&Object.hasOwn(setting,'value')&&(setting.value===null||['string','number','boolean'].includes(typeof setting.value)),'Use field, object, items, source or a primitive technical value');
  requireValue(!business.has(String(path.at(-1))),'Business data must use a live source');
  requireValue(typeof setting.value!=='number'||Number.isFinite(setting.value),'Invalid technical number');
  return {type:'value',value:setting.value};
 }
 const tree=visit({object:props},[],[],0);
 requireValue(sections.length>0&&sections.length<=40,'Content tree must have editable fields and fit in a document');
 if(needsProducts)sections[0].data='products';
 return {format:'commerce-content-tree-v1',id,label,kind,tree,sections};
}
