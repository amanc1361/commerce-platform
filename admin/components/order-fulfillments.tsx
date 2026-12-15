"use client";
import {useCallback,useEffect,useState} from "react";
import {api} from "@/lib/api";
import type {OrderFulfillment} from "@commerce/storefront-contract/commerce";
import {useAdminPermissions} from "./admin-shell";
import {AdminDraftRecovery} from "./admin-draft-recovery";
import {useNavigationGuard} from "./admin-navigation-guard";
const labels={pending:"در انتظار هماهنگی",scheduled:"زمان هماهنگ شده",completed:"انجام شده"};
function localTime(value:string|null){if(!value)return "";const date=new Date(value);return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16)}
export function OrderFulfillments({id,changed}:{id:string;changed:()=>void}){
 const [items,setItems]=useState<OrderFulfillment[]>(),[message,setMessage]=useState("");
 const canWrite=useAdminPermissions().includes("orders.write");
 const load=useCallback(async()=>setItems(await api<OrderFulfillment[]>(`/admin/orders/${id}/fulfillments`)),[id]);
 useEffect(()=>{let active=true;load().catch(()=>{if(active)setMessage("دریافت فایل‌ها و خدمات سفارش انجام نشد.")});return()=>{active=false}},[load]);
 return <section className="product-panel"><h3>فایل‌ها و خدمات خریداری‌شده</h3>{message&&<p role="alert">{message} <button type="button" onClick={()=>void load().catch(()=>setMessage("دریافت انجام نشد."))}>دریافت دوباره</button></p>}{items?.map(item=>item.kind==="service"?<ServiceFulfillment key={item.item_id} item={item} canWrite={canWrite} saved={async()=>{await load();changed()}}/>:<article key={item.item_id}><strong>{item.name}</strong><p>{item.access_active?"دسترسی خریدار پس از پرداخت فعال است؛ مهلت و سقف دریافت زمان خرید اعمال می‌شود.":"دسترسی فایل فعال نیست."}</p>{item.files.map(file=><p key={file.id}>{file.name} · {file.downloaded.toLocaleString("fa-IR")} بار درخواست دریافت</p>)}</article>)}{items?.length===0&&<p>این سفارش فایل دانلودی یا خدمت ندارد.</p>}</section>;
}
function ServiceFulfillment({item,canWrite,saved}:{item:OrderFulfillment;canWrite:boolean;saved:()=>Promise<void>}){
 const initial={status:item.status,scheduled:localTime(item.scheduled_at),note:item.note};
 const [form,setForm]=useState(initial),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const dirty=JSON.stringify(form)!==JSON.stringify(initial);
 useNavigationGuard(dirty,busy);
 useEffect(()=>{setForm({status:item.status,scheduled:localTime(item.scheduled_at),note:item.note})},[item.revision,item.status,item.scheduled_at,item.note]);
 async function save(){
  if(!canWrite||busy)return;
  if(form.status==="scheduled"&&!form.scheduled){setMessage("زمان هماهنگ‌شده را وارد کنید.");return}
  if(form.status==="completed"&&item.status!=="completed"&&!confirm(`انجام همهٔ ${item.quantity.toLocaleString("fa-IR")} خدمت این ردیف تأیید شود؟`))return;
  setBusy(true);setMessage("");
  try{await api(`/admin/order-items/${item.item_id}/fulfillment`,{method:"PUT",body:JSON.stringify({status:form.status,scheduled_at:form.scheduled?new Date(form.scheduled).toISOString():null,note:form.note,revision:item.revision})});await saved();setMessage("وضعیت انجام خدمت ذخیره شد.")}
  catch(error){setMessage(error instanceof Error?error.message:"ثبت انجام نشد.")}
  finally{setBusy(false)}
 }
 return <article className="product-panel"><h4>{item.name} · {item.quantity.toLocaleString("fa-IR")} خدمت</h4><p>{item.config.mode==="onsite"?"در محل مشتری":"غیرحضوری"} · {item.config.duration_minutes?.toLocaleString("fa-IR")} دقیقه برای هر خدمت</p><p>{item.config.instructions}</p>
 <AdminDraftRecovery id={`service-fulfillment:${item.item_id}`} label="هماهنگی خدمت" value={form} baseline={{revision:item.revision,...initial}} dirty={dirty} enabled={canWrite} busy={busy} restore={setForm}/>
 <fieldset disabled={!canWrite||busy||!item.access_active} className="admin-editor-grid"><label>وضعیت<select value={form.status} onChange={e=>setForm(v=>({...v,status:e.target.value as OrderFulfillment["status"]}))}>{Object.entries(labels).map(([key,title])=><option key={key} value={key} disabled={item.status==="completed"&&key!=="completed"}>{title}</option>)}</select></label><label>زمان هماهنگ‌شده<input type="datetime-local" value={form.scheduled} onChange={e=>setForm(v=>({...v,scheduled:e.target.value}))}/></label><label>توضیح برای مشتری<textarea maxLength={2000} value={form.note} onChange={e=>setForm(v=>({...v,note:e.target.value}))}/></label><button type="button" disabled={!dirty} onClick={()=>void save()}>ذخیره وضعیت خدمت</button></fieldset>
 {!item.access_active&&<p>پرداخت و وضعیت بازپرداخت سفارش باید پیش از انجام خدمت تعیین تکلیف شود.</p>}{message&&<p role="status">{message}</p>}</article>;
}
