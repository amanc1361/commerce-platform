import {htmlComponent} from "./static-html.mjs";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import {savedSections,openSection} from "./saved-sections.mjs";

// Only ask the folder picker for relative, explicitly named component files.
// A dependency is a single pure default export. It cannot inherit identifiers
// from the parent module or introduce code into the generated section.
function componentImports(source){
  return source.statements.filter(s=>ts.isImportDeclaration(s)&&s.importClause?.name&&
    !s.importClause.namedBindings&&!s.importClause.isType&&!s.attributes&&
    /^[A-Z]/.test(s.importClause.name.text)&&/^\.\/(?:[\w-]+\/)*[\w-]+(?:\.(?:[jt]sx|js))?$/.test(s.moduleSpecifier.text))
    .map(node=>{
      if(node.moduleSpecifier.text.split("/").some(part=>["node_modules","dist","build","out","vendor","coverage"].includes(part)))throw Error("وابستگی خارج از پوشه‌های طرح است.");
      const file=node.moduleSpecifier.text.slice(2);
      return {node,name:node.importClause.name.text,paths:/\.[jt]sx?$/.test(file)?[file]:
        ["tsx","jsx","js"].flatMap(ext=>[file+"."+ext,file+"/index."+ext])};
    });
}

// Rebuild the graph from the selected text on each round. Only the picker
// (or CLI walker) reads files. The server never resolves imports on disk.
function combine(source,parts=[]){
  const roots=componentImports(source);
  const choices=[],modules=new Map(),requests=new Map();
  function request(item,dir){
    const paths=item.paths.map(file=>dir+file);
    const key=paths.join("|");
    if(!requests.has(key)){
      if(requests.size>=30)throw Error("برای هر بخش حداکثر ۳۰ وابستگی محلی انتخاب کنید.");
      requests.set(key,requests.size);
      if(requests.size>parts.length)choices.push(paths);
    }
    const index=requests.get(key);
    if(index>=parts.length)return;
    const part=parts[index];
    if(!part||!paths.includes(part.name))throw Error("فایل "+paths[0]+" پیدا نشد یا چند فایل هم‌نام وجود دارد.");
    if(!modules.has(part.name)){
      const ast=ts.createSourceFile(part.name,part.text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
      const imports=componentImports(ast);
      const mod={ast,imports,children:new Map(),id:"CommercePart"+modules.size};
      modules.set(part.name,mod);
    }
    return modules.get(part.name);
  }
  if(roots.length>30)throw Error("برای هر بخش حداکثر ۳۰ وابستگی محلی انتخاب کنید.");
  const main=roots.map(item=>request(item,""));
  for(const mod of modules.values()){
    const dir=mod.ast.fileName.slice(0,mod.ast.fileName.lastIndexOf("/")+1);
    for(const item of mod.imports){
      if(mod.children.has(item.name))throw Error("نام تکراری در "+mod.ast.fileName);
      mod.children.set(item.name,request(item,dir));
    }
  }
  if(choices.length)return {status:"parts",choices};
  const visiting=new Set();
  function depth(mod){
    if(visiting.has(mod))throw Error("وابستگی حلقه‌ای در "+mod.ast.fileName);
    if(mod.depth)return mod.depth;
    visiting.add(mod);
    mod.depth=1+Math.max(0,...Array.from(mod.children.values(),depth));
    visiting.delete(mod);
    if(mod.depth>10)throw Error("تعداد لایه‌های کامپوننت بیشتر از ۱۰ است.");
    return mod.depth;
  }
  main.forEach(depth);
  let text=source.text;
  const definitions=[];
  const names=new Set();
  for(const [i,item] of roots.entries()){
    if(names.has(item.name))throw Error("نام تکراری "+item.name);
    names.add(item.name);
    definitions.push(inlineCard(item.name,main[i]));
  }
  for(const mod of modules.values()){
    if(!Array.from(modules.values()).some(m=>Array.from(m.children.values()).includes(mod)))continue;
    if(source.text.includes(mod.id))throw Error("تداخل نام "+mod.id);
    definitions.push(inlineCard(mod.id,mod));
  }
  const first=roots[0];
  for(const item of roots.reverse()){
    const replacement=item===first?definitions.join("\n")+"\n":"";
    text=text.slice(0,item.node.getStart())+replacement+text.slice(item.node.end);
  }
  if(Buffer.byteLength(text)>1048576)throw Error("حجم بخش ترکیبی بیشتر از یک مگابایت است.");
  return {text,dependencies:[...modules.keys()]};
}

function inlineCard(name,{ast:source,imports,children}){
  const bad=()=>{throw Error(source.fileName+" باید یک خروجی پیش‌فرض با JSX ثابت و ورودی‌های ساده داشته باشد. داده و سبک را از بخش اصلی بدهید.")};
  if(source.parseDiagnostics.length||source.statements.length!==imports.length+1)bad();
  const statement=source.statements.at(-1);
  const fn=ts.isExportAssignment(statement)&&!statement.isExportEquals?statement.expression:
    ts.isFunctionDeclaration(statement)&&statement.modifiers?.some(m=>m.kind===ts.SyntaxKind.DefaultKeyword)?statement:null;
  if(!fn||!(ts.isArrowFunction(fn)||ts.isFunctionDeclaration(fn))||!fn.body||fn.asteriskToken||
     fn.modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword)||fn.parameters.length>1)bad();
  const [param]=fn.parameters;
  if(param&&(!ts.isObjectBindingPattern(param.name)||param.dotDotDotToken||param.initializer))bad();
  const keys=new Set((param?.name.elements??[]).map(p=>p.name.text));
  const edits=[];
  function visit(n){
    if(ts.isJsxSelfClosingElement(n)||ts.isJsxOpeningElement(n)){
      const tag=n.tagName.getText(source);
      if(children.has(tag)){
        if(!ts.isJsxSelfClosingElement(n)||keys.has(tag))bad();
        edits.push({start:n.tagName.getStart(),end:n.tagName.end,id:children.get(tag).id});
      }else if(!/^[a-z][a-z0-9]*$/.test(tag))bad();
    }
    if(ts.isJsxExpression(n)&&n.expression){
      const e=n.expression;
      if(!(ts.isStringLiteralLike(e)||ts.isNumericLiteral(e)||ts.isIdentifier(e)&&keys.has(e.text)))bad();
    }
    ts.forEachChild(n,visit);
  }
  visit(fn.body);
  let body=fn.body.getText(source);
  const offset=fn.body.getStart();
  for(const edit of edits.reverse())body=body.slice(0,edit.start-offset)+edit.id+body.slice(edit.end-offset);
  return "function "+name+"("+(param?.getText(source)??"")+")"+
    (ts.isBlock(fn.body)?body:"{return ("+body+");}");
}

