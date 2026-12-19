"use client";
import type {FieldDefinition} from "@commerce/storefront-contract";
import {useEffect,useRef,useState} from "react";
import {ImagePlus,ArrowUp,ArrowDown,Trash2,Plus,Copy} from "lucide-react";
import {contentListCellID} from "@/lib/content-control-id";
import {publicMediaUrl} from "@/lib/media-url";
import {EditorialImagePicker} from "./editorial-image-picker";
import {uploadContentImage} from "./studio-content";
import {useNavigationGuard} from "./admin-navigation-guard";
export type ListItemField={key:string;label:string;type:FieldDefinition["type"];required?:boolean;options?:string[];min?:number;max?:number};
export type ContentListField={key:string;label:string;item_fields?:ListItemField[];required?:boolean;min?:number;max?:number};
export function ContentListEditor({id,definition,value,onChange,onBusy,mediaURL,presentation}:{id:string;definition:ContentListField;value:string;onChange:(value:string)=>void;onBusy?:(busy:boolean)=>void;mediaURL?:(value:string)=>string;presentation?:"slides"}){
 const [error,setError]=useState(""),[uploading,setUploading]=useState("");
 const locked=useRef(false),latest=useRef(value);latest.current=value;
 const identity=useRef(id),mounted=useRef(true);identity.current=id;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 const busy=!!uploading,slides=presentation==="slides";
 useNavigationGuard(false,busy);
 let rows:Record<string,string>[]=[];let invalid=false;
 try{const parsed=value?JSON.parse(value):[];const ids=new Set<string>();if(!Array.isArray(parsed)||parsed.some(v=>{if(!v||Array.isArray(v)||typeof v!=="object"||typeof v.id!=="string"||ids.has(v.id)||Object.values(v).some(x=>typeof x!=="string"))return true;ids.add(v.id);return false}))invalid=true;else rows=parsed}catch{invalid=true}
 const fields=definition.item_fields??[],max=definition.max??50,min=Math.max(definition.required?1:0,definition.min??0);
 const linked=(text:string)=>text.startsWith("{{")&&text.endsWith("}}");
 function change(next:Record<string,string>[]){
  const raw=JSON.stringify(next);if(Array.from(raw).length>12000){setError("حجم محتوای این فهرست زیاد است. متن‌ها یا تعداد موارد را کمتر کنید.");return}
  latest.current=raw;setError("");onChange(raw);
 }
 function update(rowId:string,key:string,text:string,expected?:string){
  let current:Record<string,string>[];try{current=JSON.parse(latest.current||"[]")}catch{setError("محتوا تغییر کرده است؛ فهرست را دوباره باز کنید.");return}
  if(!Array.isArray(current)||!current.some(row=>row.id===rowId)){setError("این مورد دیگر در فهرست نیست؛ تغییری اعمال نشد.");return}
  if(expected!==undefined&&current.some(row=>row.id===rowId&&(row[key]??"")!==expected)){setError("عکس این مورد هنگام بارگذاری تغییر کرد؛ نتیجهٔ جدید جایگزین آن نشد.");return}
  if(current.some(row=>row.id===rowId&&linked(row[key]??""))){setError("این مقدار از منبع اصلی فروشگاه مدیریت می‌شود.");return}
  change(current.map(row=>row.id===rowId?{...row,[key]:text}:row));
 }
 async function upload(rowId:string,key:string,file:File){
  if(locked.current)return;
  const editorID=id;
  let before:string;try{before=(JSON.parse(latest.current||"[]") as Record<string,string>[]).find(row=>row.id===rowId)?.[key]??""}catch{setError("فهرست قابل خواندن نیست؛ ابتدا فرم را دوباره باز کنید.");return}
  locked.current=true;setUploading(rowId+":"+key);onBusy?.(true);setError("");
  try{
   const url=await uploadContentImage(file);
   if(!mounted.current||identity.current!==editorID)return;
   update(rowId,key,url,before);
  }
  catch(error){if(mounted.current&&identity.current===editorID)setError(error instanceof Error?error.message:"بارگذاری تصویر انجام نشد.")}
  finally{locked.current=false;if(mounted.current)setUploading("");onBusy?.(false)}
 }
 function renderField(row:Record<string,string>,f:ListItemField){
  const current=row[f.key]??"",fieldID=contentListCellID(id,row.id,f.key),working=uploading===row.id+":"+f.key;
  if(linked(current))return <p key={f.key} id={fieldID} tabIndex={-1}>{f.label} از اطلاعات فروشگاه می‌آید و در منبع اصلی مدیریت می‌شود.</p>;
  return <div className="sf-builder-field" key={f.key}><label htmlFor={fieldID}>{f.label}</label>
   {f.type==="image"?<div className="sf-list-image">
    <label className="sf-list-upload" data-filled={!!current} onDragOver={event=>{if(!busy){event.preventDefault();event.dataTransfer.dropEffect="copy"}}} onDrop={event=>{event.preventDefault();if(!busy){const files=event.dataTransfer.files;if(files.length!==1){setError("برای هر جایگاه یک عکس انتخاب کنید.");return}void upload(row.id,f.key,files[0])}}}>
     {current?<img src={mediaURL?.(current)??publicMediaUrl(current)} alt={`پیش‌نمایش ${f.label}`}/>:<ImagePlus aria-hidden="true"/>}
     <span>{working?"در حال بارگذاری…":current?"تعویض عکس":"انتخاب عکس"}</span>
     {!current&&<small>فایل را انتخاب کنید یا اینجا رها کنید</small>}
     <input id={fieldID} aria-label={`بارگذاری ${f.label}`} disabled={busy} type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={event=>{const file=event.target.files?.[0];event.target.value="";if(file)void upload(row.id,f.key,file)}}/>
    </label>
    <div className="sf-list-image-actions"><EditorialImagePicker disabled={busy} onPick={url=>update(row.id,f.key,url)}/>{current&&<button type="button" disabled={busy} className="sf-list-delete" onClick={()=>update(row.id,f.key,"")}>حذف عکس</button>}</div>
    {slides&&f.key==="mobile_image"&&<small>اگر خالی بماند، عکس اصلی در موبایل هم نمایش داده می‌شود.</small>}
   </div>:
    f.type==="textarea"?<textarea id={fieldID} value={current} maxLength={4000} required={f.required} rows={3} onChange={e=>update(row.id,f.key,e.target.value)}/>:
    f.type==="select"?<select id={fieldID} value={current} required={f.required} onChange={e=>update(row.id,f.key,e.target.value)}><option value="">انتخاب کنید</option>{f.options?.map(option=><option key={option}>{option}</option>)}</select>:
    f.type==="checkbox"?<input id={fieldID} type="checkbox" checked={current==="true"} onChange={e=>update(row.id,f.key,String(e.target.checked))}/>:
    <input id={fieldID} type={f.type==="number"?"number":"text"} dir={f.type==="url"?"ltr":undefined} min={f.min} max={f.max} maxLength={4000} required={f.required} value={current} onChange={e=>update(row.id,f.key,e.target.value)}/>}
  </div>;
 }
 if(invalid)return <div role="alert">فهرست ذخیره‌شده قابل خواندن نیست. برای حفظ محتوا، بازنویسی خودکار انجام نشد.</div>;
 return <div id={id} tabIndex={-1} aria-label={definition.label} className="sf-content-list" data-presentation={presentation} aria-busy={busy}>
  <p className="sf-list-help">{rows.length.toLocaleString("fa-IR")} {slides?"اسلاید":"مورد"} · {slides?"عکس هر اسلاید را انتخاب کنید؛ متن و لینک اختیاری‌اند.":"می‌توانید موارد را ویرایش یا جابه‌جا کنید."} پس از پایان، پیش‌نویس را ذخیره و پیش‌نمایش را بررسی کنید.</p>
  {rows.map((row,index)=>{
   const title=slides?`اسلاید ${(index+1).toLocaleString("fa-IR")}`:row.title||row.name||`مورد ${(index+1).toLocaleString("fa-IR")}`;
   const optional=fields.filter(f=>!["image","title","text"].includes(f.key));
   return <fieldset key={row.id} disabled={busy} className="sf-content-list-row"><legend>{title}</legend>
    {slides&&<p className="sf-slide-status" data-ready={!!(row.image||row.mobile_image)}>{row.image||row.mobile_image?"عکس انتخاب شده است":"برای نمایش این اسلاید، عکس انتخاب کنید."}</p>}
    <div className={slides?"sf-slide-main":undefined}>{(slides?fields.filter(f=>["image","title","text"].includes(f.key)):fields).map(f=>renderField(row,f))}</div>
    {slides&&optional.length>0&&<details className="sf-slide-options"><summary>عکس موبایل، توضیح عکس و لینک</summary>{optional.map(f=>renderField(row,f))}<small>برای دکمه، مقصد و متن دکمه را تکمیل کنید. اگر فقط مقصد را وارد کنید، خود اسلاید لینک می‌شود.</small></details>}
    <div className="admin-row-actions"><button type="button" disabled={busy||index===0} aria-label={`انتقال ${title} به قبل`} onClick={()=>{const next=[...rows];[next[index-1],next[index]]=[next[index],next[index-1]];change(next)}}><ArrowUp aria-hidden="true"/>قبل</button><button type="button" disabled={busy||index===rows.length-1} aria-label={`انتقال ${title} به بعد`} onClick={()=>{const next=[...rows];[next[index+1],next[index]]=[next[index],next[index+1]];change(next)}}><ArrowDown aria-hidden="true"/>بعد</button>{slides&&<button type="button" disabled={busy||rows.length>=max||Object.values(row).some(text=>text.includes("{{"))} title="یک کپی با همان عکس‌ها و متن، بعد از این اسلاید ساخته می‌شود." onClick={()=>{const next=[...rows];next.splice(index+1,0,{...row,id:crypto.randomUUID()});change(next)}}><Copy aria-hidden="true"/>کپی اسلاید</button>}<button type="button" className="sf-list-delete" disabled={busy||rows.length<=min||Object.values(row).some(text=>text.includes("{{"))} title={Object.values(row).some(text=>text.includes("{{"))?"این مورد به اطلاعات فروشگاه متصل است و حذف آن نیازمند تغییر طراحی است.":undefined} onClick={()=>{if(confirm(`${title} حذف شود؟ حذف پس از ذخیره ثبت می‌شود.`))change(rows.filter(item=>item.id!==row.id))}}><Trash2 aria-hidden="true"/>حذف {slides?"اسلاید":"مورد"}</button></div>
   </fieldset>;
  })}
  <button type="button" className="sf-list-add" disabled={busy||rows.length>=max} onClick={()=>change([...rows,{id:crypto.randomUUID(),...Object.fromEntries(fields.map(f=>[f.key,f.type==="checkbox"?"false":f.type==="number"?String(f.min??0):""]))}])}><Plus aria-hidden="true"/>{slides?"افزودن اسلاید":"افزودن مورد"}</button>
  {busy&&<p role="status">در حال بارگذاری عکس؛ کمی صبر کنید…</p>}{error&&<p role="alert">{error}</p>}
 </div>;
}
