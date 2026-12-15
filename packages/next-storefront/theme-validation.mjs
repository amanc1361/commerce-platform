import {bindingOptions,safeURL,validateContentList} from "./content-rules.mjs";
export {bindingOptions,safeURL,validateContentList} from "./content-rules.mjs";
import fs from 'node:fs';
import path from 'node:path';

const id=/^[A-Za-z0-9_-]{1,80}$/;
const isId=v=>typeof v==='string'&&id.test(v);
const kinds=['home','product','category','page'];
const fieldTypes=['text','textarea','image','url','number','select','checkbox','list'];
const builtins={
 hero:{fields:{title:'text',text:'textarea',image:'image',label:'text',href:'url'}},
 text:{fields:{title:'text',text:'textarea',image:'image'}},
 'product-grid':{fields:{title:'text',category:'text',limit:'number'}},
 'product-main':{fields:{},kinds:['product']},
 specifications:{fields:{title:'text'},kinds:['product']},
 features:{fields:{title:'text'},blocks:true},
 faq:{fields:{title:'text'},blocks:true},
};
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const length=v=>typeof v==='string'?[...v].length:Infinity;
function requireValue(ok,message){if(!ok)throw Error(message)}
export function validateManifest(m){
 requireValue(object(m)&&isId(m.id)&&!['reference','classic'].includes(m.id)&&/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(m.version)&&typeof m.label==='string'&&m.label.trim()&&length(m.label)<=120&&m.contract_version===1&&[undefined,'','commerce:v1'].includes(m.inherits)&&Array.isArray(m.sections)&&m.sections.length<=50,'Invalid theme manifest');
 const sections=new Set(m.inherits?Object.keys(builtins):[]);
 for(const s of m.sections){
  requireValue(object(s)&&isId(s.type)&&!sections.has(s.type)&&typeof s.label==='string'&&s.label.trim()&&Array.isArray(s.fields)&&s.fields.length<=30&&[undefined,'','products'].includes(s.data)&&(!s.kinds||Array.isArray(s.kinds)&&s.kinds.every(k=>kinds.includes(k)))&&[undefined,true,false].includes(s.blocks)&&[undefined,true,false].includes(s.block_images)&&(!s.block_images||s.blocks),'Invalid or duplicate section');
  sections.add(s.type);const fields=new Set();
  for(const f of s.fields){
   requireValue(object(f)&&isId(f.key)&&!fields.has(f.key)&&typeof f.label==='string'&&f.label.trim()&&fieldTypes.includes(f.type)&&(!f.options||Array.isArray(f.options)&&f.options.length<=40&&f.options.every(v=>typeof v==='string'))&&[undefined,true,false].includes(f.required)&&[undefined,true,false].includes(f.fallback)&&[f.min,f.max].every(v=>v===undefined||Number.isSafeInteger(v))&&(f.min===undefined||f.max===undefined||f.min<=f.max),'Invalid field');
   requireValue(f.type!=='select'||f.options?.length,'Select field needs options');
   if(f.type==='list'){
    requireValue(Array.isArray(f.item_fields)&&f.item_fields.length>0&&f.item_fields.length<=12&&(f.min===undefined||f.min>=0&&f.min<=50)&&(f.max===undefined||f.max>=0&&f.max<=50),'Invalid list definition');
    const keys=new Set();for(const child of f.item_fields){requireValue(object(child)&&isId(child.key)&&!['id','__proto__','constructor','prototype'].includes(child.key)&&!keys.has(child.key)&&typeof child.label==='string'&&child.label.trim()&&fieldTypes.includes(child.type)&&child.type!=='list'&&!child.item_fields&&[undefined,true,false].includes(child.required)&&(!child.options||Array.isArray(child.options)&&child.options.length<=40&&child.options.every(v=>typeof v==='string'))&&(child.type!=='select'||child.options?.length)&&[child.min,child.max].every(v=>v===undefined||Number.isSafeInteger(v))&&(child.min===undefined||child.max===undefined||child.min<=child.max),'Invalid list item field');keys.add(child.key)}
   }else requireValue(!f.item_fields?.length,'Item fields require a list');
   fields.add(f.key);
  }
 }
 requireValue(sections.size>0,'Theme needs sections');
 return m;
}
export function definitions(m){
 const result=new Map();
 if(m.inherits==='commerce:v1')for(const [type,s]of Object.entries(builtins))result.set(type,{...s,fields:Object.entries(s.fields).map(([key,type])=>({key,type}))});
 for(const s of m.sections)result.set(s.type,s);
 return result;
}
export function validateDocument(d,kind,m){
 requireValue(Buffer.byteLength(JSON.stringify(d))<=256*1024,'Local page exceeds the 256 KiB API document limit');
 const defs=definitions(m);
 requireValue(kinds.includes(kind)&&object(d)&&d.version===1&&d.theme===m.id&&d.theme_version===m.version&&object(d.seo)&&length(d.seo.title)<=180&&length(d.seo.description)<=400&&[undefined,true,false].includes(d.seo.noindex)&&Array.isArray(d.sections)&&d.sections.length>0&&d.sections.length<=40,`Invalid ${kind} page identity, SEO or sections`);
 const seen=new Set();let purchase=0;
 for(const s of d.sections){
  const def=defs.get(s?.type);
  requireValue(object(s)&&def&&isId(s.id)&&!seen.has(s.id)&&object(s.settings)&&[undefined,true,false].includes(s.hidden)&&(!def.kinds?.length||def.kinds.includes(kind)),`Invalid section in ${kind}`);
  seen.add(s.id);if(s.type==='product-main'&&!s.hidden)purchase++;
  const fields=new Map(def.fields.map(f=>[f.key,f]));
  for(const f of def.fields)requireValue(!f.required||typeof s.settings[f.key]==='string'&&s.settings[f.key].trim(),`Required field ${s.id}.${f.key}`);
  for(const [key,v]of Object.entries(s.settings)){
   const f=fields.get(key);
   requireValue(f&&length(v)<=12000,`Invalid setting ${s.id}.${key}`);
   if(f.type==='list'){validateContentList(v,kind,f);continue}
   if(v.includes('{{')){
    const b=v.slice(2,-2);
    requireValue(v==='{{'+b+'}}'&&bindingOptions(kind,f.type).some(option=>option.key===b),`Invalid data binding ${s.id}.${key}`);
   }else if(['image','url'].includes(f.type))requireValue(safeURL(v),`Invalid URL ${s.id}.${key}`);
   if(f.type==='select')requireValue(v===''||f.options.includes(v),`Invalid choice ${s.id}.${key}`);
   if(f.type==='checkbox')requireValue(['','true','false'].includes(v),`Invalid checkbox ${s.id}.${key}`);
   if(f.type==='number'&&v!==''){
    const min=s.type==='product-grid'&&key==='limit'?1:f.min??0,max=s.type==='product-grid'&&key==='limit'?24:f.max??1000000;
    requireValue(Number.isSafeInteger(Number(v))&&String(Number(v))===v&&Number(v)>=min&&Number(v)<=max,`Invalid number ${s.id}.${key}`);
   }
  }
  requireValue(s.blocks===undefined||Array.isArray(s.blocks)&&s.blocks.length<=30&&(def.blocks||s.blocks.length===0),'Invalid content blocks');
  const blocks=new Set();
  for(const b of s.blocks||[]){requireValue(object(b)&&isId(b.id)&&!blocks.has(b.id)&&length(b.title)<=300&&length(b.text)<=4000,'Invalid content block');const {image="",href=""}=b;
   requireValue(def.block_images?image!==""&&safeURL(image)&&safeURL(href)&&Buffer.byteLength(image)<=4096&&Buffer.byteLength(href)<=4096&&!(image+href).includes("{{"):image===""&&href==="","Invalid slide image or link");
   blocks.add(b.id)}
 }
 requireValue(kind!=='product'||purchase===1,'Product page needs exactly one visible purchase section');
 return d;
}
export function appRoutes(directory,parts=[],found=new Set()){
 if(!fs.existsSync(directory))return found;
 for(const e of fs.readdirSync(directory,{withFileTypes:true})){
  if(e.isFile()&&/^page\.(tsx|ts|jsx|js)$/.test(e.name))found.add('/'+parts.join('/'));
  if(e.isDirectory()&&!e.name.startsWith('@')&&!e.name.startsWith('_')){
   const group=e.name.startsWith('(')&&e.name.endsWith(')');
   appRoutes(path.join(directory,e.name),group?parts:[...parts,e.name],found);
  }
 }
 return found;
}
export function buildPageDefinitions(manifest,pages={},contentPages={},mappings={}){
 requireValue(object(contentPages)&&object(mappings),'Invalid content pages or mappings');
 for(const mapping of Object.values(mappings))requireValue(object(mapping)&&Object.keys(mapping).every(key=>['section_map','field_map'].includes(key)),'Only section_map and field_map are allowed');
 const result=[];
 for(const [kind,document]of Object.entries(pages)){
  if(kind==='page')continue;
  result.push({kind,key:'default',name:({home:'صفحه اصلی',product:'محصول',category:'دسته‌بندی'})[kind],document,...(mappings[kind]||{})});
 }
 for(const [key,document]of Object.entries(contentPages))result.push({kind:'page',key,name:document.seo?.title||key,document,...(mappings['page:'+key]||{})});
 requireValue(result.length<=30,'At most 30 page definitions are supported');
 const scopes=new Set();
 for(const p of result){
  requireValue(isId(p.key)&&typeof p.name==='string'&&p.name.length>0&&length(p.name)<=120&&object(p.document),'Invalid page definition');
  validateDocument(p.document,p.kind,manifest);
  requireValue(!Object.keys(mappings[p.kind==='page'?'page:'+p.key:p.kind]||{}).some(k=>!['section_map','field_map'].includes(k)),'Only section_map and field_map are allowed');
  const scope=p.kind==='page'?'page:'+p.key:p.kind;scopes.add(scope);
  const targets=new Map(p.document.sections.map(s=>[s.id,s]));
  requireValue(p.section_map===undefined||object(p.section_map),'Invalid section mapping');
  const used=new Set();
  for(const [from,to]of Object.entries(p.section_map||{})){requireValue(isId(from)&&targets.has(to)&&!used.has(to),'Invalid or duplicate section mapping');used.add(to)}
  requireValue(p.field_map===undefined||Array.isArray(p.field_map),'Invalid field mappings');
  const sources=new Set(),destinations=new Set();
  for(const f of p.field_map||[]){
   const source=f.from_section+'/'+f.from_field,destination=f.to_section+'/'+f.to_field;
   requireValue(isId(f.from_section)&&isId(f.from_field)&&definitions(manifest).get(targets.get(f.to_section)?.type)?.fields.some(field=>field.key===f.to_field)&&!sources.has(source)&&!destinations.has(destination),'Invalid field mapping');
   if(f.item_map!==undefined){
    const field=definitions(manifest).get(targets.get(f.to_section)?.type)?.fields.find(field=>field.key===f.to_field);
    requireValue(object(f.item_map)&&field?.type==='list'&&Object.keys(f.item_map).length<=12,'Invalid list column mapping');
    const used=new Set();for(const [from,to]of Object.entries(f.item_map)){requireValue(isId(from)&&from!=='id'&&field.item_fields.some(child=>child.key===to)&&!used.has(to),'Invalid list column destination');used.add(to)}
   }
   sources.add(source);destinations.add(destination);
  }
  requireValue(!Object.keys(p).some(k=>!['kind','key','name','document','section_map','field_map'].includes(k)),'Unknown page mapping property');
 }
 for(const key of Object.keys(mappings))requireValue(scopes.has(key),'Mapping refers to an unknown page');
 return result;
}
export function checkProject(root){
 const manifest=validateManifest(JSON.parse(fs.readFileSync(path.join(root,'theme/manifest.json'),'utf8')));
 const pagesFile=path.join(root,'theme/pages.json'),capabilitiesFile=path.join(root,'theme/capabilities.json');
 let pages,capabilities;
 if(fs.existsSync(pagesFile)){
  pages=JSON.parse(fs.readFileSync(pagesFile,'utf8'));
  requireValue(object(pages)&&Object.keys(pages).length>0,'Invalid local page definitions');
  for(const [kind,d]of Object.entries(pages)){
   // Empty generic pages are development placeholders, never deployable pages.
   if(kind==='page'&&Array.isArray(d?.sections)&&d.sections.length===0)continue;
   validateDocument(d,kind,manifest);
  }
 }
 if(fs.existsSync(capabilitiesFile)){
  capabilities=JSON.parse(fs.readFileSync(capabilitiesFile,'utf8'));
  requireValue(object(capabilities)&&Object.keys(capabilities).length<=30,'Invalid capabilities');
  const routes=new Set([...appRoutes(path.join(root,'app')),...appRoutes(path.join(root,'src/app'))]);
  for(const [key,route]of Object.entries(capabilities)){
   requireValue(/^[a-z][a-z0-9_-]{0,40}$/.test(key)&&typeof route==='string'&&route.length<=160&&route.startsWith('/')&&!route.startsWith('//')&&!/[.\\?\r\n]/.test(route),'Invalid page capability');
   requireValue(routes.has(route),`Page ${route} is not implemented`);
  }
 }
 const load=name=>fs.existsSync(path.join(root,'theme',name))?JSON.parse(fs.readFileSync(path.join(root,'theme',name),'utf8')):{};
 const pageDefinitions=buildPageDefinitions(manifest,pages||{},load('content-pages.json'),load('page-mappings.json'));
 requireValue(Buffer.byteLength(JSON.stringify(pageDefinitions))<=1024*1024,'Page definitions exceed 1 MiB');
 return {manifest,pages,capabilities,pageDefinitions};
}

