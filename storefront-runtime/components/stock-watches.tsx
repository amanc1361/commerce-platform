"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {api,requireLogin} from "@/lib/api";
import type {Product} from "@/lib/types";

export function WatchVariant({variants}:{variants:NonNullable<Product["variants"]>}){
 const [id,setId]=useState(variants[0]?.id||"");
 const [message,setMessage]=useState("");
 const [busy,setBusy]=useState(false);
 async function save(){setBusy(true);try{await api("/stock-watches/"+id,{method:"PUT"});setMessage("درخواست در حساب شما ثبت شد.");}catch(error){if(!requireLogin(error,location.pathname))setMessage(error instanceof Error?error.message:"ثبت انجام نشد.");}finally{setBusy(false);}}
 return <section className="product-resources"><h3>موجود شد خبرم کن</h3><label>تنوع موردنظر <select value={id} onChange={e=>{setId(e.target.value);setMessage("");}}>{variants.map(v=><option key={v.id} value={v.id}>{v.title} · {v.sku}</option>)}</select></label>
 <small>اطلاع در حساب شما و در صورت فعال بودن سرویس، پیامک به موبایل حساب.</small>
 <button type="button" disabled={busy||!id} onClick={save}>ثبت درخواست اطلاع‌رسانی</button><p role="status">{message}</p></section>;
}

type Watch={variant_id:string;name:string;sku:string;slug:string;purchasable:boolean};
export function AccountWatches(){
 const [items,setItems]=useState<Watch[]>([]),[error,setError]=useState("");
 useEffect(()=>{api<Watch[]>("/stock-watches").then(setItems).catch(()=>setError("دریافت اعلان‌های موجودی انجام نشد."));},[]);
 async function remove(id:string){try{await api("/stock-watches/"+id,{method:"DELETE"});setItems(old=>old.filter(w=>w.variant_id!==id));}catch{setError("حذف درخواست انجام نشد.");}}
 if(!items.length&&!error)return null;
 return <section className="account-panel"><h2>اعلان‌های موجودی شما</h2>{items.map(w=><article className="order-card" key={w.variant_id}><Link href={`/product/${encodeURIComponent(w.slug)}`}>{w.name} · <bdi>{w.sku}</bdi></Link><strong>{w.purchasable?"اکنون قابل خرید":"در انتظار موجودی"}</strong><button onClick={()=>remove(w.variant_id)}>حذف درخواست</button></article>)}<p role="status">{error}</p></section>;
}
