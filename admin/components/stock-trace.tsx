"use client";
import {AdminDraftRecovery} from "./admin-draft-recovery";

import {useEffect,useRef,useState,type FormEvent} from "react";
import {useNavigationGuard} from "./admin-navigation-guard";
import {parseCatalogNumber} from "@/lib/catalog-money";
import {api} from "@/lib/api";
import type {StockTraceLine,StockSelection} from "@/lib/types";

type StockCodes={mode:string;rows:{code:string;expires:string|null;free:number}[]};
const errorMessage=(err:unknown)=>err instanceof Error?err.message:"دریافت اطلاعات انجام نشد.";

export function StockReceipts({id,canWrite,refresh,onHand,reserved,tracking}:{id:string;onHand:number;reserved:number;tracking:string;canWrite:boolean;refresh:()=>void}){
 const [data,setData]=useState<StockCodes>();
 const [mode,setMode]=useState(tracking==="lot"?"lot":"serial");
 const [raw,setRaw]=useState("");
 const [count,setCount]=useState("");
 const existing=data?.mode==="none"&&onHand>0;
 const codes=raw.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 const quantity=mode==="serial"?codes.length:existing?onHand:parseCatalogNumber(count);
 const reason=data?.mode==="none"&&reserved>0?"تا تعیین تکلیف رزروهای فعلی نمی‌توانید رهگیری را فعال کنید."
   :codes.length>1000?"هر رسید حداکثر ۱۰۰۰ شناسه می‌پذیرد."
   :codes.some(code=>Array.from(code).length>160)?"هر شناسه حداکثر ۱۶۰ نویسه است."
   :new Set(codes).size!==codes.length?"شناسهٔ تکراری را حذف کنید."
   :mode==="lot"&&codes.length>1?"برای هر سری ساخت یک رسید جداگانه ثبت کنید."
   :existing&&mode==="serial"&&codes.length>0&&codes.length!==onHand?"برای فعال‌سازی باید به تعداد موجودی فعلی سریال وارد کنید."
   :mode==="lot"&&!existing&&count&&!quantity?"تعداد دریافتی باید یک عدد صحیح مثبت باشد.":"";

 const [query,setQuery]=useState("");
 const [page,setPage]=useState(0);
 const [message,setMessage]=useState("");
 const [busy,setBusy]=useState(false);
 const [revision,reload]=useState(0);
 const [expiry,setExpiry]=useState("");
 useNavigationGuard(!!raw||!!count||!!expiry,busy);
 const attempt=useRef({body:"",key:""});
 useEffect(()=>{
  const abort=new AbortController();
  api<StockCodes>(`/admin/inventory/${id}/codes?q=${encodeURIComponent(query)}&offset=${page*50}`,{signal:abort.signal})
   .then(result=>{if(!abort.signal.aborted){setData(result);if(result.mode!=="none")setMode(result.mode)}})
   .catch(e=>{if(!abort.signal.aborted)setMessage(errorMessage(e))});
  return ()=>abort.abort();
 },[id,page,query,revision]);
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const form=event.currentTarget;
  const input=new FormData(form);
  if(busy||!canWrite||!data||reason||!codes.length||!quantity)return;
  const body=JSON.stringify({mode,codes,quantity,expires:String(input.get("expires")||""),existing});
  if(attempt.current.body!==body)attempt.current={body,key:crypto.randomUUID()};
  setBusy(true);
  try{
   await api(`/admin/inventory/${id}/receipts`,{method:"POST",headers:{"Idempotency-Key":attempt.current.key},body});
   attempt.current={body:"",key:""};form.reset();setRaw("");setCount("");setExpiry("");reload(n=>n+1);refresh();setMessage("رسید انبار ثبت شد.");
  }catch(e){setMessage(errorMessage(e))}finally{setBusy(false)}
 }
 return <section className="inventory-history">
 <AdminDraftRecovery id={`product-receipt:${id}`} label="رسید انبار" value={{mode,raw,count,expiry,attempt:attempt.current}} baseline={{onHand,reserved,tracking}} dirty={!!raw||!!count||!!expiry} enabled={canWrite} busy={busy} restore={v=>{setMode(v.mode);setRaw(v.raw);setCount(v.count);setExpiry(v.expiry);attempt.current=v.attempt}}/>

 {tracking!=="none"&&<h3>{tracking==="serial"?"سریال دستگاه‌ها":"سری ساخت و انقضا"}</h3>}
 {canWrite&&data&&<form className="inventory-adjust" onSubmit={submit}>
 {data.mode==="none"&&<>
   <p>پس از فعال‌سازی، روش رهگیری این مدل ثابت می‌ماند و افزایش موجودی با ثبت رسید انجام می‌شود.</p>
   <label>روش رهگیری<select disabled={busy} value={mode} onChange={e=>setMode(e.target.value)}>
     <option value="serial">سریال هر دستگاه</option><option value="lot">سری ساخت و انقضا</option>
   </select></label>
   {existing&&<small>برای {onHand.toLocaleString("fa-IR")} عدد موجود شناسه ثبت می‌کنید. تعداد انبار تغییر نمی‌کند.</small>}
 </>}
 <label>{mode==="serial"?"شماره سریال‌ها، هر دستگاه در یک سطر":"کد سری ساخت"}
   <textarea name="codes" required dir="ltr" disabled={busy} value={raw} onChange={e=>setRaw(e.target.value)}/>
 </label>
 {mode==="serial"?<small>{codes.length.toLocaleString("fa-IR")} سریال وارد شده</small>:<>
   <label>تاریخ انقضا (میلادی)<input type="date" name="expires" value={expiry} onChange={event=>setExpiry(event.target.value)} disabled={busy} required/></label>
   {!existing&&<label>تعداد دریافتی<input inputMode="numeric" name="quantity" disabled={busy} value={count} onChange={e=>setCount(e.target.value)} required/></label>}
 </>}
 {reason&&<small role="alert">{reason}</small>}
 <button className="inventory-primary" disabled={busy||!!reason||!codes.length||!quantity}>{busy?"در حال ثبت…":existing?"ثبت شناسه‌های موجودی فعلی":"ثبت رسید"}</button></form>}
 {data&&data.mode!=="none"&&<><label>جست‌وجوی شناسه<input value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/></label>
 {data.rows.slice(0,50).map(row=><p key={row.code}><bdi>{row.code}</bdi> · آزاد {row.free.toLocaleString("fa-IR")}{row.expires&&` · انقضا ${new Date(row.expires+"T12:00:00Z").toLocaleDateString("fa-IR",{timeZone:"Asia/Tehran"})}`}</p>)}
 {(page>0||data.rows.length>50)&&<><button disabled={!page} onClick={()=>setPage(page-1)}>قبلی</button><button disabled={data.rows.length<=50} onClick={()=>setPage(page+1)}>بعدی</button></>}</>}
 <p role="status">{message}</p></section>
}

