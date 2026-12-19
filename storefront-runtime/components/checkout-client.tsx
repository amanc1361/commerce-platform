"use client";
import {Price} from "@commerce/storefront-contract/price";

import Link from "next/link";
import {FormEvent,useEffect,useRef,useState} from "react";
import {BadgePercent,Check,Tag} from "lucide-react";
import {api,requireLogin} from "@/lib/api";
import {toLatinDigits} from "@/lib/format";
import type {Address,Cart,PromotionQuote,ShippingMethod} from "@/lib/types";
import {createStorefrontClient} from "@/lib/storefront-client";

const storefront=createStorefrontClient(api);

function checkoutKey(cartID:string){
  const storageKey=`dysonkala_checkout_${cartID}`;
  const existing=sessionStorage.getItem(storageKey);
  if(existing)return existing;
  const created=crypto.randomUUID();
  sessionStorage.setItem(storageKey,created);
  return created;
}

export function CheckoutClient(){
  const [balance,setBalance]=useState(0);
  const [wallet,setWallet]=useState(0);
  useEffect(()=>{api<{enabled:boolean;balance:number}>("/wallet").then(w=>setBalance(w.enabled?w.balance:0)).catch(()=>setBalance(0))},[]);
  const [cart,setCart]=useState<Cart>();
  const [addresses,setAddresses]=useState<Address[]>([]);
  const [methods,setMethods]=useState<ShippingMethod[]>([]);
  const [addressId,setAddressId]=useState("");
  const [shipping,setShipping]=useState("");
  const [promotionCode,setPromotionCode]=useState("");
  const [promotion,setPromotion]=useState<PromotionQuote>();
  const [note,setNote]=useState("");
  const [message,setMessage]=useState("در حال دریافت اطلاعات تسویه‌حساب…");
  const [busy,setBusy]=useState(false);
  const [promotionBusy,setPromotionBusy]=useState(false);
  const [quoteReady,setQuoteReady]=useState(false);
  const quoteVersion=useRef(0);
  const [quoteRetry,setQuoteRetry]=useState(0);
  const province=addresses.find(address=>address.id===addressId)?.province;
  const subtotal=cart?.subtotal_rial;
  const needsShipping=cart?.items.some(item=>!item.kind||item.kind==="physical")??true;
  const needsAddress=needsShipping||(cart?.items.some(item=>item.requires_address)??false);

  const [shippingError,setShippingError]=useState("");

  async function load(){
    try{
      const [currentCart,currentAddresses]=await Promise.all([storefront.cart(),storefront.addresses()]);
      setCart(currentCart);setAddresses(currentAddresses);
      setAddressId(currentAddresses[0]?.id||"");setMessage("");
    }catch(error){if(!requireLogin(error,"/checkout"))setMessage(error instanceof Error?error.message:"دریافت اطلاعات انجام نشد")}
  }
  useEffect(()=>{void load()},[]);
  useEffect(()=>{
    const controller=new AbortController();
    setMethods([]);setShipping("");setPromotion(undefined);setShippingError("");
    if(cart&&!needsShipping){setMethods([{code:"nonphysical",title:"تحویل غیرپستی",description:"فایل در حساب کاربری یا خدمت با هماهنگی فروشگاه",price_rial:0}]);setShipping("nonphysical");return ()=>controller.abort()}
    if(addressId&&province&&subtotal!==undefined){
      storefront.shippingMethods(subtotal,province,controller.signal).then(items=>{
        if(!controller.signal.aborted){setMethods(items);setShipping(items[0]?.code||"");if(!items.length)setShippingError("برای این استان روش ارسال فعالی وجود ندارد.")}
      }).catch(()=>{if(!controller.signal.aborted)setShippingError("دریافت روش‌های ارسال انجام نشد.")});
    }
    return ()=>controller.abort();
  },[addressId,province,subtotal,needsShipping,cart?.id]);

  const cartSignature=JSON.stringify(cart?.items.map(item=>[item.variant_id,item.quantity,item.unit_price_rial]));
  useEffect(()=>{
    const version=++quoteVersion.current,controller=new AbortController();
    setQuoteReady(false);setPromotion(undefined);
    if(!shipping||!cart?.items.length){setPromotionBusy(false);return ()=>controller.abort()}
    setPromotionBusy(true);
    api<PromotionQuote>('/promotions/quote',{method:'POST',signal:controller.signal,body:JSON.stringify({code:'',shipping_method:shipping,address_id:addressId})})
      .then(result=>{if(!controller.signal.aborted&&quoteVersion.current===version){setPromotion(result.amount_rial>0?result:undefined);setQuoteReady(true)}})
      .catch(error=>{if(!controller.signal.aborted&&quoteVersion.current===version)setMessage(error instanceof Error?error.message:'بررسی تخفیف بسته انجام نشد؛ روش ارسال را دوباره انتخاب کنید.')})
      .finally(()=>{if(!controller.signal.aborted&&quoteVersion.current===version)setPromotionBusy(false)});
    return ()=>controller.abort();
  },[shipping,addressId,cart?.id,cartSignature,quoteRetry]);

  async function addAddress(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setMessage("");const element=event.currentTarget;const form=new FormData(element);
    try{
      const address=await storefront.addAddress({
        title:"نشانی ارسال",
        recipient_name:String(form.get("name")??""),
        phone:toLatinDigits(String(form.get("phone")??"")),
        province:String(form.get("province")??""),
        city:String(form.get("city")??""),
        address:String(form.get("address")??""),
        postal_code:toLatinDigits(String(form.get("postal")??"")),
      });
      setAddresses(value=>[address,...value]);setAddressId(address.id);element.reset();setMessage("نشانی ذخیره شد.");
    }catch(error){setMessage(error instanceof Error?error.message:"ذخیره نشانی انجام نشد")}
  }

  async function applyPromotion(event:FormEvent<HTMLFormElement>){
    event.preventDefault();const version=++quoteVersion.current;setPromotionBusy(true);setMessage("");
    try{
      const result=await storefront.quotePromotion({code:promotionCode.trim(),shipping_method:shipping,address_id:addressId});
      if(quoteVersion.current!==version)return;setPromotion(result);setQuoteReady(true);setPromotionCode(result.code);setMessage(result.is_bundle?"تخفیف بسته از کد واردشده بهتر بود و اعمال شد.":`کد ${result.code} اعمال شد.`);
    }catch(error){if(quoteVersion.current===version)setMessage(error instanceof Error?error.message:"اعمال کد تخفیف انجام نشد")}
    finally{if(quoteVersion.current===version)setPromotionBusy(false)}
  }

  async function order(){
    if(promotionBusy||!quoteReady){setMessage("ابتدا محاسبه تخفیف سبد باید کامل شود.");return}
    if(!cart?.items.length){setMessage("سبد خرید خالی است.");return}
    if((needsAddress&&!addressId)||!shipping){setMessage("نشانی و روش ارسال را انتخاب کنید.");return}
    setBusy(true);setMessage("");
    try{
      const result=await storefront.createOrder({
        address_id:needsAddress?addressId:"",shipping_method:needsShipping?shipping:"nonphysical",promotion_code:promotion?.code||"",note:note.trim(),wallet_rial:Math.min(wallet,total),
      },checkoutKey(cart.id));
      if(result.payment_url){location.assign(result.payment_url);return}
      location.assign(`/payment-result?order=${encodeURIComponent(result.id)}&status=${result.status==="paid"?"success":"pending"}`);
    }catch(error){setMessage(error instanceof Error?error.message:"ثبت سفارش انجام نشد");setBusy(false)}
  }

  if(!cart)return <p className="commerce-message" role="status">{message}</p>;
  if(!cart.items.length)return <div className="empty-state"><h2>سبد خرید برای تسویه‌حساب خالی است.</h2><p>ابتدا یک محصول موجود را به سبد اضافه کنید.</p><Link className="buy-button" href="/shop">بازگشت به فروشگاه</Link></div>;
  const selectedShipping=methods.find(method=>method.code===shipping);
  const delivery=selectedShipping?.price_rial||0;
  const discount=promotion?.amount_rial||0;
  const total=cart.subtotal_rial+delivery-discount;
  return <div className="checkout-layout"><section className="checkout-steps">
    {shippingError&&<p role="status">{shippingError}</p>}
    {needsAddress&&<div className="checkout-step"><header><span>۱</span><div><h2>نشانی تحویل</h2><p>سفارش به این نشانی ارسال می‌شود.</p></div></header>{addresses.map(address=><label className="choice-card" key={address.id}><input type="radio" name="address" checked={addressId===address.id} onChange={()=>setAddressId(address.id)}/><span><b>{address.recipient_name}</b><small>{address.province}، {address.city}، {address.address} — <bdi dir="ltr">{address.postal_code}</bdi></small></span></label>)}<details open={!addresses.length}><summary>افزودن نشانی جدید</summary><form className="address-form" onSubmit={addAddress}><input name="name" placeholder="نام گیرنده" required/><input name="phone" dir="ltr" inputMode="tel" placeholder="09123456789" required/><input name="province" placeholder="استان" required/><input name="city" placeholder="شهر" required/><textarea name="address" placeholder="نشانی کامل" required/><input name="postal" dir="ltr" inputMode="numeric" pattern="[0-9۰-۹]{10}" placeholder="کد پستی ۱۰ رقمی" required/><button>ذخیره نشانی</button></form></details></div>}
    {needsShipping?<div className="checkout-step"><header><span>۲</span><div><h2>روش ارسال</h2><p>روش ارسال و زمان پرداخت هزینه را انتخاب کنید.</p></div></header>{methods.length?methods.map(method=><label className="choice-card" key={method.code}><input type="radio" name="shipping" checked={shipping===method.code} onChange={()=>{setShipping(method.code);setPromotion(undefined);setMessage(promotion?"پس از تغییر روش ارسال، کد تخفیف را دوباره بررسی کنید.":"")}}/><span><b>{method.title}</b><small>{method.description}{method.description&&" — "}{method.pay_on_delivery?"پس‌کرایه؛ مشتری هزینه ارسال را هنگام تحویل بسته می‌پردازد":method.price_rial?<Price amount={method.price_rial}/>:"رایگان"}</small></span></label>):<p>روش ارسال فعالی تعریف نشده است.</p>}</div>:<div className="checkout-step"><h2>تحویل خرید</h2><p>برای این سبد هزینه ارسال پستی دریافت نمی‌شود. فایل پس از تأیید پرداخت از حساب شما قابل دریافت است و زمان خدمات با فروشگاه هماهنگ می‌شود.</p></div>}
    <div className="checkout-step promotion-step"><header><span>۳</span><div><h2>تخفیف خرید</h2><p>تخفیف بسته‌های کامل خودکار بررسی می‌شود؛ اگر کد دارید وارد کنید.</p></div></header><form className="promotion-code-form" onSubmit={applyPromotion}><Tag aria-hidden="true"/><input dir="ltr" autoComplete="off" value={promotionCode} onChange={event=>{setPromotionCode(event.target.value.toUpperCase())}} placeholder="مثلاً SAVE20" required/><button disabled={promotionBusy||!shipping}>{promotionBusy?"در حال بررسی…":"اعمال کد"}</button></form>{promotion?.code&&<button type="button" className="secondary" disabled={promotionBusy||busy} onClick={()=>{setPromotionCode("");setQuoteReady(false);setQuoteRetry(value=>value+1)}}>حذف کد و محاسبه تخفیف بسته</button>}{promotion&&<div className="promotion-applied"><Check/><span><b>{promotion.is_bundle?"بستهٔ پیشنهادی · ":""}{promotion.name}</b><small><Price amount={promotion.amount_rial} allowZero/> از مبلغ سفارش کم شد.</small></span></div>}</div>
    <div className="checkout-step"><header><span>۴</span><div><h2>یادداشت سفارش</h2><p>اختیاری؛ برای توضیح کوتاه دربارهٔ تحویل.</p></div></header><textarea className="order-note" maxLength={1000} value={note} onChange={event=>setNote(event.target.value)} placeholder="مثلاً ساعت مناسب برای تحویل"/></div>
  </section><aside className="order-summary"><h2>مبلغ پرداخت</h2>{selectedShipping?.pay_on_delivery&&<p>هزینهٔ ارسال جداگانه هنگام تحویل بسته توسط مشتری پرداخت می‌شود.</p>}{!quoteReady&&!promotionBusy&&shipping&&<button type="button" onClick={()=>setQuoteRetry(value=>value+1)}>محاسبه دوباره تخفیف سبد</button>}{promotionBusy&&<p role="status">در حال محاسبه تخفیف بسته‌ها…</p>}{balance>0&&<label>استفاده از کیف پول (ریال) · مانده <Price amount={balance}/><input type="number" min="0" max={Math.min(balance,total)} value={Math.min(wallet,total)} onChange={e=>setWallet(Math.min(balance,total,Math.max(0,Math.floor(Number(e.target.value)))))} /><small>پرداخت از درگاه <Price amount={total-Math.min(wallet,total)} allowZero/></small></label>}<p><span>کالاها</span><b><Price amount={cart.subtotal_rial} allowZero/></b></p><p><span>ارسال</span><b>{!needsShipping?"نیاز به ارسال پستی ندارد":delivery?<Price amount={delivery}/>:"بدون هزینه در پرداخت آنلاین"}</b></p>{promotion&&<p className="promotion-discount"><span><BadgePercent/> تخفیف</span><b>− <Price amount={discount} allowZero/></b></p>}<p className="summary-total"><span>جمع</span><b><Price amount={total} allowZero size="large"/></b></p><button className="buy-button" onClick={order} disabled={busy||promotionBusy||!quoteReady||(needsAddress&&!addressId)||!shipping}>{busy?"در حال ثبت…":"ثبت سفارش و پرداخت"}</button><small className="payment-assurance">مبلغ‌ها به ریال هستند. موجودی کالا تا ۳۰ دقیقه برای پرداخت رزرو می‌شود.</small><p role="status">{message}</p></aside></div>;
}
