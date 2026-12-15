"use client";
import {useCallback,useEffect,useState} from "react";
import {api,commerceBrowser} from "@/lib/api";
import type {OrderFulfillment} from "@/lib/types";
const states={pending:"در انتظار هماهنگی فروشگاه",scheduled:"زمان انجام هماهنگ شده",completed:"انجام شده"};
export function OrderDeliveries({id,initiallyOpen=false}:{id:string;initiallyOpen?:boolean}){
 const [open,setOpen]=useState(initiallyOpen),[items,setItems]=useState<OrderFulfillment[]>(),[error,setError]=useState(""),[busy,setBusy]=useState("");
 const load=useCallback(async()=>{setError("");setItems(await api<OrderFulfillment[]>(`/orders/${id}/fulfillments`))},[id]);
 useEffect(()=>{if(open)void load().catch(()=>setError("دریافت اطلاعات خرید انجام نشد. دوباره تلاش کنید."))},[open,load]);
 async function download(item:OrderFulfillment,file:OrderFulfillment["files"][number]){
  if(busy)return;setBusy(file.id);setError("");
  try{
   const blob=await commerceBrowser.download(`/purchases/${item.item_id}/downloads/${file.id}`);
   const url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download=file.name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
   await load();
  }catch(error){setError(error instanceof Error?error.message:"دریافت فایل انجام نشد.")}
  finally{setBusy("")}
 }
 return <section className="account-panel"><button type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?"بستن فایل‌ها و خدمات":"فایل‌ها و خدمات خرید"}</button>{open&&<>
  {error&&<p role="alert">{error} <button type="button" onClick={()=>void load().catch(()=>setError("دریافت اطلاعات انجام نشد."))}>تلاش دوباره</button></p>}
  {!items&&!error&&<p role="status">در حال دریافت خرید…</p>}
  {items?.length===0&&<p>این سفارش فایل دانلودی یا خدمت ندارد.</p>}
  {items?.map(item=>{
   const limit=item.config.download_limit??20,days=item.config.access_days??30;
   const expires=days&&item.paid_at?new Date(new Date(item.paid_at).getTime()+days*86400000):null;
   return <article className="account-panel" key={item.item_id}><h3>{item.name}</h3>{!item.access_active?<p>دسترسی این خرید فعال نیست. وضعیت پرداخت یا بازپرداخت را بررسی کنید.</p>:<>
    {item.config.instructions&&<p style={{whiteSpace:"pre-wrap"}}>{item.config.instructions}</p>}
    {item.kind==="digital"?<>
     <p>{expires?`مهلت دریافت تا ${expires.toLocaleString("fa-IR")}`:"بدون محدودیت زمانی"}</p>
     {item.files.map(file=><div key={file.id}><span>{file.name} · {(file.size/1048576).toLocaleString("fa-IR",{maximumFractionDigits:1})} مگابایت</span><p>{Math.max(0,limit-file.downloaded).toLocaleString("fa-IR")} درخواست دریافت باقی مانده</p><button type="button" disabled={!!busy||file.downloaded>=limit||!!expires&&expires.getTime()<=Date.now()} onClick={()=>void download(item,file)}>{busy===file.id?"در حال دریافت…":"دریافت فایل"}</button></div>)}
    </>:<><p>{states[item.status]} · {item.quantity.toLocaleString("fa-IR")} خدمت</p><p>{item.config.mode==="onsite"?"در محل شما":"غیرحضوری"} · مدت هر خدمت {item.config.duration_minutes?.toLocaleString("fa-IR")} دقیقه</p>{item.scheduled_at&&<p>زمان هماهنگ‌شده {new Date(item.scheduled_at).toLocaleString("fa-IR")}</p>}{item.note&&<p style={{whiteSpace:"pre-wrap"}}>{item.note}</p>}</>}
   </>}</article>
  })}
 </>}</section>;
}
