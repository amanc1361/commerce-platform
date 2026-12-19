"use client";
import {Price} from "@commerce/storefront-contract/price";

import {useEffect,useState} from "react";
import Link from "next/link";
import {CreditCard,Minus,PackageCheck,Plus,ShieldCheck,ShoppingBag,Trash2,Truck} from "lucide-react";

import {shoppingCart as storefront} from "@/lib/shopping-cart";

import type {Cart} from "@/lib/types";
import {CatalogImage} from "./catalog-image";

export function CartClient(){
  const[cart,setCart]=useState<Cart>();
  const[message,setMessage]=useState("در حال دریافت سبد خرید…");
  const[updating,setUpdating]=useState("");
  async function load(){try{const updated=await storefront.cart();
    setCart(updated);
    let notice="";
    if(new URLSearchParams(location.search).get("merged")==="1"){
      const saved=JSON.parse(sessionStorage.getItem("guest-cart-review")||"[]") as Cart["items"];
      const changes=saved.flatMap(old=>{
        const line=updated.items.find(item=>item.variant_id===old.variant_id);
        if(!line || line.available<line.quantity || line.unit_price_rial<=0)return [old.name+" (موجودی تغییر کرده)"];
        if(line.unit_price_rial!==old.unit_price_rial)return [old.name+" (قیمت جدید)"];
        if(line.quantity!==old.quantity)return [old.name+" (تعداد نهایی "+line.quantity.toLocaleString("fa-IR")+")"];
        return [];
      });
      notice=changes.length?"تغییرات سبد پس از ورود: "+changes.join("، "):"سبد مهمان با سبد حساب شما ادغام شد.";
      sessionStorage.removeItem("guest-cart-review");
      window.history.replaceState(null,"","/cart");
    }
    setMessage(notice)}catch(error){setMessage(error instanceof Error?error.message:"دریافت سبد خرید انجام نشد.")}}
  useEffect(()=>{void load()},[]);
  async function setQuantity(id:string,quantity:number){setUpdating(id);setMessage("");try{const updated=quantity?await storefront.setCartQuantity(id,quantity):await storefront.removeCartItem(id);setCart(updated);window.dispatchEvent(new CustomEvent("cart-updated",{detail:{count:updated.item_count}}))}catch(error){setMessage(error instanceof Error?error.message:"تغییر سبد انجام نشد.")}finally{setUpdating("")}}
  if(!cart)return <div className="cart-loading" role="status"><ShoppingBag/><span>{message}</span></div>;
  if(!cart.items.length)return <div className="empty-state cart-empty">{message&&<p role="status">{message}</p>}<span><ShoppingBag/></span><h2>سبد خرید شما خالی است</h2><p>محصولات موردنیازتان را انتخاب کنید؛ اینجا برای ادامه خرید نگه داشته می‌شوند.</p><Link className="buy-button" href="/shop">مشاهده محصولات</Link></div>;
  return <><p className="cart-message" role="status">{message}</p><div className="cart-layout cart-experience"><section className="cart-lines"><header className="cart-lines-heading"><div><span>کالاهای انتخاب‌شده</span><h2>{cart.item_count.toLocaleString("fa-IR")} کالا در سبد شما</h2></div><Link href="/shop">ادامه خرید</Link></header>{cart.items.map(item=><article className="cart-line" key={item.variant_id} data-updating={updating===item.variant_id||undefined}>
    <Link className="cart-line-media" href={`/product/${encodeURIComponent(item.slug)}`}><CatalogImage src={item.image} alt={item.name} fallbackLabel={item.name} width={150} height={150} unoptimized={item.image.startsWith("http")}/></Link>
    <div className="cart-line-copy"><span>{item.model||item.variant_title||"دایسون‌کالا"}</span><h3><Link href={`/product/${encodeURIComponent(item.slug)}`}>{item.name}</Link></h3>{item.variant_title&&<small>{item.variant_title}</small>}<p><PackageCheck/> {item.available<item.quantity?"موجودی کمتر از تعداد انتخابی است":"آماده بررسی و ارسال"}</p></div>
    <div className="cart-line-price"><small>قیمت واحد</small><b><Price amount={item.unit_price_rial}/></b><span>جمع: <Price amount={item.total_rial} allowZero/></span></div>
    <div className="cart-line-controls"><div className="quantity" dir="ltr"><button type="button" onClick={()=>void setQuantity(item.variant_id,Math.min(item.available,item.quantity-1))} disabled={updating===item.variant_id} aria-label="کاهش تعداد"><Minus/></button><span>{item.sale_step_grams?(item.quantity*item.sale_step_grams).toLocaleString("fa-IR")+" گرم":item.quantity.toLocaleString("fa-IR")}</span><button type="button" onClick={()=>void setQuantity(item.variant_id,item.quantity+1)} disabled={updating===item.variant_id||item.quantity>=Math.min(item.sale_step_grams?1000000:20,item.available)} aria-label="افزایش تعداد"><Plus/></button></div><button type="button" className="cart-remove" onClick={()=>void setQuantity(item.variant_id,0)} disabled={updating===item.variant_id}><Trash2/><span>حذف</span></button></div>
  </article>)}</section><aside className="order-summary"><header><span><ShieldCheck/></span><div><small>پرداخت امن</small><h2>خلاصه سفارش</h2></div></header><div className="order-summary-lines"><p><span>تعداد کالا</span><b>{cart.item_count.toLocaleString("fa-IR")}</b></p><p><span>مبلغ کالاها</span><b><Price amount={cart.subtotal_rial} allowZero/></b></p><p><span>هزینه ارسال</span><b>در مرحله بعد</b></p></div><div className="summary-total"><span>مبلغ قابل پرداخت</span><b><Price amount={cart.subtotal_rial} allowZero size="large"/></b></div><Link className="buy-button" href="/checkout"><CreditCard/> ادامه و ثبت سفارش</Link><div className="order-assurances"><span><Truck/> محاسبه ارسال بر اساس مقصد</span><span><ShieldCheck/> پرداخت از درگاه امن</span></div></aside></div></>;
}
