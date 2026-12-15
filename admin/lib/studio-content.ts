import {validateComponentSetting} from "@commerce/next-storefront/component-settings";
import {validateContentList,sameContentListSources} from "@commerce/next-storefront/content-rules";
import type {FieldDefinition} from "@commerce/storefront-contract";
type Field = {key:string; label:string; type:string; options?:string[]; required?:boolean;fallback?:boolean;item_fields?:Omit<FieldDefinition,"item_fields">[];min?:number;max?:number};
export type Destination = {
  theme:string; version:string; kind:string; pageKey:string; id:string; type:string;
  settings:Record<string,string>; fields:Field[];
};
export type Proposal = Field & {current:string; value:string; conflict:boolean; inherit?:boolean;currentPresent?:boolean; file?:File;images?:{row:number;key:string;file:File}[]};

function picture(value:string,key:string){
  const match=/^data:image\/(png|jpeg|webp);base64,/.exec(value);
  if(!match) throw Error("نوع عکس پشتیبانی نمی‌شود.");
  const bytes=Uint8Array.from(atob(value.slice(match[0].length)),c=>c.charCodeAt(0));
  const signature=String.fromCharCode(...bytes.slice(0,12));
  const valid=match[1]==="png"?signature.startsWith("\x89PNG\r\n\x1a\n"):
    match[1]==="jpeg"?signature.startsWith("\xff\xd8\xff"):
    signature.startsWith("RIFF")&&signature.endsWith("WEBP");
  if(!valid) throw Error("محتوای عکس معتبر نیست.");
  return new File([bytes],key+"."+match[1],{type:"image/"+match[1]});
}

export function readProposals(text:string,target:Destination):Proposal[]{
  const invalid="فایل تغییرات استودیو معتبر نیست.";
  let data;
  try {data=JSON.parse(text)} catch {throw Error(invalid)}
  if(!["commerce-section-v1","commerce-section-v2"].includes(data?.format)||!Array.isArray(data.changes)||!data.changes.length||
     data.changes.length>target.fields.length) throw Error(invalid);
  // Older exports omitted the key for the default templates only.
  if(data.format==="commerce-section-v2"&&!Object.hasOwn(data,"pageKey"))throw Error(invalid);
  const key=Object.hasOwn(data,"pageKey")?data.pageKey:"default";
  if(typeof key!=="string"||!/^[A-Za-z0-9_-]{1,80}$/.test(key)||key!==target.pageKey)
    throw Error("نشانی صفحه یا شناسهٔ قالب مقصد با فایل یکسان نیست. صفحهٔ درست را از فهرست انتخاب کنید.");
  if(data.theme!==target.theme||data.version!==target.version||data.kind!==target.kind||
     data.id!==target.id||data.type!==target.type)
    throw Error("فایل با نسخهٔ قالب، نشانی صفحه یا بخش انتخابی همخوانی ندارد.");
  const seen=new Set<string>();
  const proposals:Proposal[]=[];
  let bytes=0;
  for(const change of data.changes){
    const field=target.fields.find(f=>f.key===change?.key);
    const gridLimit=target.type==="product-grid"&&field?.key==="limit"&&field.type==="number";
    const inherit=data.format==="commerce-section-v2"&&change.operation==="inherit";
    if(data.format==="commerce-section-v2"&&!["inherit","set"].includes(change.operation))throw Error(invalid);
    if(!field||seen.has(field.key)||field.type!==change.type||
       (!inherit&&!gridLimit&&!["text","textarea","image","url","list","number","select","checkbox"].includes(field.type))) throw Error(invalid);
    seen.add(field.key);
    const {value,before}=change;
    const current=target.settings[field.key]??"";
    const present=Object.hasOwn(target.settings,field.key);
    if(data.format==='commerce-section-v2'&&typeof change.before_present!=='boolean')throw Error(invalid);
    const conflict=current!==before||(data.format==='commerce-section-v2'&&present!==change.before_present);
    if(inherit){
      if(!field.fallback||field.required||typeof before!=='string'||before.length>12000||current.includes('{{')||before.includes('{{')||Object.hasOwn(change,'value'))throw Error('بازگشت به طرح برای این فیلد مجاز نیست.');
      if(present)proposals.push({...field,current,value:'',inherit:true,currentPresent:present,conflict});continue;
    }

    if(typeof value!=="string"||typeof before!=="string"||before.length>12000||
       (field.required&&!value.trim())||field.type!=="list"&&[current,before,value].some(v=>v.includes("{{"))) throw Error(invalid);
    if(['number','select','checkbox'].includes(field.type))validateComponentSetting(field as FieldDefinition,value,target.kind as 'home'|'product'|'category'|'page');
    if(gridLimit&&!/^(?:[1-9]|1\d|2[0-4])$/.test(value))throw Error("تعداد محصولات باید بین ۱ تا ۲۴ باشد.");
    if(field.type!=="image"&&field.type!=="list"&&value.length>12000)throw Error(invalid);
    if(field.type==="url"&&value&&(!/^(?:\/(?!\/)|https?:\/\/[^/]|#)/i.test(value)||/[\s\\\x00-\x1f]/.test(value)))
      throw Error("پیوند باید مسیر داخلی، لنگر یا نشانی کامل وب باشد.");
    if(field.type==='list'){
      let rows:Record<string,string>[];try{rows=JSON.parse(value)}catch{throw Error(invalid)}
      if(!Array.isArray(rows)||rows.length>50)throw Error(invalid);
      if(!sameContentListSources(current,value))throw Error("اتصال زندهٔ خانه‌های فهرست قابل تغییر یا حذف از فایل محتوا نیست.");
      const images:{row:number;key:string;file:File}[]=[];
      const cleaned=rows.map((row,index)=>{
        if(!row||typeof row!=='object'||Array.isArray(row))throw Error(invalid);
        const next={...row};for(const child of field.item_fields??[])if(child.type==='image'&&typeof row[child.key]==='string'&&row[child.key].startsWith('data:')){
          const file=picture(row[child.key],field.key+'-'+index+'-'+child.key);bytes+=file.size;if(bytes>8*1024*1024)throw Error('حجم مجموع تصاویر بیش از ۸ مگابایت است.');images.push({row:index,key:child.key,file});next[child.key]='/pending-image.png';
        }return next;
      });
      const normalized=JSON.stringify(cleaned);if([...normalized].length>12000)throw Error(invalid);
      validateContentList(normalized,target.kind,field as FieldDefinition);
      if(value!==current||data.format==="commerce-section-v2"&&!present)proposals.push({...field,current,value,images,currentPresent:present,conflict});continue;
    }
    const file=field.type==="image"&&value!==""?picture(value,field.key):undefined;
    bytes+=file?.size??0;
    if(bytes>8*1024*1024)throw Error("حجم عکس‌ها بیش از ۸ مگابایت است.");
    if(value!==current||data.format==="commerce-section-v2"&&!present) proposals.push({...field,current,value,file,currentPresent:present,conflict});
  }
  return proposals;
}
