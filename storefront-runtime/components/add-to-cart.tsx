"use client";

import {useState} from "react";
import {Check,ShoppingBag} from "lucide-react";

import {shoppingCart as storefront} from "@/lib/shopping-cart";

export function AddToCart({productId,variantId,compact=false,quantity=1,invalid=false}:{productId:string;variantId?:string;compact?:boolean;quantity?:number;invalid?:boolean}){
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  async function add(){
    setBusy(true);setMessage("");
    try{
      const cart=await storefront.addCartItem({product_id:productId,variant_id:variantId,quantity});
      setMessage("به سبد اضافه شد");
      window.dispatchEvent(new CustomEvent("cart-updated",{detail:{count:cart.item_count}}));
      window.setTimeout(()=>setMessage(""),2400);
    }catch(error){
      setMessage(error instanceof Error?error.message:"افزودن کالا انجام نشد.");
    }finally{setBusy(false)}
  }
  const success=message==="به سبد اضافه شد";
  return <div className={compact?"quick-action":"purchase-action"}><button type="button" className={compact?"card-cart-action":"buy-button add-to-cart-button"} data-success={success||undefined} onClick={add} disabled={busy||invalid} aria-label={compact?"افزودن سریع به سبد خرید":"افزودن به سبد خرید"}>{compact?<>{success?<Check/>:<ShoppingBag/>}<span>{busy?"در حال افزودن…":success?message:"افزودن به سبد"}</span></>:busy?"در حال افزودن…":"افزودن به سبد خرید"}</button>{message&&!success&&<span className={compact?"card-action-error":undefined} role="status">{message}</span>}</div>;
}
