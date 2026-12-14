import fs from "node:fs";
import ts from "typescript";
import {checkProject,validateDocument,validateManifest} from "@commerce/next-storefront/theme-tools";

const manifestFile="theme/manifest.json", pagesFile="theme/pages.json";
const read=file=>fs.readFileSync(file,"utf8");
const supported=/^[a-z][a-z0-9-]{0,49}$/;
const kinds=["home","category","product","page"];

export function savedSections(){
  const pages=JSON.parse(read(pagesFile)),manifest=JSON.parse(read(manifestFile));
  const registry=read("theme/imported.ts");
  return kinds.flatMap(kind=>(pages[kind]?.sections||[]).flatMap(({id,type})=>{
    const def=manifest.sections.find(s=>s.type===type);
    if(!def||!supported.test(type)||!registry.includes('"./imported-'+type+'"')||
       !fs.existsSync("theme/imported-"+type+".tsx"))return [];
    return [{kind,id,type,label:def.label}];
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

export function openSection({kind,id}){
  const entry=savedSections().find(item=>item.kind===kind&&item.id===id);
  if(!entry)throw Error("بخش ذخیره‌شده پیدا نشد. صفحه را تازه کنید.");
  const {type}=entry;
  const pagesSource=read(pagesFile),manifestSource=read(manifestFile);
  const pages=JSON.parse(pagesSource),manifest=JSON.parse(manifestSource);
  const section=pages[kind].sections.find(s=>s.id===id);
  const definition=manifest.sections.find(s=>s.type===type);
  const fields=definition.fields.map(f=>({...f,value:section.settings[f.key]??""}));
  const prefix="theme/imported-"+type;
  const component=read(prefix+".tsx");
  const css=component.includes('"./imported-'+type+'.css"')?read(prefix+".css"):"";
  const tree=previewTree(component,type,fields);
  const files=[pagesFile,manifestFile];
  return {
    revision:[component,css],
    result:{...entry,fields,files,preview:{tree,css}},
    save(values,labels){
      for(const field of definition.fields){
        const label=labels?.[field.key];
        if(typeof label!=="string"||!label.trim()||label.length>120)throw Error("برای هر فیلد یک عنوان کوتاه بنویسید.");
        field.label=label.trim();
      }
      Object.assign(section.settings,values);
      validateManifest(manifest);
      validateDocument(pages[kind],kind,manifest);
      const written=[];
      try{
        for(const [file,original,object] of [[manifestFile,manifestSource,manifest],[pagesFile,pagesSource,pages]]){
          if(JSON.stringify(JSON.parse(original))===JSON.stringify(object))continue;
          written.push([file,original]);
          fs.writeFileSync(file,JSON.stringify(object,null,2)+"\n");
        }
        checkProject(process.cwd());
      }catch(error){
        for(const [file,original] of written)fs.writeFileSync(file,original);
        throw error;
      }
      return {fields,files:written.map(([file])=>file)};
    }
  };
}
