"use client";
import {useCallback,useEffect,useState} from "react";
import {api} from "@/lib/api";
import {AdminDraftRecovery} from "./admin-draft-recovery";
import {useNavigationGuard} from "./admin-navigation-guard";

type Kind="physical"|"digital"|"service";
type Config={instructions:string;mode:"remote"|"onsite";duration_minutes:number;download_limit:number;access_days:number};
type Details={kind:Kind;config:Partial<Config>;files:{id:string;name:string;size:number}[];revision:string};
const defaults:Config={instructions:"",mode:"remote",duration_minutes:60,download_limit:20,access_days:30};
export function ProductSpecialization({id,state,changed}:{id:string;state:string;changed:()=>Promise<void>}){
 const [saved,setSaved]=useState<Details>(),[kind,setKind]=useState<Kind>("physical"),[config,setConfig]=useState(defaults);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const dirty=!!saved&&(kind!==saved.kind||JSON.stringify(config)!==JSON.stringify({...defaults,...saved.config}));
 useNavigationGuard(dirty,busy);
 const load=useCallback(async()=>{
  const result=await api<Details>(`/admin/products/${id}/specialization`);
  setSaved({...result,files:result.files??[]});setKind(result.kind);setConfig({...defaults,...result.config});
 },[id]);
 useEffect(()=>{let active=true;load().catch(()=>{if(active)setMessage("دریافت نوع محصول انجام نشد. دوباره دریافت کنید.")});return()=>{active=false}},[load]);
 async function save(){
  if(!saved||busy)return;setBusy(true);setMessage("");
  try{await api(`/admin/products/${id}/specialization`,{method:"PUT",body:JSON.stringify({kind,config,revision:saved.revision})});await load();await changed();setMessage("نوع و نحوه تحویل محصول ذخیره شد.")}
  catch(error){setMessage(error instanceof Error?error.message:"ذخیره انجام نشد.")}
  finally{setBusy(false)}
 }
 async function upload(file:File){
  if(busy||dirty)return;
  if(!file.size||file.size>64*1024*1024){setMessage("فایل باید غیرخالی و حداکثر ۶۴ مگابایت باشد.");return}
  setBusy(true);setMessage("در حال افزودن فایل خصوصی…");
  try{const body=new FormData();body.set("file",file);await api(`/admin/products/${id}/downloads`,{method:"POST",body});await load();setMessage("فایل اضافه شد. فقط خریدار پس از پرداخت می‌تواند آن را دریافت کند.")}
  catch(error){setMessage(error instanceof Error?error.message:"افزودن فایل انجام نشد.")}
  finally{setBusy(false)}
 }
 async function remove(fileID:string){
  if(busy||dirty||!confirm("این فایل از خریدهای بعدی کنار گذاشته شود؟ نسخه خریدهای قبلی حفظ می‌شود."))return;
  setBusy(true);
  try{await api(`/admin/products/${id}/downloads/${fileID}`,{method:"DELETE"});await load();setMessage("فایل از خریدهای بعدی کنار گذاشته شد.")}
  catch(error){setMessage(error instanceof Error?error.message:"کنارگذاشتن فایل انجام نشد.")}
  finally{setBusy(false)}
 }
 return <section className="product-panel" id="product-specialization" aria-busy={busy}>
  <h2>نوع محصول و نحوه تحویل</h2>
  {message&&<p role="status">{message}</p>}
  {!saved?<button type="button" disabled={busy} onClick={()=>void load().catch(()=>setMessage("دریافت انجام نشد."))}>دریافت دوباره</button>:<>
   <AdminDraftRecovery id={`product-specialization:${id}`} label="نوع و نحوه تحویل محصول" value={{kind,config}} baseline={{kind:saved.kind,config:saved.config,revision:saved.revision}} dirty={dirty} busy={busy} restore={v=>{setKind(v.kind);setConfig(v.config)}}/>
   <fieldset disabled={busy} className="admin-editor-grid">
    <label>نوع محصول<select value={kind} disabled={state!=="draft"} onChange={e=>setKind(e.target.value as Kind)}><option value="physical">کالای فیزیکی</option><option value="digital">فایل دانلودی</option><option value="service">خدمات</option></select><small>نوع محصول فقط در پیش‌نویس و پیش از اولین سفارش قابل تغییر است.</small></label>
    {kind==="digital"&&<>
     <label>سقف دریافت هر فایل<input type="number" min={1} max={1000} value={config.download_limit} onChange={e=>setConfig(v=>({...v,download_limit:Number(e.target.value)}))}/></label>
     <label>مهلت دسترسی از پرداخت (روز)<input type="number" min={0} max={3650} value={config.access_days} onChange={e=>setConfig(v=>({...v,access_days:Number(e.target.value)}))}/><small>صفر یعنی بدون محدودیت زمانی. موجودی مدل، تعداد مجوز قابل فروش است.</small></label>
    </>}
    {kind==="service"&&<>
     <label>نحوه انجام<select value={config.mode} onChange={e=>setConfig(v=>({...v,mode:e.target.value as Config["mode"]}))}><option value="remote">غیرحضوری</option><option value="onsite">در محل مشتری</option></select></label>
     <label>مدت هر خدمت (دقیقه)<input type="number" min={1} max={99999} value={config.duration_minutes} onChange={e=>setConfig(v=>({...v,duration_minutes:Number(e.target.value)}))}/></label>
     <p>موجودی مدل، ظرفیت قابل فروش است. زمان انجام پس از خرید توسط فروشگاه هماهنگ و در پرونده سفارش ثبت می‌شود. برای خدمت در محل، نشانی مشتری دریافت می‌شود.</p>
    </>}
    {kind!=="physical"&&<label className="wide">راهنمای خریدار پس از پرداخت<textarea rows={4} maxLength={4000} value={config.instructions} onChange={e=>setConfig(v=>({...v,instructions:e.target.value}))}/></label>}
    <button type="button" disabled={!dirty} onClick={()=>void save()}>ذخیره نوع و نحوه تحویل</button>
    <button type="button" className="secondary" onClick={()=>{if(!dirty||confirm("تغییرات این بخش کنار گذاشته و اطلاعات تازه دریافت شود؟"))void load().catch(()=>setMessage("دریافت انجام نشد."))}}>دریافت آخرین اطلاعات</button>
   </fieldset>
   {saved.kind==="digital"&&kind==="digital"&&<div className="product-panel">
    <h3>فایل‌های خصوصی خرید</h3><p>برای جایگزینی، فایل تازه را اضافه کنید و نسخه قبلی را کنار بگذارید. خریدهای قبلی فایل زمان خرید را نگه می‌دارند.</p>
    {saved.files.map(file=><div className="admin-row-actions" key={file.id}><span>{file.name} · {(file.size/1048576).toLocaleString("fa-IR",{maximumFractionDigits:1})} مگابایت</span><button type="button" disabled={busy||dirty} onClick={()=>void remove(file.id)}>کنارگذاشتن از خریدهای بعدی</button></div>)}
    {!saved.files.length&&<p>پیش از انتشار حداقل یک فایل خصوصی اضافه کنید.</p>}
    <label>افزودن فایل (حداکثر ۱۰ فایل، هر فایل ۶۴ مگابایت)<input type="file" disabled={busy||dirty||saved.files.length>=10} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void upload(file)}}/></label>
    {dirty&&<p>پیش از افزودن فایل، تنظیمات بالا را ذخیره کنید.</p>}
   </div>}
  </>}
 </section>;
}