// Read source text as data. Never load a selected project's JS, dependencies or config.
export function inspectSection({jsx,css,kind,parts},dryRun){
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
    const combined=combine(source,parts);
    if(combined.status)return combined;
    const {text,dependencies}=combined;
    const {fields,slideCount,swiper}=dryRun({jsx:original===jsx?{name:"component.tsx",text}:{name:"component.html",text:original.text},css,kind});
    return {status:"convertible",...(dependencies.length?{combined:text,dependencies}:{}),
      photos:fields.filter(f=>f.type==="image").map(f=>f.value),slideCount,swiper,count:fields.length,images:fields.filter(f=>f.type==="image").length};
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
      const check=data=>dryRun({...data,file,sourceText:data.jsx.text});
      let result=inspectSection(input,check);
      if(result.status==="css"){
        const sheet=path.join(dir,result.style);
        const info=fs.lstatSync(sheet,{throwIfNoEntry:false});
        input.css=info?.isFile()&&info.size+bytes<=1048576?{name:result.style,text:fs.readFileSync(sheet,"utf8")}:null;
        result=inspectSection(input,check);
      }
      let size=bytes+Buffer.byteLength(input.css?.text??"");
      input.parts=[];
      while(result.status==="parts"){
        input.parts.push(...result.choices.map(paths=>{
          const matches=paths.filter(candidate=>{
            let current=dir;
            for(const segment of candidate.split("/")){
              current=path.join(current,segment);
              const stat=fs.lstatSync(current,{throwIfNoEntry:false});
              if(!stat||stat.isSymbolicLink()||!(current===path.join(dir,candidate)?stat.isFile():stat.isDirectory()))return false;
            }
            return true;
          });
          if(matches.length!==1)return null;
          const file=path.join(dir,matches[0]);
          size+=fs.statSync(file).size;
          return size>1048576?null:{name:matches[0],text:fs.readFileSync(file,"utf8")};
        }));
        result=size>1048576?{status:"manual",reason:"مجموع فایل‌ها بیش از یک مگابایت است."}:inspectSection(input,check);
      }
      delete result.combined;
      if(result.reason?.startsWith(file+":"))result.reason=result.reason.slice(file.length+1).replace(/^(\d+):\d+ — /,"خط $1، ");
      items.push({name,...result});
    }
  }
  walk(root);
  return items;
}
