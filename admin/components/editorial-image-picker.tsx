"use client";
import {useEffect,useState} from "react";
import {api} from "@/lib/api";
import {publicMediaUrl} from "@/lib/media-url";

export function EditorialImagePicker({onPick,disabled}:{onPick:(url:string)=>void;disabled?:boolean}){
 const [open,setOpen]=useState(false),[offset,setOffset]=useState(0),[query,setQuery]=useState("");
 const [inspected,setInspected]=useState("");
 const [usage,setUsage]=useState<{items:{kind:string;id:string;name:string;match?:"direct"|"text"}[];truncated:boolean}>();
 const [usageError,setUsageError]=useState(false),[usageRetry,setUsageRetry]=useState(0);
 useEffect(()=>{
   setInspected("");setUsage(undefined);
 },[open,query,offset]);
 useEffect(()=>{
   if(!open||!inspected)return;
   const controller=new AbortController();
   setUsage(undefined);setUsageError(false);
   api<{items:{kind:string;id:string;name:string;match?:"direct"|"text"}[];truncated:boolean}>(`/admin/content/media-usage?url=${encodeURIComponent(inspected)}`,{signal:controller.signal})
     .then(data=>{if(!controller.signal.aborted)setUsage(data)})
     .catch(()=>{if(!controller.signal.aborted)setUsageError(true)});
   return ()=>controller.abort();
 },[open,inspected,usageRetry]);
 const kinds:Record<string,string>={product:"کالا",brand:"برند",category:"دسته",seo:"سئو",page:"صفحه ثابت",slide:"اسلاید","slide-version":"نسخه قبلی اسلاید","page-version":"نسخه قبلی صفحه","template-draft":"پیش‌نویس قالب","template-release":"نسخه ثبت‌شده قالب",store:"فروشگاه"};
 const [images,setImages]=useState<string[]>([]),[loading,setLoading]=useState(false),[failed,setFailed]=useState(false),[revision,setRevision]=useState(0);
 useEffect(()=>{
   if(!open)return;
   const controller=new AbortController();
   setImages([]);setLoading(true);setFailed(false);
   const timer=setTimeout(()=>{
     api<string[]>(`/admin/content/media-library?offset=${offset}&q=${encodeURIComponent(query.trim())}`,{signal:controller.signal})
       .then(items=>{if(!controller.signal.aborted)setImages(items)})
       .catch(()=>{if(!controller.signal.aborted)setFailed(true)})
       .finally(()=>{if(!controller.signal.aborted)setLoading(false)});
   },query?250:0);
   return ()=>{clearTimeout(timer);controller.abort()};
 },[open,offset,query,revision]);
 return <div className="editorial-image-picker">
   <button type="button" disabled={disabled} aria-expanded={open} onClick={()=>setOpen(v=>!v)}>کتابخانه تصاویر</button>
   {open&&<>
     <label>جست‌وجوی تصویر<input type="search" maxLength={120} value={query} placeholder="نام کالا، برند، دسته یا نشانی تصویر" onChange={e=>{setQuery(e.target.value);setOffset(0)}}/></label>
     <p role={failed?"alert":"status"}>{loading?"در حال دریافت تصاویر…":failed?"دریافت تصاویر انجام نشد.":!images.length?"تصویری مطابق جست‌وجو پیدا نشد.":""}
       {failed&&<button type="button" onClick={()=>setRevision(v=>v+1)}>تلاش دوباره</button>}
     </p>
     <div className="editorial-image-grid">{images.map((url,i)=><div className="editorial-image-entry" key={url}>
       <button type="button" disabled={disabled||loading} aria-label={`انتخاب تصویر ${offset+i+1}`} onClick={()=>{onPick(url);setOpen(false)}}>
         <img src={publicMediaUrl(url)} alt="" loading="lazy"/>
       </button>
       <button className="editorial-usage-button" type="button" aria-expanded={inspected===url} aria-label={`محل استفاده تصویر ${offset+i+1}`} onClick={()=>setInspected(inspected===url?"":url)}>محل استفاده</button>
     </div>)}</div>
     {inspected&&<section className="editorial-usage" aria-label="محل استفاده تصویر">
       <strong>موارد شناسایی‌شده در بخش‌های قابل دسترسی شما</strong>
       {!usage&&!usageError&&<p role="status">در حال بررسی محل استفاده…</p>}
       {usageError&&<p role="alert">دریافت محل استفاده انجام نشد. <button type="button" onClick={()=>setUsageRetry(n=>n+1)}>تلاش دوباره</button></p>}
       {usage&&<>
         {!usage.items.length?<p>در بخش‌های قابل دسترسی شما موردی پیدا نشد. این نتیجه به معنی مجاز بودن حذف فایل نیست.</p>:
           <ul>{usage.items.map(u=><li key={u.kind+u.id}><span>{kinds[u.kind]??u.kind}</span> · {u.name}{u.match==="text"&&<small> · اشاره احتمالی در متن</small>}</li>)}</ul>}
         {usage.truncated&&<p>۱۰۰ مورد نخست نمایش داده شده است.</p>}
         <small>اشاره احتمالی یعنی نشانی در متن یا کد ذخیره‌شده دیده شده و ممکن است تصویر فعال نباشد. پیش‌نویس خصوصی سایر کاربران و بکاپ‌های خارج از دیتابیس در این گزارش نیستند. حذف فایل از این بخش انجام نمی‌شود.</small>
       </>}
     </section>}
     <div className="admin-pager">
       {offset>0&&<button type="button" disabled={loading} onClick={()=>setOffset(v=>v-100)}>صفحه قبل</button>}
       {images.length===100&&<button type="button" disabled={loading} onClick={()=>setOffset(v=>v+100)}>صفحه بعد</button>}
     </div>
   </>}
 </div>;
}
