"use client";
import {useEffect,useState,type FormEvent} from "react";
import {api} from "@/lib/api";

type Issue={id:string;name:string;price:boolean;image:boolean;specs:boolean};
const sections=[["price","قیمت ثبت نشده","admin-product-variants"],["image","بدون تصویر","admin-product-media"],["specs","ویژگی الزامی ناقص","admin-product-features"]] as const;
export function CatalogIssues({edit}:{edit:(id:string,section:string)=>void}){
 const [offset,setOffset]=useState(0);
 const [rows,setRows]=useState<Issue[]>();
 const [error,setError]=useState("");
 useEffect(()=>{
   const controller=new AbortController();setRows(undefined);setError("");
   api<Issue[]>(`/admin/catalog/issues?offset=${offset}`,{signal:controller.signal}).then(data=>{if(!controller.signal.aborted)setRows(data);}).catch(()=>{if(!controller.signal.aborted)setError("دریافت موارد نیازمند رسیدگی انجام نشد.");});
   return ()=>controller.abort();
 },[offset]);
 return <section className="content-admin-card"><h2>کالاهای نیازمند رسیدگی</h2>{rows?.slice(0,50).map(row=><article className="catalog-issue" key={row.id}><strong>{row.name}</strong><div>{sections.filter(([key])=>row[key]).map(([key,label,section])=><button key={key} onClick={()=>edit(row.id,section)}>{label} ↗</button>)}</div></article>)}
 <p role="status">{error||(!rows?"در حال دریافت…":!rows.length?"موردی برای رسیدگی پیدا نشد.":"")}</p><div className="inventory-pagination"><button disabled={!offset} onClick={()=>setOffset(offset-50)}>قبلی</button><span>صفحه {(offset/50+1).toLocaleString("fa-IR")}</span><button disabled={!rows||rows.length<=50} onClick={()=>setOffset(offset+50)}>بعدی</button></div></section>;
}

type Alias={phrase:string;target:string};
export function CatalogAliases(){
 const [items,setItems]=useState<Alias[]>([]),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const load=()=>api<Alias[]>("/admin/catalog/aliases").then(setItems);
 useEffect(()=>{load().catch(()=>setMessage("فهرست مترادف‌ها دریافت نشد."));},[]);
 async function mutate(method:string,value:Alias){
   setBusy(true);try{await api("/admin/catalog/aliases",{method,body:JSON.stringify(value)});await load();setMessage("فهرست جست‌وجو به‌روز شد.");}catch{setMessage("به‌روزرسانی انجام نشد.");}finally{setBusy(false);}
 }
 function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();const data=new FormData(e.currentTarget);void mutate("PUT",{phrase:String(data.get("phrase")),target:String(data.get("target"))});}
 return <section className="content-admin-card"><h2>مترادف‌های جست‌وجو</h2><form className="content-admin-inline" onSubmit={submit}>
 <label>عبارت مشتری<input name="phrase" required maxLength={120} placeholder="مثلاً هواپز"/></label><label>عبارت معادل در کاتالوگ<input name="target" required maxLength={120} placeholder="مثلاً سرخ‌کن بدون روغن"/></label><button disabled={busy}>ذخیرهٔ معادل</button></form>
 {items.map(v=><article className="catalog-issue" key={v.phrase}><span>{v.phrase} ← {v.target}</span><button disabled={busy} onClick={()=>mutate("DELETE",v)}>حذف</button></article>)}<p role="status">{message}</p></section>;
}

type Activity={queries:{term:string;requests:number;empty_results:number}[];products:{name:string;views:number;additions:number}[];demand:{name:string;sku:string;waiting:number}[]};
export function CatalogActivity({days}:{days:number}){
 const [data,setData]=useState<Activity>(),[message,setMessage]=useState("");
 useEffect(()=>{
   const controller=new AbortController();setData(undefined);setMessage("");
   api<Activity>(`/admin/catalog/activity?days=${days}`,{signal:controller.signal}).then(v=>{if(!controller.signal.aborted)setData(v);}).catch(()=>{if(!controller.signal.aborted)setMessage("دریافت گزارش کاتالوگ انجام نشد.");});
   return ()=>controller.abort();
 },[days]);
 if(!data)return <p role="status">{message||"در حال دریافت گزارش کاتالوگ…"}</p>;
 const reports=[
   {title:"عملکرد جست‌وجو",head:["عبارت","درخواست","بی‌نتیجه"],rows:data.queries.map(v=>[v.term,v.requests,v.empty_results])},
   {title:"بازدید و افزودن به سبد",head:["کالا","بازدید ثبت‌شده","افزایش سبد"],rows:data.products.map(v=>[v.name,v.views,v.additions])},
   {title:"تقاضای فعلی برای تأمین",head:["کالا","SKU","منتظر موجودی"],rows:data.demand.map(v=>[v.name,v.sku,v.waiting])}
 ];
 return <div className="catalog-activity">{reports.map(report=><article className="analytics-panel" key={report.title}><h3>{report.title}</h3>{report.rows.length?<div className="inventory-table-scroll"><table><thead><tr>{report.head.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{report.rows.map((row,i)=><tr key={i}>{row.map((v,j)=><td key={j}><bdi>{typeof v==="number"?v.toLocaleString("fa-IR"):v}</bdi></td>)}</tr>)}</tbody></table></div>:<p>هنوز داده‌ای ثبت نشده است.</p>}</article>)}</div>;
}
