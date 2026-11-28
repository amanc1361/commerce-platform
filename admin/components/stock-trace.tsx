"use client";

import {useEffect,useRef,useState,type FormEvent} from "react";
import {api} from "@/lib/api";
import type {StockTraceLine,StockSelection} from "@/lib/types";

type StockCodes={mode:string;rows:{code:string;expires:string|null;free:number}[]};
const errorMessage=(err:unknown)=>err instanceof Error?err.message:"دریافت اطلاعات انجام نشد.";

export function StockReceipts({id,canWrite,refresh}:{id:string;canWrite:boolean;refresh:()=>void}){
 const [data,setData]=useState<StockCodes>();
 const [mode,setMode]=useState("serial");
 const [query,setQuery]=useState("");
 const [page,setPage]=useState(0);
 const [message,setMessage]=useState("");
 const [busy,setBusy]=useState(false);
 const [revision,reload]=useState(0);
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
  const codes=String(input.get("codes")).trim().split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const body=JSON.stringify({mode,codes,quantity:mode==="serial"?codes.length:Number(input.get("quantity")),expires:String(input.get("expires")||""),existing:input.has("existing")});
  if(attempt.current.body!==body)attempt.current={body,key:crypto.randomUUID()};
  setBusy(true);
  try{
   await api(`/admin/inventory/${id}/receipts`,{method:"POST",headers:{"Idempotency-Key":attempt.current.key},body});
   attempt.current={body:"",key:""};form.reset();reload(n=>n+1);refresh();setMessage("رسید انبار ثبت شد.");
  }catch(e){setMessage(errorMessage(e))}finally{setBusy(false)}
 }
 return <details className="inventory-history"><summary>سریال و سری ساخت</summary>
 {canWrite&&data&&<form className="inventory-adjust" onSubmit={submit}>
 <label>روش رهگیری<select disabled={data.mode!=="none"} value={mode} onChange={e=>setMode(e.target.value)}><option value="serial">سریال هر دستگاه</option><option value="lot">سری ساخت و انقضا</option></select></label>
 <label>{mode==="serial"?"شماره سریال‌ها، هر دستگاه در یک سطر":"کد سری ساخت"}<textarea key={mode} name="codes" required dir="ltr"/></label>
 {mode==="lot"&&<><label>تاریخ انقضا (میلادی)<input type="date" name="expires" required/></label><label>تعداد دریافتی<input type="number" min="1" step="1" name="quantity" required/></label></>}
 {data.mode==="none"&&<label><input type="checkbox" name="existing"/> این رسید تمام موجودی فعلی را شناسایی می‌کند</label>}
 <button disabled={busy}>ثبت رسید</button></form>}
 {data&&data.mode!=="none"&&<><label>جست‌وجوی شناسه<input value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/></label>
 {data.rows.slice(0,50).map(row=><p key={row.code}><bdi>{row.code}</bdi> · آزاد {row.free.toLocaleString("fa-IR")}{row.expires&&` · انقضا ${row.expires}`}</p>)}
 <button disabled={!page} onClick={()=>setPage(page-1)}>قبلی</button><button disabled={data.rows.length<=50} onClick={()=>setPage(page+1)}>بعدی</button></>}
 <p role="status">{message}</p></details>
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
