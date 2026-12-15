import {writeSource} from "./write-source.mjs";
import {detectSlides,repeatedLayout} from "./slider-import.mjs";
import {pageTarget} from "./page-target.mjs";
import {htmlComponent} from "./static-html.mjs";
import fs from "node:fs";
import ts from "typescript";
import {sectionCSS,mediaLabel} from "./section-css.mjs";
import {readStaticJSX} from "./static-jsx.mjs";
import {checkProject,validateDocument,validateManifest} from "@commerce/next-storefront/theme-tools";

export function convert({file,sourceText,id,label,kind:scope,apply=false,slider=false,preserve=false,labels={},values={},preview=false}){
const {file:pagesPath,kind,key:pageKey}=pageTarget(scope);
if(!/^[a-z][a-z0-9-]{0,49}$/.test(id)||!label?.trim()||!["home","category","product","page"].includes(kind))
 throw Error("نام بخش، شناسه یا صفحهٔ مقصد معتبر نیست.");
const read=path=>fs.readFileSync(path,"utf8");
const manifestPath="theme/manifest.json",registryPath="theme/imported.ts";
const componentPath="theme/imported-"+id+".tsx";
const registry=read(registryPath),marker="// commerce:sections";
const manifest=JSON.parse(read(manifestPath)),pages=JSON.parse(read(pagesPath));
if(!registry.includes(marker)||!read("theme/index.tsx").includes("...importedSections")||!Object.hasOwn(pages,pageKey))
 throw Error("ساختار کیت یا صفحه مقصد سازگار نیست.");
if(fs.existsSync(componentPath)||manifest.sections.some(s=>s.type===id)||pages[pageKey].sections.some(s=>s.id===id))
 throw Error("شناسه تکراری است. هیچ بخش قبلی جایگزین نشد.");
const source=ts.createSourceFile(file,/\.html?$/i.test(file)?htmlComponent(read(file)):sourceText??read(file),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const {root,instantiate,literal,fail,stylesheet,expand,inRow,aliases,swiper}=readStaticJSX(source);
const cssPath="theme/imported-"+id+".css";
if(stylesheet&&fs.existsSync(cssPath))throw Error("فایل سبک مقصد از قبل وجود دارد.");
const fields=[],settings={},used=new Set(),relativeImages=new Map();
let rowLabel="";
function bind(type,label,initial){
 if(fields.length>=150)throw Error("هر بخش حداکثر ۳۰ فیلد دارد. فهرست را به چند بخش کوچک‌تر تقسیم کنید.");
 if(rowLabel)label=rowLabel+" · "+label;
 const n=fields.length+1,key=type+n;
 const title=Object.hasOwn(labels,key)?labels[key]:label+" "+n.toLocaleString("fa-IR");
 if(typeof title!=="string"||!title.trim()||title.length>120)throw Error("برای هر فیلد یک عنوان کوتاه بنویسید.");
 fields.push({key,type,label:title.trim()});
 if(type==="image"&&typeof initial==="string"&&
    !/^(?:\/|[a-z][a-z0-9+.-]*:)/i.test(initial)&&/\.(?:png|jpe?g|webp)(?:[?#].*)?$/i.test(initial)){
  relativeImages.set(key,initial);
  if(apply&&!Object.hasOwn(values,key))throw Error("برای "+initial+" در استودیو عکس طرح یا یک جایگزین انتخاب کنید.");
  // A dry run still validates the rest of the document. Never persist this placeholder.
  initial="/pending-image.png";
 }
 settings[key]=Object.hasOwn(values,key)?values[key]:initial;
 return key;
}
const css=stylesheet?sectionCSS(file,stylesheet,id,bind):null;
function background(expr,view){
 if(!ts.isObjectLiteralExpression(expr))fail(expr);
 const styles=new Map();
 let field;
 for(const prop of expr.properties){
  if(!ts.isPropertyAssignment(prop)||!(ts.isIdentifier(prop.name)||ts.isStringLiteral(prop.name)))fail(prop);
  const name=prop.name.text;
  const raw=literal(prop.initializer);
  if(styles.has(name)||typeof raw!=="string")fail(prop);
  if(name==="backgroundImage"){
   const match=raw.match(/^url\(\s*(?:"([^"]+)"|'([^']+)'|([^()\s'"]+))\s*\)$/);
   if(!match)fail(prop,"پس‌زمینه باید یک تصویر با نشانی ثابت باشد.");
   const key=bind("image","تصویر پس‌زمینه",match[1]||match[2]||match[3]);
   used.add("editableBackground");
   styles.set(name,'editableBackground(section,context,"'+key+'")');
   field=key;
   view.background=key;
  }else if(["backgroundSize","backgroundPosition","backgroundRepeat","backgroundColor"].includes(name)&&/^[a-zA-Z0-9#.% -]+$/.test(raw)){
   styles.set(name,JSON.stringify(raw));
   view.style[name]=raw;
  }else fail(prop);
 }
 if(!field)fail(expr);
 return ' data-commerce-field="'+field+'" style={{'+[...styles].map(([key,v])=>key+":"+v).join(",")+'}}';
}
const tree=[];
function render(node,parent=tree){
 if(ts.isParenthesizedExpression(node))return render(node.expression,parent);
 if(ts.isJsxFragment(node))return "<>"+node.children.map(child=>content(child,"",null,parent)).join("")+"</>";
 if(!ts.isJsxElement(node)&&!ts.isJsxSelfClosingElement(node))fail(node);
 const open=ts.isJsxElement(node)?node.openingElement:node;
 const nested=instantiate(open,body=>render(body,parent));
 if(nested!==undefined)return nested;
 const original=open.tagName.getText(source);
 const widget=swiper.widget(original);
 const tag=widget?"div":aliases.get(original)??original;
 const textTag=/^(h[1-6]|p|strong|span|small|em|b|li)$/.test(tag);
 if(!textTag&&!/^(div|article|header|footer|section|aside|nav|ul|ol|a|img|picture|source|figure|figcaption|br)$/.test(tag))fail(node);
 const attrs=new Map();
 const view={tag,widget,style:{},children:[]};
 parent.push(view);
 let style="";
 for(const prop of open.attributes.properties){
  if(!ts.isJsxAttribute(prop))fail(prop);
  if(widget==="Swiper"&&swiper.option(prop))continue;
  if(!prop.initializer)fail(prop);
  const key=prop.name.getText(source);
  const expr=ts.isJsxExpression(prop.initializer)?prop.initializer.expression:prop.initializer;
  if(!expr)fail(prop);
  if(key==="key"&&(inRow()||widget==="SwiperSlide")){literal(expr);continue}
  if(key==="style"&&!style&&/^(div|section|article|header|footer|aside|figure)$/.test(tag)){
   style=background(expr,view);
   continue;
  }
  if(attrs.has(key)||!(/^(className|id|dir|lang|title|aria-[a-z-]+)$/.test(key)||
   tag==="source"&&/^(srcSet|media|type)$/.test(key)||
   tag==="img"&&/^(src|alt|width|height|loading)$/.test(key)||tag==="a"&&key==="href"))fail(prop);
  const val=literal(expr);
  if(ts.isStringLiteral(prop.initializer)&&/&(#\d+|\w+);/.test(val))fail(prop);
  if(typeof val!=="string"&&!["height","width"].includes(key))fail(prop);
  if(key==="loading"&&!["lazy","eager"].includes(val))fail(prop);
  attrs.set(key,val);
 }
 view.attrs=Object.fromEntries(attrs);
 const children=ts.isJsxElement(node)?[...node.children]:[];
 const cssAttrs=css?.attributes(attrs.get("className")||"",tag,style,node,fail,view)||"";
 if(cssAttrs.includes("data-commerce-background"))used.add("editableBackground");
 const props=()=>cssAttrs+style+Array.from(attrs,([k,v])=>" "+k+"={"+JSON.stringify(v)+"}").join("");
 const editor=(name,key)=>{
  view.field=key;
  used.add(name);
  return name+' section={section} context={context} field="'+key+'"';
 };
 if(tag==="picture"){
  const parts=children.filter(c=>!(ts.isJsxText(c)&&!c.text.trim())&&!(ts.isJsxExpression(c)&&!c.expression));
  if(!parts.length||parts.some((c,i)=>!ts.isJsxSelfClosingElement(c)||(aliases.get(c.tagName.getText(source))??c.tagName.getText(source))!==(i===parts.length-1?"img":"source")))
   fail(node,"برای picture یک یا چند source و یک img انتهایی لازم است.");
 }
 const inPicture=ts.isJsxElement(node.parent)&&node.parent.openingElement.tagName.getText(source)==="picture";
 if(tag==="source"){
  const url=attrs.get("srcSet");
  if(!inPicture||children.length||!url||/[\s,]/.test(url))fail(node,"هر source در picture باید یک نشانی مستقل داشته باشد.");
  const media=attrs.get("media")||attrs.get("type")||"";
  const key=bind("image",media?"تصویر ویژه "+mediaLabel(media):"تصویر جایگزین",url);
  attrs.delete("srcSet");
  return "<"+editor("EditableSource",key)+props()+" />";
 }
 if(tag==="img"){
  if(children.length||!attrs.get("src"))fail(node);
  const key=bind("image",inPicture?"تصویر پیش‌فرض":"تصویر",attrs.get("src"));
  attrs.delete("src");
  const alt=attrs.get("alt");
  attrs.delete("alt");
  if(alt)view.altField=bind("text","توضیح تصویر",alt);
  return "<"+editor("EditableImage",key)+(alt?' altField="'+view.altField+'"':"")+props()+" />";
 }
 if(tag==="br"){if(children.length)fail(node);return "<br"+props()+" />"}
 let start=tag,end=tag;
 if(tag==="a"){
  if(!attrs.get("href"))fail(node);
  start=editor("EditableLink",bind("url","نشانی پیوند",attrs.get("href")));
  end="EditableLink";
  attrs.delete("href");
 }
 const single=textTag&&children.length===1;
 const body=children.map(child=>content(child,tag,single?props():null,view.children)).join("");
 if(single&&view.children[0]?.text)view.field=view.children[0].text;
 if(single&&(ts.isJsxText(children[0])||ts.isJsxExpression(children[0]))&&body.startsWith("<EditableText "))return body;
 return "<"+start+props()+">"+body+"</"+end+">";
}
function content(child,tag,attributes,parent){
 let text;
 if(ts.isJsxText(child)){
  if(/&(#\d+|\w+);/.test(child.text))fail(child);
  text=child.text;
 }else if(ts.isJsxExpression(child)){
  if(!child.expression)return "";
  const expanded=expand(child.expression,(element,index)=>{
   rowLabel="مورد "+(index+1).toLocaleString("fa-IR");
   const count=fields.length;
   try{
    const jsx=render(element,parent);
    if(count===fields.length)fail(element,"هر مورد باید حداقل یک فیلد قابل ویرایش داشته باشد.");
    return jsx;
   }finally{rowLabel=""}
  });
  if(expanded!==undefined)return expanded;
  text=String(literal(child.expression));
 }else return render(child,parent);
 if(!text.trim())return ts.isJsxExpression(child)?"{"+JSON.stringify(text)+"}":text;
 const key=bind(tag==="p"?"textarea":"text",/^h[1-6]$/.test(tag)?"عنوان":tag==="a"?"متن پیوند":"متن",text.trim());
 parent.push({text:key,before:text.match(/^\s*/)[0],after:text.match(/\s*$/)[0]});
 used.add("EditableText");
 const control='<EditableText section={section} context={context} field="'+key+'"';
 if(attributes!==null)return control+' as="'+tag+'"'+attributes+' />';
 const before=text.slice(0,text.length-text.trimStart().length);
 const after=text.slice(text.trimEnd().length);
 return before+control+" />"+after;
}
const jsx=render(root);
const cssOutput=css?.finish();
if(!fields.length)throw Error("فیلد قابل ویرایش پیدا نشد.");
const external=swiper.finish(tree);
const candidate=detectSlides(tree,fields,settings);
if(external&&!slider){slider=true;preserve=true}
if(slider&&!candidate)throw Error("برای هر اسلاید یک تصویر، حداکثر یک لینک، عنوان و توضیح ثابت لازم است. متن جایگزین تصویر باید خالی یا همان عنوان باشد.");
const layout=repeatedLayout(tree,candidate,id,external);
if(preserve&&(!slider||!layout))throw Error("برای حفظ طرح، ساختار و کلاس همهٔ موارد باید یکسان باشد. بخش‌های متفاوت را جداگانه متصل کنید.");
const keepCSS=css&&(!slider||preserve);
const sliderOnly=fields.length>30;
if(sliderOnly&&!candidate)throw Error("هر بخش حداکثر ۳۰ فیلد دارد. طرح را به چند بخش تقسیم کنید.");
if(sliderOnly&&apply&&!slider)throw Error("بیش از ۳۰ فیلد مستقل است. بخش را تقسیم کنید یا تبدیل به اسلایدر را انتخاب کنید.");
const asSlides=slider||sliderOnly;
manifest.sections.push({type:id,label,kinds:[kind],...(asSlides?{fields:[],blocks:true,block_images:true}:{fields})});
pages[pageKey].sections.push(asSlides?{id,type:id,settings:{},blocks:candidate.blocks}:{id,type:id,settings});
validateManifest(manifest);
validateDocument(pages[pageKey],kind,manifest);
const name="Imported_"+id.replaceAll("-","_");
const component=preserve?
 (external?.prefix||"")+(css?'import "./imported-'+id+'.css";\n':'')+'import {safeURL, type SectionComponent} from "@commerce/storefront-contract";\nexport const '+name+' : SectionComponent = ({section}) => (\n  '+layout+'\n);\n':
 slider?'import {EditableSlider} from "@commerce/next-storefront/slider";\nexport const '+name+' = EditableSlider;\n':(css?'import "./imported-'+id+'.css";\n':'')+'import type {SectionComponent} from "@commerce/storefront-contract";\nimport {'+[...used].join(", ")+'} from "@commerce/next-storefront/editable";\nexport const '+name+' : SectionComponent = ({section,context}) => (\n  '+jsx+'\n);\n';
const nextRegistry='import {'+name+'} from "./imported-'+id+'";\n'+registry.replace(marker,JSON.stringify(id)+": "+name+",\n  "+marker);
const result={...(external?{swiper:true}:{}),...(candidate?{slideCount:candidate.blocks.length,sliderOnly,markedSlider:candidate.marked,canPreserve:!!layout}:{}),slider,fields:fields.map(f=>({...f,value:apply?settings[f.key]:relativeImages.get(f.key)??settings[f.key]})),files:[componentPath,...keepCSS?[cssPath]:[],registryPath,manifestPath,pagesPath]};
if(!apply&&preview)result.preview={tree,css:cssOutput||"",slides:candidate?.keys};
if(!apply)return result;
 const originals=new Map([manifestPath,pagesPath,registryPath].map(path=>[path,read(path)]));
 fs.writeFileSync(componentPath,component,{flag:"wx"});
 let createdCSS=false;
 try{
  if(keepCSS){fs.writeFileSync(cssPath,cssOutput,{flag:"wx"});createdCSS=true;}
  writeSource(registryPath,nextRegistry);
  writeSource(manifestPath,JSON.stringify(manifest,null,2)+"\n");
  writeSource(pagesPath,JSON.stringify(pages,null,2)+"\n");
  checkProject(process.cwd());
 }catch(error){
  for(const [path,data] of originals)writeSource(path,data);
  if(createdCSS)fs.unlinkSync(cssPath);
  fs.unlinkSync(componentPath);
  throw error;
 }
 return result;
}