const orderStates:Record<string,string>={pending_payment:"رزرو موقت",paid:"پرداخت‌شده",processing:"در حال آماده‌سازی",shipped:"ارسال‌شده",delivered:"تحویل‌شده",refunded:"بازپرداخت‌شده",partially_refunded:"بازپرداخت جزئی"};
type Match={order_id:string;number:number;status:string;phone:string;sku:string;quantity:number;returned:number};
export function RecallSearch(){
 const [term,setTerm]=useState("");const [code,setCode]=useState("");
 const [page,setPage]=useState(0);const [rows,setRows]=useState<Match[]>();const [message,setMessage]=useState("");
 useEffect(()=>{
  if(!code)return;const abort=new AbortController();setRows(undefined);setMessage("");
  api<Match[]>(`/admin/stock-trace?code=${encodeURIComponent(code)}&offset=${page*50}`,{signal:abort.signal})
   .then(list=>{if(!abort.signal.aborted)setRows(list)}).catch(e=>{if(!abort.signal.aborted)setMessage(errorMessage(e))});
  return ()=>abort.abort();
 },[code,page]);
 return <details><summary>یافتن سفارش و مشتری با سریال یا سری ساخت</summary>
 <form onSubmit={e=>{e.preventDefault();setPage(0);setCode(term.trim())}}><label>شناسه کامل<input required value={term} onChange={e=>setTerm(e.target.value)}/></label><button className="secondary">جست‌وجو</button></form>
 {rows?.length===0&&<p>سفارشی با این شناسه یافت نشد.</p>}{rows?.slice(0,50).map(row=><p key={row.order_id+row.sku}><a href={`/admin/orders?order=${row.order_id}`}>سفارش {row.number}</a> · {orderStates[row.status]||row.status} · <bdi>{row.phone}</bdi> · <bdi>{row.sku}</bdi> · تعداد {row.quantity} · مرجوع {row.returned}</p>)}
 {(page>0||(rows?.length||0)>50)&&<><button className="secondary" disabled={!page} onClick={()=>setPage(page-1)}>قبلی</button><button className="secondary" disabled={(rows?.length||0)<=50} onClick={()=>setPage(page+1)}>بعدی</button></>}<p role="status">{message}</p></details>
}

export function PickList({id,canPick,onSelect}:{id:string;canPick:boolean;onSelect:(value:StockSelection)=>void}){
 const [lines,setLines]=useState<StockTraceLine[]>([]);const [message,setMessage]=useState("");
 const [selected,setSelected]=useState<StockSelection>({});
 const [busy,setBusy]=useState(false);
 useEffect(()=>{const abort=new AbortController();api<StockTraceLine[]>(`/admin/orders/${id}/stock-trace`,{signal:abort.signal}).then(result=>{if(!abort.signal.aborted)setLines(result)}).catch(e=>{if(!abort.signal.aborted)setMessage(errorMessage(e))});return ()=>abort.abort()},[id]);
 async function replace(){
  setBusy(true);
  try{setLines(await api<StockTraceLine[]>(`/admin/orders/${id}/replace-expired`,{method:"POST"}));setSelected({});onSelect({});setMessage("فهرست برداشت به‌روز شد.")}
  catch(e){setMessage(errorMessage(e))}finally{setBusy(false)}
 }
 if(!lines.length&&!message)return null;
 return <section><h4>شناسه‌های برداشت و ارسال</h4>
 {lines.map(l=><label key={l.item+l.stock}>{canPick&&<input type="checkbox" disabled={l.expired} checked={!!selected[l.item]?.[l.stock]} onChange={e=>{const next={...selected,[l.item]:{...selected[l.item],[l.stock]:e.target.checked?l.quantity:0}};setSelected(next);onSelect(next)}}/>} {l.name} · <bdi>{l.code}</bdi> × {l.quantity} {l.expires&&` · انقضا ${l.expires}`} {l.expired&&" · منقضی"}</label>)}
 {canPick&&lines.some(l=>l.expired)&&<button type="button" disabled={busy} onClick={replace}>جایگزینی محموله منقضی با موجودی سالم</button>}<p role="status">{message}</p></section>
}
