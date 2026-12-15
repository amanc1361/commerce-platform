import ts from "typescript";

// Read data, never evaluate a module or copy expressions from the input.
export function swiperReader(fail){
  const imports=new Map(),styles=new Set(["swiper/css"]);
  const modules=new Set(),props=new Map();
  let tracks=0,slides=0;
  const reject=node=>fail(node,"این تنظیم Swiper به اتصال دستی نیاز دارد. فقط مقدارهای ثابت و ماژول‌های پشتیبانی‌شده را به کار ببرید.");
  function readImport(node){
    if(!ts.isImportDeclaration(node))return false;
    const path=node.moduleSpecifier.text;
    if(/^swiper\/css(?:\/(?:navigation|pagination|autoplay|bundle))?$/.test(path)&&!node.importClause&&!node.attributes){
      styles.add(path);
      return true;
    }
    const names=path==="swiper/react"?["Swiper","SwiperSlide"]:path==="swiper/modules"?["Navigation","Pagination","Autoplay"]:null;
    if(!names)return false;
    const clause=node.importClause;
    if(!clause||clause.name||clause.isType||node.attributes||!clause.namedBindings||!ts.isNamedImports(clause.namedBindings))reject(node);
    for(const entry of clause.namedBindings.elements){
      const name=(entry.propertyName||entry.name).text;
      if(!names.includes(name)||entry.isTypeOnly||imports.has(entry.name.text))reject(entry);
      imports.set(entry.name.text,name);
    }
    return true;
  }
  function widget(name){
    const tag=imports.get(name);
    if(tag==="Swiper"){tracks++;return tag}
    if(tag==="SwiperSlide"){slides++;return tag}
  }
  function record(node,parse){
    if(!ts.isObjectLiteralExpression(node)||node.properties.length>20)reject(node);
    const result=Object.create(null);
    for(const prop of node.properties){
      if(!ts.isPropertyAssignment(prop)||!(ts.isIdentifier(prop.name)||ts.isStringLiteral(prop.name)||ts.isNumericLiteral(prop.name)))reject(prop);
      const key=prop.name.text;
      if(Object.hasOwn(result,key))reject(prop);
      result[key]=parse(key,prop.initializer);
    }
    return result;
  }
  function bool(node){
    if(!node||node.kind===ts.SyntaxKind.TrueKeyword)return true;
    if(node.kind===ts.SyntaxKind.FalseKeyword)return false;
    reject(node);
  }
  function number(node,min,max,integer=false){
    if(!node||!ts.isNumericLiteral(node))reject(node);
    const n=Number(node.text);
    if(!Number.isFinite(n)||n<min||n>max||integer&&!Number.isInteger(n))reject(node);
    return n;
  }
  function sizing(key,node){
    if(key==="spaceBetween")return number(node,0,1000);
    if(key==="slidesPerView")return node&&ts.isStringLiteral(node)&&node.text==="auto"?"auto":number(node,0.1,30);
    if(key==="slidesPerGroup")return number(node,1,30,true);
    if(key==="centeredSlides")return bool(node);
    reject(node);
  }
  function option(prop){
    const key=prop.name.text;
    if(["className","dir","id","lang","title"].includes(key)||key?.startsWith("aria-"))return false;
    if(props.has(key)||!key)reject(prop);
    const node=ts.isJsxExpression(prop.initializer??prop)?prop.initializer.expression:prop.initializer;
    if(prop.initializer&&!node)reject(prop);
    let value;
    if(key==="modules"){
      if(!node||!ts.isArrayLiteralExpression(node))reject(prop);
      for(const el of node.elements){
        const name=ts.isIdentifier(el)&&imports.get(el.text);
        if(!["Navigation","Pagination","Autoplay"].includes(name))reject(el);
        modules.add(name);
      }
    }else if(key==="breakpoints"&&node){
      value=record(node,(width,options)=>{
        if(!/^[1-9]\d{0,4}$/.test(width))reject(options);
        return record(options,sizing);
      });
    }else if(key==="speed")value=number(node,0,10000);
    else if(key==="initialSlide")value=number(node,0,29,true);
    else if(["loop","rewind","grabCursor","allowTouchMove","autoHeight"].includes(key))value=bool(node);
    else if(["pagination","autoplay","navigation"].includes(key)){
      const name=key[0].toUpperCase()+key.slice(1);
      if(node&&ts.isObjectLiteralExpression(node)){
        value=record(node,(field,val)=>{
          if(key==="autoplay"&&field==="delay")return number(val,100,3600000);
          if(key==="autoplay"&&["disableOnInteraction","pauseOnMouseEnter","stopOnLastSlide"].includes(field)||
             key==="pagination"&&["clickable","dynamicBullets"].includes(field))return bool(val);
          reject(val);
        });
      }else value=bool(node);
      if(value)modules.add(name);
    }else value=sizing(key,node??prop);
    props.set(key,value);
    return true;
  }
  function finish(tree){
    if(!tracks&&!slides){
      if(imports.size||styles.size>1)fail(null,"ساختار اسلایدر Swiper پیدا نشد.");
      return;
    }
    let track=tree[0];
    while(track&&!track.widget&&track.children?.length===1)track=track.children[0];
    if(tree.length!==1||tracks!==1||track?.widget!=="Swiper"||slides<2||slides!==track.children.length||track.children.some(child=>child.widget!=="SwiperSlide"))
      fail(null,"یک Swiper مستقل با حداقل دو SwiperSlide هم‌شکل انتخاب کنید.");
    if(props.get("loop")&&props.get("rewind"))fail(null,"فقط یکی از loop و rewind را انتخاب کنید.");
    for(const name of modules)if(name!=="Autoplay")styles.add("swiper/css/"+name.toLowerCase());
    const list=[...modules].join(", ");
    const prefix=['"use client";','import {Swiper, SwiperSlide} from "swiper/react";',
      ...(list?['import {'+list+'} from "swiper/modules";']:[]),
      ...[...styles].map(path=>'import "' + path + '";')].join("\n")+"\n";
    const attributes=' data-commerce-swiper=""'+(list?' modules={['+list+']}':'')+
      [...props].filter(([key])=>key!=="modules").map(([key,v])=>' '+key+'={'+JSON.stringify(v)+'}').join("");
    return {prefix,attributes};
  }
  return {readImport,widget,option,finish};
}
