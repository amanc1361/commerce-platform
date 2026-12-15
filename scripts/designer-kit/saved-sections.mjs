import {landingSliderDefinition,isLandingSliderDefinition} from '@commerce/next-storefront/slider-definition';
import {sameContentListSources} from "@commerce/next-storefront/content-rules";
import {attachedRevision,attachedPreview} from "./attached-sections.mjs";
import {writeSource} from "./write-source.mjs";
import {slideEditor} from "./slider-import.mjs";
import {transferPlan} from "./transfer.mjs";
import {pageTarget} from "./page-target.mjs";
import {createHash,randomUUID} from "node:crypto";
import fs from "node:fs";
import ts from "typescript";
import {checkProject,validateDocument,validateManifest} from "@commerce/next-storefront/theme-tools";

const mappingsFile="theme/page-mappings.json";
const contentFile="theme/content-pages.json";
const manifestFile="theme/manifest.json", pagesFile="theme/pages.json";
const read=file=>{
  const segments=file.split('/');let current='.';
  for(const segment of segments){current+='/'+segment;if(fs.lstatSync(current).isSymbolicLink())throw Error('فایل‌های ویرایش قالب نباید پیوند باشند.');}
  if(!fs.statSync(file).isFile())throw Error('فایل قالب باید معمولی باشد.');
  return fs.readFileSync(file,"utf8");
};
const supported=/^[a-z][a-z0-9-]{0,49}$/;
const kinds=["home","category","product","page"];

export function savedSections(){
  const {pages,manifest}=readPages();
  const registry=read("theme/imported.ts");
  return Object.keys(pages).flatMap(kind=>(pages[kind]?.sections||[]).flatMap(({id,type})=>{
    const def=manifest.sections.find(s=>s.type===type);
    if(!def||!supported.test(type))return [];
    const runtime=registry.includes('"./attached-'+type+'"')&&fs.existsSync("theme/attached-"+type+".tsx");
    const converted=registry.includes('"./imported-'+type+'"')&&fs.existsSync("theme/imported-"+type+".tsx");
    if(!runtime&&!converted)return [];
    return [{kind,id,type,label:def.label,runtime}];
  }));
}

