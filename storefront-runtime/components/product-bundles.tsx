"use client";
import {Price} from "@commerce/storefront-contract/price";
import {useEffect,useState} from 'react';
import {api} from '@/lib/api';
import type {Product} from '@/lib/types';
import {VariantPurchase} from './variant-purchase';
import {AddToCart} from './add-to-cart';

type Bundle={id:string;name:string;kind:'percent'|'fixed';value:string;min_subtotal_rial:number;max_discount_rial:number|null;product_ids:string[];product_slugs:string[]};
export function ProductBundles({productID}:{productID:string}){
 const [offers,setOffers]=useState<Bundle[]>([]);
 useEffect(()=>{const controller=new AbortController();setOffers([]);api<Bundle[]>('/product-bundles?product_id='+encodeURIComponent(productID),{signal:controller.signal}).then(rows=>{if(!controller.signal.aborted)setOffers(rows.slice(0,3))}).catch(()=>{/* Optional recommendations do not block the product. */});return()=>controller.abort()},[productID]);
 if(!offers.length)return null;
 return <section className="product-bundles" aria-label="بسته‌های پیشنهادی"><h2>با هم بخرید، کمتر بپردازید</h2><p>از هر محصول بسته یک عدد به سبد اضافه کنید؛ تخفیف بستهٔ کامل در تسویه‌حساب محاسبه می‌شود.</p>{offers.map(offer=><BundleCard key={offer.id} offer={offer}/>)}</section>;
}
function BundleCard({offer}:{offer:Bundle}){
 const [open,setOpen]=useState(false),[products,setProducts]=useState<Product[]>(),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{
  if(!open)return;const controller=new AbortController();setProducts(undefined);setError('');
  Promise.all(offer.product_slugs.map(slug=>api<Product>('/products/'+encodeURIComponent(slug),{signal:controller.signal}))).then(rows=>{if(!controller.signal.aborted)setProducts(rows)}).catch(()=>{if(!controller.signal.aborted)setError('دریافت محصولات بسته انجام نشد. دوباره تلاش کنید.')});
  return()=>controller.abort();
 },[open,offer.id,offer.product_slugs,retry]);
 return <article className="product-bundle-card"><header><h3>{offer.name}</h3><span>{offer.kind==='percent'?Number(offer.value).toLocaleString('fa-IR')+'٪ تخفیف':<> <Price amount={Number(offer.value)}/> تخفیف برای هر بسته</>}</span></header><div>{offer.min_subtotal_rial>0&&<p>حداقل مبلغ سبد: <Price amount={offer.min_subtotal_rial}/></p>}{offer.max_discount_rial!=null&&<p>سقف تخفیف سفارش: <Price amount={offer.max_discount_rial} allowZero/></p>}</div><p>{offer.product_ids.length.toLocaleString('fa-IR')} محصول · انتخاب رنگ و مدل هر محصول با شماست.</p><button type="button" className="sf-button" aria-expanded={open} onClick={()=>setOpen(value=>!value)}>{open?'بستن محصولات بسته':'انتخاب محصولات بسته'}</button>{open&&<div className="product-bundle-items">{!products&&!error&&<p role="status">در حال دریافت محصولات…</p>}{error&&<p role="alert">{error}<button type="button" onClick={()=>setRetry(value=>value+1)}>تلاش دوباره</button></p>}{products?.map(product=><div key={product.id}><a href={'/product/'+encodeURIComponent(product.slug)}>{product.image&&<img src={product.image} alt="" loading="lazy"/>}<h4>{product.name}</h4></a>{product.price&&<p><Price amount={product.price.amount}/></p>}{product.purchasable&&product.price?.amount?(product.variants?.length?<VariantPurchase product={product}/>:<AddToCart productId={product.id}/>):<p>این محصول فعلاً قابل خرید نیست.</p>}</div>)}</div>}<small>وجود همهٔ محصولات و اعتبار بسته هنگام سفارش دوباره بررسی می‌شود. تخفیف بسته با کد تخفیف جمع نمی‌شود؛ مبلغ بهتر اعمال می‌شود.</small></article>;
}
