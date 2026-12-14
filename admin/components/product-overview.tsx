"use client";

import {ArrowRight} from "lucide-react";
import {useEffect,useState} from "react";
import {api} from "@/lib/api";
import {formatPrice} from "@/lib/format";
import {publicMediaUrl} from "@/lib/media-url";
import type {Product} from "./admin-catalog-manager";
import {ManagedStock,managedStock} from "./managed-stock";

export function ProductOverview({id,close}:{id:string;close:()=>void}){
  const [product,setProduct]=useState<Product>();
  const [error,setError]=useState("");
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    setError("");
    api<Product>("/admin/products/"+encodeURIComponent(id),{signal:controller.signal})
      .then(data=>{if(!controller.signal.aborted)setProduct(data)})
      .catch(()=>{if(!controller.signal.aborted)setError("دریافت مشخصات محصول انجام نشد.")});
    return ()=>controller.abort();
  },[id,attempt]);
  const photos=product?.media?.filter(item=>item.kind==="image"&&item.url)??[];
  const variants=product?.variants??[];
  return <section className="product-workbench product-overview" aria-label="مشاهده محصول">
    <header className="product-page-heading">
      <button type="button" onClick={close} aria-label="بازگشت به محصولات"><ArrowRight size={18}/></button>
      <h1>{product?.name||"مشخصات محصول"}</h1>
      <span className="product-state">فقط مشاهده</span>
    </header>
    {error?<p role="alert">{error} <button type="button" className="secondary" onClick={()=>setAttempt(n=>n+1)}>تلاش دوباره</button></p>
      :!product?<p role="status">در حال دریافت محصول…</p>:<>
      <section className="product-panel">
        <p>{product.state==="active"?"فعال":product.state==="archived"?"بایگانی":"پیش‌نویس"}{product.model&&<> · مدل <bdi>{product.model}</bdi></>}</p>
        {product.short_description&&<p>{product.short_description}</p>}
        {!!photos.length&&<div className="overview-photos">{photos.map(photo=>
          <img key={photo.id} loading="lazy" src={publicMediaUrl(photo.url)} alt={photo.alt||product.name}/>)}</div>}
      </section>
      <section className="product-panel">
        <h2>قیمت و موجودی</h2>
        {!variants.length&&<p>مدلی برای این محصول ثبت نشده است.</p>}
        {variants.map(v=><article key={v.id}>
          <div><strong>{v.title||"مدل اصلی"}</strong> · <bdi dir="ltr">{v.sku}</bdi>{!v.is_active&&" · غیرفعال"}</div>
          <strong>{formatPrice(v.price_rial)}</strong>
          <div>{managedStock(v)?<ManagedStock readOnly item={v}/>:<>کل {v.on_hand.toLocaleString("fa-IR")} عدد</>}</div>
          <div>رزرو {v.reserved.toLocaleString("fa-IR")} · قابل فروش {v.is_active?Math.max(0,v.on_hand-v.reserved).toLocaleString("fa-IR"):"۰"}</div>
        </article>)}
      </section>
    </>}
  </section>;
}
