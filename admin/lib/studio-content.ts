type Field = {key:string; label:string; type:string; required?:boolean};
export type Destination = {
  theme:string; version:string; kind:string; pageKey:string; id:string; type:string;
  settings:Record<string,string>; fields:Field[];
};
export type Proposal = Field & {current:string; value:string; conflict:boolean; file?:File};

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
  if(data?.format!=="commerce-section-v1"||!Array.isArray(data.changes)||!data.changes.length||
     data.changes.length>target.fields.length) throw Error(invalid);
  // Older exports omitted the key for the default templates only.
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
    if(!field||seen.has(field.key)||field.type!==change.type||
       (!gridLimit&&!["text","textarea","image","url"].includes(field.type))) throw Error(invalid);
    seen.add(field.key);
    const {value,before}=change;
    const current=target.settings[field.key]??"";
    if(typeof value!=="string"||typeof before!=="string"||before.length>12000||
       (field.required&&!value.trim())||[current,before,value].some(v=>v.includes("{{"))) throw Error(invalid);
    if(gridLimit&&!/^(?:[1-9]|1\d|2[0-4])$/.test(value))throw Error("تعداد محصولات باید بین ۱ تا ۲۴ باشد.");
    if(field.type!=="image"&&value.length>12000)throw Error(invalid);
    if(field.type==="url"&&value&&(!/^(?:\/(?!\/)|https?:\/\/[^/]|#)/i.test(value)||/[\s\\\x00-\x1f]/.test(value)))
      throw Error("پیوند باید مسیر داخلی، لنگر یا نشانی کامل وب باشد.");
    const file=field.type==="image"?picture(value,field.key):undefined;
    bytes+=file?.size??0;
    if(bytes>8*1024*1024)throw Error("حجم عکس‌ها بیش از ۸ مگابایت است.");
    if(value!==current) proposals.push({...field,current,value,file,conflict:current!==before});
  }
  return proposals;
}
