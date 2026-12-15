"use client";
import {useId,useRef,useState} from "react";
import {uploadAdminImage} from "@/lib/admin-media";
import {publicMediaUrl} from "@/lib/media-url";
import {EditorialImagePicker} from "./editorial-image-picker";
import {useNavigationGuard} from "./admin-navigation-guard";

export function AdminImageField({label,value,onChange,endpoint,disabled=false,onBusy,hint}:{label:string;value:string;onChange:(url:string)=>void;endpoint:"/admin/media"|"/admin/content/media";disabled?:boolean;onBusy?:(busy:boolean)=>void;hint?:string}){
 const id=useId(),locked=useRef(false);
 const [uploading,setUploading]=useState(false),[error,setError]=useState("");
 useNavigationGuard(false,uploading);
 async function upload(file:File){
  if(disabled||locked.current)return;
  locked.current=true;setUploading(true);onBusy?.(true);setError("");
  try{onChange(await uploadAdminImage(file,endpoint))}
  catch(e){setError(e instanceof Error?e.message:"بارگذاری تصویر انجام نشد؛ دوباره انتخاب کنید.")}
  finally{locked.current=false;setUploading(false);onBusy?.(false)}
 }
 return <div className="admin-image-field" aria-busy={uploading}>
  <label htmlFor={id}>{label}</label>{hint&&<small>{hint}</small>}
  {value&&<img src={publicMediaUrl(value)} alt={`پیش‌نمایش ${label}`} style={{display:"block",maxWidth:"100%",maxHeight:180,objectFit:"contain"}}/>}
  <input id={id} type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={disabled||uploading} onChange={event=>{const file=event.target.files?.[0];event.target.value="";if(file)void upload(file)}}/>
  <EditorialImagePicker disabled={disabled||uploading} onPick={url=>{setError("");onChange(url)}}/>
  {value&&<button type="button" disabled={disabled||uploading} onClick={()=>{setError("");onChange("")}}>حذف تصویر</button>}
  {uploading&&<p role="status">در حال بارگذاری تصویر…</p>}{error&&<p role="alert">{error}</p>}
  <small>برای ثبت نهایی، تغییرات فرم را ذخیره کنید.</small>
 </div>;
}
