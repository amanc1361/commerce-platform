import {htmlComponent} from "./static-html.mjs";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import {savedSections,openSection} from "./saved-sections.mjs";

// Read source text as data. Never load a selected project's JS, dependencies or config.
export function inspectSection({jsx,css,kind},dryRun){
  if(!jsx||typeof jsx.text!=="string"||!/^.+\.(?:[jt]sx?|html?)$/i.test(jsx.name)||/[\\/]/.test(jsx.name))
    throw Error("فایل کامپوننت معتبر نیست.");
  const original=jsx;
  if(/\.html?$/i.test(jsx.name)){
    try{jsx={name:"component.tsx",text:htmlComponent(jsx.text)}}
    catch(error){return {status:"manual",reason:error.message}}
  }
  const source=ts.createSourceFile("component.tsx",jsx.text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  if(source.parseDiagnostics.length){
    const line=source.getLineAndCharacterOfPosition(source.parseDiagnostics[0].start??0).line+1;
    return {status:"manual",reason:"خط "+line+"، ساختار JSX معتبر نیست."};
  }
  const styles=source.statements.filter(s=>ts.isImportDeclaration(s)&&!s.importClause&&/^\.\/[\w-]+\.css$/.test(s.moduleSpecifier.text));
  const style=styles[0]?.moduleSpecifier.text.slice(2);
  if(style&&css===undefined)return {status:"css",style};
  if(style&&(!css||css.name!==style))return {status:"manual",reason:"فایل "+style+" کنار کامپوننت پیدا نشد یا بیش از حد بزرگ است."};
  if(!style&&css)throw Error("این کامپوننت فایل سبک انتخاب‌شده را وارد نمی‌کند.");
  // A marker can sit on a hardcoded element. Require the exact generated
  // component, its CSS and the matching local section definition.
  if(jsx.name.startsWith("imported-"))for(const entry of savedSections().sort((a,b)=>Number(b.kind===kind)-Number(a.kind===kind))){
    if(jsx.name!=="imported-"+entry.type+".tsx")continue;
    try{
      const section=openSection(entry);
      if(section.revision[0]===jsx.text&&section.revision[1]===(css?.text??"")){
        return {status:"connected",entry,count:section.result.fields.length};
      }
    }catch{ /* Hand-edited output must be checked again. */ }
  }
  let marker=false,hasJSX=false;
  function visit(node){
    if(ts.isJsxSelfClosingElement(node)||ts.isJsxOpeningElement(node)){
      hasJSX=true;
      if(/^Editable(Image|Text|Link|Source)$/.test(node.tagName.getText(source))||
        node.attributes.properties.some(p=>ts.isJsxAttribute(p)&&/^data-commerce-(field|background)$/.test(p.name.getText(source))))marker=true;
    }
    ts.forEachChild(node,visit);
  }
  visit(source);
  if(marker)return {status:"manual",reason:"نشانگر ویرایش پیدا شد. تطابق با شناسنامه و اتصال واقعی به داده را در پیش‌نمایش بررسی کنید."};
  if(!hasJSX)return {status:"other",reason:"بخش نمایشی JSX پیدا نشد."};
  try{
    const {fields}=dryRun({jsx:original===jsx?{name:"component.tsx",text:jsx.text}:{name:"component.html",text:original.text},css,kind});
    return {status:"convertible",count:fields.length,images:fields.filter(f=>f.type==="image").length};
  }catch(error){
    return {status:"manual",reason:error.message.replace(/^component\.tsx:(\d+):\d+ — /,"خط $1، ").replace(/ هیچ تغییری ثبت نشد\.$/,"")};
  }
}

export function inspectProject(folder,kind,dryRun){
  const root=fs.realpathSync(folder);
  const items=[];
  function walk(dir){
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      if(entry.name.startsWith(".")||["node_modules","dist","build","coverage","vendor","out"].includes(entry.name))continue;
      const file=path.join(dir,entry.name);
      if(entry.isDirectory()){walk(file);continue}
      if(!entry.isFile()||!/[.](?:[jt]sx|js|html?|vue|svelte|php)$/i.test(file))continue;
      const name=path.relative(root,file);
      if(!/\.(?:[jt]sx?|html?)$/i.test(file)){items.push({name,status:"manual",reason:"قالب باید به بخش‌های React یا SDK متصل شود."});continue}
      const bytes=fs.statSync(file).size;
      if(bytes>1048576){items.push({name,status:"manual",reason:"حجم فایل بیش از یک مگابایت است."});continue}
      const input={jsx:{name:entry.name,text:fs.readFileSync(file,"utf8")},kind};
      const check=data=>dryRun({...data,file});
      let result=inspectSection(input,check);
      if(result.status==="css"){
        const sheet=path.join(dir,result.style);
        const info=fs.lstatSync(sheet,{throwIfNoEntry:false});
        input.css=info?.isFile()&&info.size+bytes<=1048576?{name:result.style,text:fs.readFileSync(sheet,"utf8")}:null;
        result=inspectSection(input,check);
      }
      if(result.reason?.startsWith(file+":"))result.reason=result.reason.slice(file.length+1).replace(/^(\d+):\d+ — /,"خط $1، ");
      items.push({name,...result});
    }
  }
  walk(root);
  return items;
}
