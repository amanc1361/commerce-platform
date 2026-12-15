import {attachmentReport} from "./attachment-report.mjs";
import {pageTarget} from "./page-target.mjs";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {createHash,randomBytes} from "node:crypto";
import {transferPage,openSection,savedSections,pageLibrary,changeLayout,saveContentPage,managePage,stepHistory} from "./saved-sections.mjs";
import {validateComponentSetting} from "@commerce/next-storefront/component-settings";
import {validateContentList} from "@commerce/next-storefront/content-rules";
import {bindingOptions} from "@commerce/next-storefront/theme-tools";
import {inspectSection} from "./project-review.mjs";
import {convert} from "./conversion.mjs";

const live=process.argv.includes("--design")?await (await import("./design-preview.mjs")).designPreview():null;
const token=randomBytes(32).toString("hex");
const assets=new Map([
  ["/",["scripts/studio.html","text/html; charset=utf-8"]],
  ["/project-report.mjs",["scripts/project-report.mjs","text/javascript; charset=utf-8"]],
  ["/studio.js",["scripts/studio.js","text/javascript; charset=utf-8"]],
  ["/studio-list-editor.mjs",["scripts/studio-list-editor.mjs","text/javascript; charset=utf-8"]],
  ["/regular.woff",["public/assets/sans-fa.woff","font/woff"]],
  ["/bold.woff",["public/assets/sans-fa-bold.woff","font/woff"]],
]);
const hash=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
// Only embed local public images. The frame cannot request external resources.
function localImages(fields){
  const images={};
  const root=fs.realpathSync("public")+path.sep;
  const types=new Map(Object.entries({".svg":"svg+xml",".jpg":"jpeg",".jpeg":"jpeg",".png":"png",".webp":"webp",".gif":"gif",".avif":"avif"}));
  let remaining=8*1024*1024;
  for(const {key,type,value} of fields){
    if(type!=="image"||typeof value!=="string"||!/^\/(?!\/)/.test(value))continue;
    try{
      const file=fs.realpathSync(path.resolve(root,"."+decodeURIComponent(value.split(/[?#]/)[0])));
      const format=types.get(path.extname(file).toLowerCase());
      if(!format||!file.startsWith(root))continue;
      const stat=fs.statSync(file);
      if(!stat.isFile()||stat.size>remaining)continue;
      remaining-=stat.size;
      images[key]="data:image/"+format+";base64,"+fs.readFileSync(file,"base64");
    }catch{ /* Missing files are flagged in the field list. */ }
  }
  return images;
}
function prepareEdits(fields,edits={},kind="home"){
  const values={},uploads=[];
  let bytes=0;
  function image(value,label){
    const match=/^data:image\/(png|jpeg|webp);base64,/.exec(value);if(!match)throw Error("نوع تصویر "+label+" معتبر نیست.");
    const buffer=Buffer.from(value.slice(match[0].length),"base64"),format=match[1];
    const valid=format==='png'?buffer.subarray(0,8).toString('hex')==='89504e470d0a1a0a':format==='jpeg'?buffer.subarray(0,3).toString('hex')==='ffd8ff':buffer.toString('latin1',0,4)==='RIFF'&&buffer.toString('latin1',8,12)==='WEBP';
    if(!valid)throw Error("محتوای تصویر معتبر نیست.");bytes+=buffer.length;if(bytes>8*1024*1024)throw Error("حجم مجموع تصاویر بیش از ۸ مگابایت است.");
    const url='/studio-'+randomBytes(12).toString('hex')+'.'+format;uploads.push({file:'public'+url,buffer});return url;
  }
  for(const field of fields){
    const {key,type,options=[]}=field;
    if(!Object.hasOwn(edits,key))continue;
    const value=edits[key];
    if(value&&typeof value==='object'&&value.inherit===true){if(!field.fallback||field.source)throw Error("بازگشت به طرح برای این فیلد مجاز نیست.");values[key]={inherit:true};continue}
    if(type==='list'){
      if(typeof value!=='string')throw Error("فهرست معتبر نیست.");let rows;try{rows=JSON.parse(value)}catch{throw Error("فهرست قابل خواندن نیست.")}
      if(!Array.isArray(rows)||rows.length>50)throw Error("فهرست معتبر نیست.");
      const next=rows.map(row=>{if(!row||typeof row!=='object'||Array.isArray(row))throw Error("ردیف فهرست معتبر نیست.");const result={...row};for(const child of field.item_fields??[])if(child.type==='image'&&typeof result[child.key]==='string'&&result[child.key].startsWith('data:'))result[child.key]=image(result[child.key],child.label);return result});
      const raw=JSON.stringify(next);if([...raw].length>12000)throw Error("حجم فهرست بیش از حد مجاز است.");validateContentList(raw,pageTarget(kind).kind,field);values[key]=raw;continue;
    }
    if(value&&typeof value==="object"&&options.some(option=>option.key===value.source)){
      values[key]="{{"+value.source+"}}";
      continue;
    }
    if(typeof value!=="string"||value.includes("{{"))throw Error("منبع داده را از فهرست همان فیلد انتخاب کنید.");
    if(type==="image"&&!value){if(field.required||field.source)throw Error("تصویر الزامی یا متصل به منبع اصلی را با تصویر خالی جایگزین نکنید.");values[key]="";continue;}
    if(type!=="image"){
      if(['number','select','checkbox'].includes(type))validateComponentSetting({key:field.key,label:field.label,type,required:field.required,fallback:field.fallback,min:field.min??(type==='number'?0:undefined),max:field.max,options:type==='select'?field.choices:undefined},value,pageTarget(kind).kind);
      if(value.length>12000)throw Error("متن فیلد بیش از حد طولانی است.");
      values[key]=value;
      continue;
    }
    const match=/^data:image\/(png|jpeg|webp);base64,/.exec(value);
    if(!match)throw Error("تصویر باید PNG، JPEG یا WebP باشد.");
    const buffer=Buffer.from(value.slice(match[0].length),"base64");
    const format=match[1];
    const valid=format==="png"?buffer.subarray(0,8).toString("hex")==="89504e470d0a1a0a":
      format==="jpeg"?buffer.subarray(0,3).toString("hex")==="ffd8ff":
      buffer.toString("latin1",0,4)==="RIFF"&&buffer.toString("latin1",8,12)==="WEBP";
    if(!valid)throw Error("محتوای تصویر با نوع آن سازگار نیست.");
    bytes+=buffer.length;
    if(bytes>8*1024*1024)throw Error("حجم کل تصاویر جایگزین حداکثر ۸ مگابایت است.");
    values[key]="/studio-"+randomBytes(12).toString("hex")+"."+format;
    uploads.push({file:"public"+values[key],buffer});
  }
  return {values,uploads};
}
let preview;
function handle(input,apply,inspect=false){
  const {id,label,kind,jsx,css}=input;
  const existing=input.existing===true?openSection({kind,id}):null;
  if(!existing&&(typeof id!=="string"||typeof label!=="string"||!label.trim()||label.length>100||
     !/^[a-z][a-z0-9-]{0,49}$/.test(id)))throw Error("نام بخش یا شناسه معتبر نیست.");
  if(!existing&&(typeof jsx?.name!=="string"||!/^[\w.-]+\.(?:[jt]sx|html?)$/i.test(jsx?.name)||typeof jsx?.text!=="string"||
     (css&&(typeof css.name!=="string"||!/^[\w-]+\.css$/.test(css.name)||typeof css.text!=="string"))))
    throw Error("یک فایل HTML، JSX یا TSX و در صورت نیاز یک فایل CSS هم‌نام با مسیر واردشده انتخاب کنید.");
  const digest=hash([existing?.revision,id,label,kind,jsx,css,...["manifest.json","pages.json","content-pages.json","imported.ts","index.tsx"].map(f=>fs.readFileSync("theme/"+f,"utf8"))]);
  if(apply&&(!preview||preview.digest!==digest||input.ticket!==preview.ticket))
    throw Error("فایل‌ها یا پروژه تغییر کرده‌اند. بررسی را دوباره اجرا کنید.");
  const {values,uploads}=apply?prepareEdits(preview.fields,input.edits,kind):{values:{},uploads:[]};
  const created=[];
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"commerce-studio-"));
  try{
    let file;
    if(!existing){
      file=path.join(dir,jsx.name);
      fs.writeFileSync(file,jsx.text);
      if(css)fs.writeFileSync(path.join(dir,css.name),css.text);
    }
    for(const {file,buffer} of uploads){
      const fd=fs.openSync(file,"wx");
      created.push(file);
      try{fs.writeFileSync(fd,buffer)}finally{fs.closeSync(fd)}
    }
    const result=existing
      ? (apply?existing.save(values,input.labels):existing.result)
      : convert({file,id,values,label:label.trim(),kind,apply,slider:apply&&input.slider===true,preserve:apply&&input.preserve===true,preview:!apply,labels:apply?input.labels:{}});
    if(!existing&&!apply&&css&&!result.files.some(f=>f.endsWith(".css")))throw Error("فایل CSS انتخاب شده ولی در کامپوننت وارد نشده است.");
    if(inspect)return result;
    if(apply){preview=undefined;result.files.push(...created);return result}
    for(const f of result.fields){
      f.choices=f.type==="select"?(f.options??[]):[];
      f.options=result.slider||result.sliderOnly||f.type==="list"?[]:bindingOptions(pageTarget(kind).kind,f.type);
      f.source=f.options.find(o=>f.value==="{{"+o.key+"}}")?.key;
    }
    let listImageBudget=8*1024*1024;
    for(const field of result.fields.filter(field=>field.type==='list')){
      try{const rows=JSON.parse(field.value||'[]');field.localImages={};for(const row of rows)for(const child of field.item_fields??[])if(child.type==='image'&&row[child.key]&&!field.localImages[row[child.key]]){const image=localImages([{key:'image',type:'image',value:row[child.key]}]).image;if(image&&image.length<=listImageBudget){field.localImages[row[child.key]]=image;listImageBudget-=image.length}}}catch{/* Validation reports malformed lists on save. */}
    }
    result.preview.images=localImages(result.fields);
    preview={digest,fields:result.fields,ticket:randomBytes(16).toString("hex")};
    return {...result,ticket:preview.ticket};
  }catch(error){
    for(const file of created)fs.unlinkSync(file);
    throw Error(error.message.replaceAll(dir+path.sep,""));
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
}

const server=http.createServer(async(req,res)=>{
  const host="127.0.0.1:"+server.address().port;
  res.setHeader("Cache-Control","no-store");
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Content-Security-Policy","default-src 'self'; frame-src 'self' "+(live?.origin||"")+"; img-src data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  function json(status,value){
    res.writeHead(status,{"Content-Type":"application/json; charset=utf-8"});
    res.end(JSON.stringify(value));
  }
  if(req.headers.host!==host)return json(403,{});
  try{
    if(req.method==="GET"&&req.url==="/pages")return json(200,pageLibrary());
    if(req.method==="GET"&&req.url==="/sections")return json(200,savedSections());
    if(req.method==="GET"&&req.url==="/examples"){
      const names=["collection.tsx","collection.css","look.html","look.css","offer.jsx","cover.jsx","cover.css"];
      return json(200,names.map(name=>({name,text:fs.readFileSync("scripts/"+name,"utf8")})));
    }
    if(req.method==="GET"&&req.url==="/sample-swiper"){
      const file=name=>({name,text:fs.readFileSync("scripts/"+name,"utf8")});
      return json(200,{jsx:file("swiper-demo.jsx"),css:file("swiper-demo.css")});
    }
    if(req.method==="GET"&&req.url==="/sample-slider")return json(200,{jsx:{name:"slider.html",text:fs.readFileSync("scripts/slider.html","utf8")},css:{name:"slider.css",text:fs.readFileSync("scripts/slider.css","utf8")}});
    if(req.method==="GET"&&req.url==="/sample"){
      const sample=name=>({name,text:fs.readFileSync("scripts/"+name,"utf8")});
      return json(200,{jsx:sample("cover.jsx"),css:sample("cover.css")});
    }
    if(req.method==="GET"&&assets.has(req.url)){
      const [file,type]=assets.get(req.url);
      const data=fs.readFileSync(file);
      res.setHeader("Content-Type",type);
      return res.end(req.url==="/"?data.toString().replace("__TOKEN__",token).replace("__LIVE__",live?.origin||""):data);
    }
    if(req.method!=="POST"||!["/review","/apply","/inspect","/layout","/content-page","/manage-page","/transfer","/history","/attachment-report","/choices"].includes(req.url))return json(404,{});
    if(req.headers.origin!=="http://"+host||req.headers["x-studio-token"]!==token||
       req.headers["content-type"]!=="application/json")return json(403,{});
    const chunks=[];
    let size=0;
    for await(const chunk of req){
      size+=chunk.length;
      if(size>(req.url==="/apply"?13:1)*1048576)return json(413,{error:"حجم فایل‌های طراحی یا تصاویر بیش از حد مجاز است."});
      chunks.push(chunk);
    }
    const input=JSON.parse(Buffer.concat(chunks).toString());
    if(req.url==="/attachment-report")return json(200,attachmentReport(input.type));
    if(req.url==="/choices"&&live)return json(200,await live.choices(input.kind));
    if(req.url==="/transfer")return json(200,transferPage(input));
    if(req.url==="/manage-page")return json(200,managePage(input));
    if(req.url==="/history")return json(200,stepHistory(input));
    if(req.url==="/content-page")return json(200,saveContentPage(input));
    if(req.url==="/layout")return json(200,changeLayout(input));
    if(req.url==="/inspect")return json(200,inspectSection(input,data=>handle({
      ...data,id:"review-"+randomBytes(8).toString("hex"),label:"بررسی طرح"
    },false,true)));
    json(200,handle(input,req.url==="/apply"));
  }catch(error){json(422,{error:error.message})}
});
const port=Number(process.env.COMMERCE_STUDIO_PORT??0);
if(!Number.isInteger(port)||port<0||port>65535)throw Error("شمارهٔ پورت استودیو معتبر نیست.");
server.listen(port,"127.0.0.1",()=>{
  const origin="http://127.0.0.1:"+server.address().port;
  console.log("Design Studio  "+origin);
  live?.start(origin);
});