// Read the limited TSX emitted by convert. Do not execute project code, even when
// the component has subsequently been edited outside the kit.
function previewTree(source,type,fields){
  const file=ts.createSourceFile("section.tsx",source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  function requireShape(ok){
    if(!ok)throw Error("ساختار این بخش با خروجی مبدل سازگار نیست. فایل‌های قالب تغییر نکردند.");
  }
  const name="Imported_"+type.replaceAll("-","_");
  const expr=file.statements.filter(ts.isVariableStatement)
    .flatMap(s=>s.declarationList.declarations).find(d=>d.name.getText(file)===name)?.initializer;
  requireShape(!file.parseDiagnostics.length&&expr&&ts.isArrowFunction(expr));
  const keys=new Set(fields.map(f=>f.key));
  const used=new Set();
  function field(key){
    requireShape(keys.has(key));
    used.add(key);
    return key;
  }
  function styles(expr,view){
    if(ts.isAsExpression(expr))expr=expr.expression;
    requireShape(ts.isObjectLiteralExpression(expr));
    for(const prop of expr.properties){
      requireShape(ts.isPropertyAssignment(prop));
      const key=prop.name.text, value=prop.initializer;
      if(ts.isCallExpression(value)){
        requireShape(value.expression.getText(file)==="editableBackground"&&value.arguments.length===3&&ts.isStringLiteral(value.arguments[2]));
        const binding=field(value.arguments[2].text);
        if(key==="backgroundImage")view.background=binding;
        else{
          requireShape(key==="--commerce-"+type+"-"+binding);
          (view.backgrounds??=[]).push(binding);
        }
      }else{
        requireShape(["backgroundSize","backgroundPosition","backgroundRepeat","backgroundColor"].includes(key)&&ts.isStringLiteral(value));
        view.style[key]=value.text;
      }
    }
  }
  function nodes(node){
    if(ts.isParenthesizedExpression(node))return nodes(node.expression);
    if(ts.isJsxFragment(node))return node.children.flatMap(nodes);
    if(ts.isJsxText(node)||ts.isJsxExpression(node)){
      const text=ts.isJsxText(node)?node.text:node.expression?.text;
      requireShape(typeof text==="string"&&!text.trim());
      return text.includes("\n")?[]:[{space:text}];
    }
    requireShape(ts.isJsxElement(node)||ts.isJsxSelfClosingElement(node));
    const open=ts.isJsxElement(node)?node.openingElement:node;
    const tag=open.tagName.getText(file);
    const view={attrs:{},style:{},children:[]};
    let as;
    for(const prop of open.attributes.properties){
      requireShape(ts.isJsxAttribute(prop)&&prop.initializer);
      const key=prop.name.getText(file);
      if(["section","context","data-commerce-style","data-commerce-background","data-commerce-field"].includes(key))continue;
      const val=ts.isJsxExpression(prop.initializer)?prop.initializer.expression:prop.initializer;
      requireShape(val);
      if(key==="style"){styles(val,view);continue}
      requireShape(ts.isStringLiteral(val)||ts.isNumericLiteral(val));
      if(key==="field"||key==="altField")view[key]=field(val.text);
      else if(key==="as")as=val.text;
      else{
        requireShape(/^(className|id|dir|lang|title|aria-[a-z-]+|width|height|loading|media|type)$/.test(key));
        view.attrs[key]=val.text;
      }
    }
    if(tag==="EditableText"){
      requireShape(view.field&&(!as||/^(h[1-6]|p|strong|span|small|em|b|li)$/.test(as)));
      view.tag=as||"span";
      view.children=[{text:view.field,before:"",after:""}];
    }else{
      const names=new Map([["EditableImage","img"],["EditableSource","source"],["EditableLink","a"]]);
      if(names.has(tag))requireShape(view.field);
      else requireShape(/^(div|article|header|footer|section|aside|nav|ul|ol|picture|figure|figcaption|br|h[1-6]|p|strong|span|small|em|b|li)$/.test(tag));
      view.tag=names.get(tag)||tag;
      if(ts.isJsxElement(node))view.children=node.children.flatMap(nodes);
    }
    return [view];
  }
  const tree=nodes(expr.body);
  requireShape(used.size===keys.size&&used.size>0);
  return tree;
}

const names={
  hero:"بنر معرفی",text:"متن و تصویر","product-grid":"فهرست محصولات",
  "product-main":"اطلاعات و خرید محصول",specifications:"مشخصات محصول",
  features:"ویژگی‌ها",faq:"پرسش‌های متداول"
};
const builtinFields={
  hero:["title","text","image","label","href"],text:["title","text","image"],
  "product-grid":["title","limit"],specifications:["title"],features:["title"],faq:["title"]
};
const schema={
  title:["عنوان","text","h2"],text:["توضیحات","textarea","p"],image:["تصویر","image","img"],
  label:["متن دکمه","text","strong"],href:["نشانی دکمه","url","small"],limit:["تعداد محصولات (۱ تا ۲۴)","number","span"]
};

function readPages(){
  const raw=read(pagesFile),content=read(contentFile),manifestRaw=read(manifestFile);
  const documents=JSON.parse(raw);
  const pages=Object.fromEntries(kinds.filter(kind=>Object.hasOwn(documents,kind)).map(kind=>[kind,documents[kind]]));
  for(const [key,doc] of Object.entries(JSON.parse(content)))pages["page:"+key]=doc;
  const mappings=read(mappingsFile);
  return {raw,content,pages,mappings,manifest:JSON.parse(manifestRaw),
    revision:createHash("sha256").update(JSON.stringify([raw,content,manifestRaw,mappings,read("theme/imported.ts"),read("theme/index.tsx")])).digest("hex")};
}

export function pageLibrary(){
  const {pages,manifest,revision}=readPages();
  const imported=savedSections();
  return {revision,undo:historyAvailable(undo,revision)?undo.at(-1).label:null,
    redo:historyAvailable(redo,revision)?redo.at(-1).label:null,pages:Object.keys(pages).map(kind=>({
    kind,seo:pages[kind].seo,sections:pages[kind].sections.map(({id,type,hidden})=>{
      const def=manifest.sections.find(s=>s.type===type);
      const builtin=!def&&manifest.inherits==="commerce:v1"&&Object.hasOwn(names,type);
      const editable=builtin?Object.hasOwn(builtinFields,type):type===landingSliderDefinition.type||imported.some(s=>s.kind===kind&&s.id===id);
      return {id,type,kind,label:def?.label??(builtin?names[type]:type),hidden:!!hidden,editable,builtin,runtime:imported.some(s=>s.kind===kind&&s.id===id&&s.runtime)};
    })
  }))};
}

// History is kept outside the project so backups never enter the delivery ZIP.
// Every step requires the exact project revision after the previous operation.
const undo=[],redo=[];
function historyAvailable(stack,revision){
  return stack.at(-1)?.revision===revision;
}
function replaceBatchChecked(changes){
  for(const [file,original]of changes)if(read(file)!==original)throw Error('فایل تغییر کرده است. بخش را دوباره باز کنید.');
  const written=[];
  try{
    for(const [file,original,updated]of changes){
      if(read(file)!==original)throw Error('ویرایش هم‌زمان شناسایی شد. بخش را دوباره باز کنید.');
      writeSource(file,updated);written.push([file,original,updated]);
    }
    checkProject(process.cwd());
    for(const [file,,updated]of written)if(read(file)!==updated)throw Error('فایل هنگام ذخیره تغییر کرده است.');
  }catch(error){
    const conflicts=[];
    for(const [file,original,updated]of written.reverse()){
      try{
        if(read(file)!==updated){conflicts.push(file);continue;}
        writeSource(file,original);
      }catch{conflicts.push(file)}
    }
    if(conflicts.length)throw Error('ویرایش جدید بازنویسی نشد؛ وضعیت این فایل‌ها را بررسی کنید: '+conflicts.join('، '));
    throw error;
  }
}
function replaceChecked(file,original,updated){replaceBatchChecked([[file,original,updated]])}

function commit(state,file,documents,scope,label){
  const original=file===mappingsFile?state.mappings:file===contentFile?state.content:state.raw;
  const updated=JSON.stringify(documents,null,2)+"\n";
  if(original===updated)return [];
  if(readPages().revision!==state.revision)throw Error("صفحه‌ها تغییر کرده‌اند. صفحه را تازه کنید.");
  replaceChecked(file,original,updated);
  if(!historyAvailable(undo,state.revision))undo.length=0;
  redo.length=0;
  undo.push({file,scope,label,value:original,revision:readPages().revision});
  if(undo.length>20)undo.shift();
  return [file];
}
export function stepHistory({revision,action}){
  const [from,to]=action==="undo"?[undo,redo]:action==="redo"?[redo,undo]:[[],[]];
  const state=readPages();
  if(state.revision!==revision||!historyAvailable(from,revision))throw Error("بازگشت به این نسخه ممکن نیست. صفحه را تازه کنید.");
  const step=from.at(-1);
  const current=step.file===mappingsFile?state.mappings:step.file===contentFile?state.content:state.raw;
  replaceChecked(step.file,current,step.value);
  from.pop();
  to.push({...step,value:current,revision:readPages().revision});
  return {...pageLibrary(),focus:step.scope};
}

function checkNewKey(state,key){
  if(typeof key!=="string"||key==="default"||!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(key))
    throw Error("برای نشانی از حروف کوچک انگلیسی، عدد، خط تیره یا زیرخط استفاده کنید.");
  if(state.pages["page:"+key])throw Error("این نشانی قبلاً ثبت شده است. صفحهٔ موجود را باز کنید.");
}
export function managePage({revision,kind,action,key}){
  const state=readPages();
  if(revision!==state.revision)throw Error("صفحه‌ها تغییر کرده‌اند. ابتدا فهرست را تازه کنید.");
  const target=pageTarget(kind);
  if(target.file!==contentFile||!state.pages[kind])throw Error("فقط صفحهٔ اختصاصی را می‌توانید تغییر دهید.");
  if(!["rename","remove"].includes(action))throw Error("عملیات نامعتبر است.");
  if(action==="rename")checkNewKey(state,key);
  const mappings=JSON.parse(read("theme/page-mappings.json"));
  if(Object.hasOwn(mappings,kind))throw Error("این نشانی در نگاشت نسخه استفاده شده است. ابتدا نگاشت را بررسی کنید.");
  const url="/pages/"+target.key;
  for(const [scope,doc] of Object.entries(state.pages)){
    if(scope===kind&&action==="remove")continue;
    for(const section of doc.sections){
      if(Object.values(section.settings).some(v=>typeof v==="string"&&v.split(/[?#]/)[0].replace(/\/$/,"")===url))
        throw Error("پیوند "+url+" هنوز در بخش "+section.id+" استفاده می‌شود. ابتدا آن را تغییر دهید.");
    }
  }
  const pages=JSON.parse(state.content);
  delete pages[target.key];
  if(action==="rename")pages[key]=state.pages[kind];
  commit(state,contentFile,pages,kind,action==="rename"?"تغییر نشانی":"حذف صفحه");
  return pageLibrary();
}

function writePage(state,scope,label="ویرایش محتوا"){
  const {file,kind,key}=pageTarget(scope);
  const original=file===contentFile?state.content:state.raw;
  const documents=JSON.parse(original);
  const doc=state.pages[scope];
  validateDocument(doc,kind,state.manifest);
  if(JSON.stringify(documents[key])===JSON.stringify(doc))return [];
  return commit(state,file,{...documents,[key]:doc},scope,label);
}

export function saveContentPage({revision,key,title,description,noindex,create}){
  const state=readPages();
  if(revision!==state.revision)throw Error("صفحه‌ها تغییر کرده‌اند. ابتدا فهرست را تازه کنید.");
  if(typeof key!=="string"||typeof create!=="boolean"||typeof noindex!=="boolean"||
    typeof title!=="string"||!title.trim()||[...title.trim()].length>120||
    typeof description!=="string"||[...description].length>400)throw Error("عنوان یا توضیحات صفحه معتبر نیست.");
  const scope="page:"+key;
  pageTarget(scope);
  if(create){
    checkNewKey(state,key);
    if(Object.keys(state.pages).filter(k=>k!=="page").length>=30)throw Error("سقف ۳۰ صفحهٔ قابل تحویل پر شده است.");
    if(!state.pages.page)throw Error("الگوی صفحهٔ محتوایی در قالب وجود ندارد.");
    state.pages[scope]=structuredClone(state.pages.page);
  }
  const doc=state.pages[scope];
  if(!doc)throw Error("صفحه پیدا نشد.");
  doc.seo={...doc.seo,title:title.trim(),description:description.trim(),noindex};
  writePage(state,scope,create?"ساخت صفحه":"تنظیمات صفحه");
  return pageLibrary();
}

export function changeLayout({revision,kind,id,action}){
  const state=readPages();
  if(revision!==state.revision)throw Error("چیدمان تغییر کرده است. صفحه را تازه کنید.");
  const list=Object.hasOwn(state.pages,kind)&&state.pages[kind]?.sections;
  const index=list?list.findIndex(s=>s.id===id):-1;
  if(index<0)throw Error("بخش انتخابی پیدا نشد.");
  const section=list[index];
  if(["duplicate","remove","toggle"].includes(action)&&section.type==="product-main")
    throw Error("بخش خرید محصول باید یک‌بار در صفحه و همیشه فعال باشد.");
  let selected=id;
  if(action==="duplicate"){
    if(list.length>=40)throw Error("صفحه حداکثر ۴۰ بخش دارد.");
    const copy=structuredClone(section);
    copy.id="copy-"+randomUUID();
    selected=copy.id;
    list.splice(index+1,0,copy);
  }else if(action==="remove"){
    list.splice(index,1);
    if(list.every(s=>s.hidden))throw Error("حداقل یک بخش باید در صفحه نمایش داده شود.");
    selected=list[Math.min(index,list.length-1)].id;
  }else if(action==="toggle"){
    if(section.hidden)delete section.hidden;
    else section.hidden=true;
    if(list.every(s=>s.hidden))throw Error("حداقل یک بخش باید در صفحه نمایش داده شود.");
  }else{
    const to=index+(action==="up"?-1:action==="down"?1:0);
    if(to<0||to>=list.length||to===index)throw Error("جابه‌جایی ممکن نیست.");
    [list[to],list[index]]=[section,list[to]];
  }
  writePage(state,kind,action==="remove"?"حذف بخش":action==="duplicate"?"تکثیر بخش":"تغییر چیدمان");
  return {...pageLibrary(),selected};
}

function openBuiltin(entry){
  const {kind,type,id}=entry;
  const state=readPages();
  const section=state.pages[kind].sections.find(s=>s.id===id);
  const fields=builtinFields[type].map(key=>{
    const [label,format]=schema[key];
    return {key,label,type:format,value:section.settings[key]??""};
  });
  const tree=fields.map(({key,label})=>({
    tag:schema[key][2],field:key,attrs:{},style:{},
    children:key==="image"?[]:[{text:key,before:"",after:""}],placeholder:label
  }));
  const css="body{padding:18px;background:#f3f8f6}body>*{display:block;min-height:32px;margin:6px 0;padding:6px;overflow-wrap:anywhere}img{max-height:150px;object-fit:contain}strong{color:#096656}small{direction:ltr;text-align:right}";
  return {
    revision:[state.revision],
    result:{...entry,theme:state.manifest.id,version:state.manifest.version,fields,files:[pageTarget(kind).file],preview:{tree,css}},
    save(values){
      if(Object.hasOwn(values,"limit")&&!/^(?:[1-9]|1\d|2[0-4])$/.test(values.limit))throw Error("تعداد محصولات باید بین ۱ تا ۲۴ باشد.");
      Object.assign(section.settings,values);
      const {href,label}=section.settings;
      if(type==="hero"&&(Object.hasOwn(values,"href")||Object.hasOwn(values,"label"))&&!!href!==!!label)
        throw Error("برای دکمه، متن و نشانی را با هم وارد یا هر دو را پاک کنید.");
      return {fields,files:writePage(state,kind)};
    }
  };
}

export function openSection({kind,id}){
  const item=pageLibrary().pages.find(p=>p.kind===kind)?.sections.find(s=>s.id===id);
  if(item?.builtin&&item.editable)return openBuiltin(item);
  if(item?.type===landingSliderDefinition.type){
    const state=readPages(),section=state.pages[kind].sections.find(section=>section.id===id);
    const definition=state.manifest.sections.find(definition=>definition.type===item.type);
    if(!isLandingSliderDefinition(definition))throw Error('قرارداد اسلایدر با SDK هماهنگ نیست.');
    const fields=definition.fields.map(field=>({...field,value:section.settings[field.key]??''}));
    return {revision:[state.revision],result:{...item,builtin:true,managedList:true,theme:state.manifest.id,version:state.manifest.version,fields,files:[pageTarget(kind).file],preview:attachedPreview(fields)},
      save(values){
        for(const [key,value]of Object.entries(values)){
          const field=definition.fields.find(field=>field.key===key);
          if(!field||typeof value!=='string')throw Error('مقدار فیلد اسلایدر معتبر نیست.');
          if(field.type==='list'&&!sameContentListSources(section.settings[key]??'',value))throw Error('اتصال داده زنده اسلاید قابل حذف نیست.');
          section.settings[key]=value;
        }
        validateDocument(state.pages[kind],pageTarget(kind).kind,state.manifest);
        return {managedList:true,fields,files:writePage(state,kind,'ویرایش اسلایدهای لندینگ')};
      }};
  }

  const entry=savedSections().find(item=>item.kind===kind&&item.id===id);
  if(!entry)throw Error("بخش ذخیره‌شده پیدا نشد. صفحه را تازه کنید.");
  const {type}=entry;
  const {file:pagesFile,key,kind:documentKind}=pageTarget(kind);
  const initial=readPages();
  const pagesSource=read(pagesFile),manifestSource=read(manifestFile);
  const pages=JSON.parse(pagesSource),manifest=JSON.parse(manifestSource);
  const section=pages[key].sections.find(s=>s.id===id);
  const definition=manifest.sections.find(s=>s.type===type);
  const fields=definition.fields.map(f=>({...f,value:section.settings[f.key]??""}));
  if(entry.runtime){
    const sourceRevision=attachedRevision(type);
    const runtimeFields=fields.map(field=>({...field,fallback:!!field.fallback&&!field.required,inherited:!Object.hasOwn(section.settings,field.key)}));
    return {
      revision:[sourceRevision,initial.revision],
      result:{...entry,builtin:true,runtime:true,theme:manifest.id,version:manifest.version,fields:runtimeFields,files:[pagesFile],preview:attachedPreview(runtimeFields)},
      save(values){
        if(attachedRevision(type)!==sourceRevision||readPages().revision!==initial.revision)throw Error("سورس یا محتوای قالب تغییر کرده است. بخش را دوباره باز کنید.");
        for(const [key,value]of Object.entries(values)){
          const field=definition.fields.find(field=>field.key===key);if(!field)throw Error("فیلد ناشناخته است.");
          if(value&&typeof value==='object'&&value.inherit===true){if(!field.fallback||field.required||(section.settings[key]??'').includes('{{'))throw Error("اتصال داده یا فیلد الزامی قابل حذف نیست.");delete section.settings[key]}
          else if(typeof value==='string'){if(field.type==='list'&&!sameContentListSources(section.settings[key]??'',value))throw Error('اتصال داده زنده در ردیف‌های فهرست قابل تغییر نیست.');section.settings[key]=value;}
          else throw Error("مقدار فیلد معتبر نیست.");
        }
        validateDocument(pages[key],documentKind,manifest);
        initial.pages[kind]=pages[key];
        return {runtime:true,fields:runtimeFields,files:writePage(initial,kind,"ویرایش محتوای بخش پویا")};
      }
    };
  }
  const prefix="theme/imported-"+type;
  const component=read(prefix+".tsx");
  const css=component.includes('"./imported-'+type+'.css"')?read(prefix+".css"):"";
  if(definition.block_images){
    const editor=slideEditor(section);
    return {
      revision:[component,css,initial.revision],
      result:{...entry,builtin:true,slider:true,slideCount:section.blocks?.length||0,fields:editor.fields,files:[pagesFile],preview:editor.preview},
      save(values){
        editor.update(values);
        validateDocument(pages[key],documentKind,manifest);
        initial.pages[kind]=pages[key];
        return {fields:editor.fields,files:writePage(initial,kind),slider:true,slideCount:section.blocks?.length||0};
      }
    };
  }
  const tree=previewTree(component,type,fields);
  const files=[pagesFile,manifestFile];
  return {
    revision:[component,css],
    result:{...entry,theme:manifest.id,version:manifest.version,fields,files,preview:{tree,css}},
    save(values,labels){
      for(const field of definition.fields){
        const label=labels?.[field.key];
        if(typeof label!=="string"||!label.trim()||label.length>120)throw Error("برای هر فیلد یک عنوان کوتاه بنویسید.");
        field.label=label.trim();
      }
      Object.assign(section.settings,values);
      validateManifest(manifest);
      validateDocument(pages[key],documentKind,manifest);
      if(JSON.stringify(manifest)===JSON.stringify(JSON.parse(manifestSource))){
        initial.pages[kind]=pages[key];
        return {fields,files:writePage(initial,kind)};
      }
      if(readPages().revision!==initial.revision||read(prefix+'.tsx')!==component||(css&&read(prefix+'.css')!==css))throw Error('سورس یا محتوای قالب تغییر کرده است. بخش را دوباره باز کنید.');
      const changes=[[manifestFile,manifestSource,manifest],[pagesFile,pagesSource,pages]]
        .filter(([,original,object])=>JSON.stringify(JSON.parse(original))!==JSON.stringify(object))
        .map(([file,original,object])=>[file,original,JSON.stringify(object,null,2)+'\n']);
      replaceBatchChecked(changes);
      return {fields,files:changes.map(([file])=>file)};
    }
  };
}

export function transferPage({scope,previous,revision,choices}){
  const state=readPages();
  if(revision!==state.revision)throw Error("صفحه یا نگاشت تغییر کرده است. استودیو را تازه و دوباره مقایسه کنید.");
  if(scope==="page"||!Object.hasOwn(state.pages,scope))throw Error("یک صفحهٔ قابل انتشار را انتخاب کنید.");
  const mappings=JSON.parse(state.mappings);
  const plan=transferPlan({previous,manifest:state.manifest,document:state.pages[scope],
    kind:pageTarget(scope).kind,mapping:mappings[scope],choices});
  if(choices===undefined)return plan;
  commit(state,mappingsFile,{...mappings,[scope]:plan},scope,"اتصال محتوای نسخهٔ قبلی");
  return pageLibrary();
}
