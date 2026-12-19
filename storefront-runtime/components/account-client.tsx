"use client";
import {Price} from "@commerce/storefront-contract/price";
import {OrderDeliveries} from "./order-deliveries";

import Link from "next/link";
import {FormEvent,useEffect,useState} from "react";
import {api,APIError} from "@/lib/api";
import {toLatinDigits} from "@/lib/format";
import type {Address,Order,Profile,ReturnRequest,Review} from "@/lib/types";
import {AccountWatches} from "./stock-watches";
import {OTPForm} from "./otp-form";
import {ArrowUpLeft,ChevronLeft,MapPin,Package,Plus,RotateCcw,ShieldCheck,ShoppingBag,Star,Trash2,UserRound} from "lucide-react";

import {CustomerWallet} from "./customer-wallet";
import {BuyAgain} from "./buy-again";
const status:Record<string,string>={pending_payment:"در انتظار پرداخت",paid:"پرداخت‌شده",processing:"در حال آماده‌سازی",shipped:"ارسال‌شده",delivered:"تحویل‌شده",cancelled:"لغوشده",refunded:"بازپرداخت‌شده",partially_refunded:"بازپرداخت جزئی"};
const returnStatus:Record<string,string>={requested:"در انتظار بررسی",approved:"تأییدشده",rejected:"ردشده",received:"دریافت‌شده",completed:"تکمیل‌شده",cancelled:"لغوشده"};

function paymentKey(orderID:string){
  const name=`dysonkala_payment_retry_${orderID}`;
  const current=sessionStorage.getItem(name);
  if(current)return current;
  const created=crypto.randomUUID();
  sessionStorage.setItem(name,created);
  return created;
}

export function AccountClient(){
  const [profile,setProfile]=useState<Profile>();
  const [addresses,setAddresses]=useState<Address[]>([]);
  const [page,setPage]=useState(0);
  const [number,setNumber]=useState("");
  const [editing,setEditing]=useState<Address>();
  const [orders,setOrders]=useState<Order[]>([]);
  const [returns,setReturns]=useState<ReturnRequest[]>([]);
  const [reviews,setReviews]=useState<Review[]>([]);
  const [returnOrder,setReturnOrder]=useState<Order>();
  const [returnQuantities,setReturnQuantities]=useState<Record<string,number>>({});
  const [login,setLogin]=useState(false);
  const [busyOrder,setBusyOrder]=useState("");
  const [message,setMessage]=useState("");

  async function load(){
    try{
      const [p,a,r,rv]=await Promise.all([api<Profile>("/me"),api<Address[]>("/addresses"),api<ReturnRequest[]>("/returns"),api<Review[]>("/reviews")]);
      setProfile(p);setAddresses(a);setReturns(r);setReviews(rv);setLogin(false);
    }catch(error){
      if(error instanceof APIError&&error.status===401)setLogin(true);
      else setMessage(error instanceof Error?error.message:"دریافت حساب انجام نشد");
    }
  }
  useEffect(()=>{void load()},[]);

  useEffect(()=>{
    if(!profile)return;
    const controller=new AbortController();
    setOrders([]);
    api<Order[]>(`/orders?limit=26&offset=${page*25}&q=${encodeURIComponent(toLatinDigits(number))}`,{signal:controller.signal}).then(rows=>{if(!controller.signal.aborted)setOrders(rows)}).catch(()=>{if(!controller.signal.aborted)setMessage("دریافت سفارش‌ها انجام نشد.")});
    return ()=>controller.abort();
  },[profile,page,number]);
  if(login)return <div className="account-login"><div className="account-login-intro"><img src="/assets/dysonkala-mark.webp" width={96} height={96} alt=""/><h1>ورود به حساب کاربری</h1><p>شماره موبایل خود را وارد کنید تا کد یک‌بارمصرف برایتان ارسال شود.</p></div><OTPForm onLogin={load}/></div>;
  if(!profile)return <p>{message||"در حال دریافت حساب…"}</p>;

  async function saveProfile(event:FormEvent<HTMLFormElement>){
    event.preventDefault();const form=new FormData(event.currentTarget);
    try{setProfile(await api<Profile>("/me",{method:"PATCH",body:JSON.stringify({first_name:form.get("first"),last_name:form.get("last")})}));setMessage("اطلاعات ذخیره شد.")}catch(error){setMessage(error instanceof Error?error.message:"ذخیره انجام نشد")}
  }
  async function addAddress(event:FormEvent<HTMLFormElement>){
    event.preventDefault();const element=event.currentTarget;const form=new FormData(element);
    try{const address=await api<Address>(editing?`/addresses/${editing.id}`:"/addresses",{method:editing?"PUT":"POST",body:JSON.stringify({title:editing?.title||"نشانی من",recipient_name:form.get("name"),phone:toLatinDigits(String(form.get("phone"))),province:form.get("province"),city:form.get("city"),address:form.get("address"),postal_code:toLatinDigits(String(form.get("postal")))})});setAddresses(current=>editing?current.map(a=>a.id===address.id?address:a):[...current,address]);setEditing(undefined);element.reset();setMessage("نشانی ذخیره شد.")}catch(error){setMessage(error instanceof Error?error.message:"ذخیره نشانی انجام نشد")}
  }
  async function removeAddress(id:string){
    try{await api<void>(`/addresses/${id}`,{method:"DELETE"});setAddresses(current=>current.filter(item=>item.id!==id));setMessage("نشانی حذف شد.")}catch(error){setMessage(error instanceof Error?error.message:"حذف نشانی انجام نشد")}
  }
  async function retryPayment(order:Order){
    setBusyOrder(order.id);setMessage("");
    try{const updated=await api<Order>(`/orders/${order.id}/payment`,{method:"POST",headers:{"Idempotency-Key":paymentKey(order.id)}});if(updated.payment_url)location.assign(updated.payment_url);else setMessage("درگاه پرداخت در دسترس نیست.")}catch(error){setMessage(error instanceof Error?error.message:"شروع پرداخت انجام نشد");setBusyOrder("")}
  }
  function claimedQuantity(orderItemID:string){return returns.filter(item=>!["rejected","cancelled"].includes(item.status)).flatMap(item=>item.items).filter(item=>item.order_item_id===orderItemID).reduce((sum,item)=>sum+item.quantity,0)}
  async function beginReturn(order:Order){setBusyOrder(order.id);setMessage("");try{const detail=await api<Order>(`/orders/${order.id}`);setReturnOrder(detail);setReturnQuantities({})}catch(error){setMessage(error instanceof Error?error.message:"دریافت اقلام سفارش انجام نشد")}finally{setBusyOrder("")}}
  async function submitReturn(event:FormEvent<HTMLFormElement>){event.preventDefault();if(!returnOrder)return;const form=new FormData(event.currentTarget);const items=(returnOrder.items||[]).map(item=>({order_item_id:item.id,quantity:returnQuantities[item.id]||0})).filter(item=>item.quantity>0);try{const created=await api<ReturnRequest>(`/orders/${returnOrder.id}/returns`,{method:"POST",body:JSON.stringify({reason:form.get("reason"),items})});setReturns(current=>[created,...current]);setReturnOrder(undefined);setMessage("درخواست مرجوعی ثبت شد.")}catch(error){setMessage(error instanceof Error?error.message:"ثبت مرجوعی انجام نشد")}}
  async function cancelReturn(id:string){try{const updated=await api<ReturnRequest>(`/returns/${id}/cancel`,{method:"PATCH"});setReturns(current=>current.map(item=>item.id===id?updated:item));setMessage("درخواست مرجوعی لغو شد.")}catch(error){setMessage(error instanceof Error?error.message:"لغو درخواست انجام نشد")}}

  return <div className="account-dashboard">
    <header className="account-hero"><div className="account-identity"><span className="account-avatar"><UserRound/></span><div><p className="eyebrow"><i/> حساب کاربری</p><h1>{profile.first_name?`سلام ${profile.first_name}`:"خوش آمدید"}</h1><span className="account-verified"><ShieldCheck/><bdi dir="ltr">{profile.phone}</bdi><small>شماره تأییدشده</small></span></div></div><div className="account-hero-actions"><Link href="/shop">ادامه خرید <ArrowUpLeft/></Link><Link href="/cart" className="primary"><ShoppingBag/> سبد خرید</Link></div></header>
    <div className="account-overview" aria-label="خلاصه حساب"><a href="#account-orders"><span><Package/></span><div><b>سفارش‌های من</b><small>مشاهده سابقه</small></div><ChevronLeft/></a><a href="#account-addresses"><span><MapPin/></span><div><b>{addresses.length.toLocaleString("fa-IR")}</b><small>نشانی ذخیره‌شده</small></div><ChevronLeft/></a><a href="#account-reviews"><span><Star/></span><div><b>{reviews.length.toLocaleString("fa-IR")}</b><small>نقد و امتیاز</small></div><ChevronLeft/></a><a href="#account-returns"><span><RotateCcw/></span><div><b>{returns.length.toLocaleString("fa-IR")}</b><small>درخواست مرجوعی</small></div><ChevronLeft/></a></div>
    <div className="account-workspace">
      <div className="account-main-column"><CustomerWallet/><AccountWatches/><section id="account-orders" className="account-panel account-orders"><header className="account-section-head"><div><p>خریدهای شما</p><h2>سفارش‌ها</h2></div></header><label>جست‌وجوی شماره سفارش<input value={number} onChange={e=>{setNumber(e.target.value);setPage(0)}}/></label><div><button disabled={!page} onClick={()=>setPage(page-1)}>قبلی</button><button disabled={orders.length<26} onClick={()=>setPage(page+1)}>بعدی</button></div>{orders.length?<div className="account-order-list">{orders.slice(0,25).map(order=><article className="order-card" key={order.id}><div className="order-card-head"><span className="order-icon"><Package/></span><div><b>سفارش {order.number.toLocaleString("fa-IR")}</b><time>{new Intl.DateTimeFormat("fa-IR-u-ca-persian",{dateStyle:"medium"}).format(new Date(order.created_at))}</time></div><em data-status={order.status}>{order.status==="pending_payment"&&order.payment_status==="pending"?"در حال تأیید پرداخت":status[order.status]||order.status}</em></div><div className="order-card-facts"><span><small>مبلغ سفارش</small><b><Price amount={order.total_rial} allowZero/></b></span>{order.tracking_code&&<span><small>کد رهگیری</small><bdi dir="ltr">{order.tracking_code}</bdi></span>}</div><div className="order-card-actions"><BuyAgain id={order.id}/><Link href={`/payment-result?order=${encodeURIComponent(order.id)}&status=${order.status==="paid"?"success":"pending"}`}>مشاهده جزئیات</Link>{order.status==="pending_payment"&&order.payment_status!=="pending"&&<button onClick={()=>void retryPayment(order)} disabled={busyOrder===order.id}>{busyOrder===order.id?"در حال اتصال…":"پرداخت سفارش"}</button>}{["delivered","partially_refunded"].includes(order.status)&&<button className="secondary" onClick={()=>void beginReturn(order)} disabled={busyOrder===order.id}>{busyOrder===order.id?"در حال دریافت…":"درخواست مرجوعی"}</button>}</div>{order.shipping_pay_on_delivery&&<p>هزینهٔ ارسال هنگام تحویل بسته توسط مشتری پرداخت می‌شود.</p>}{order.has_fulfillments&&<OrderDeliveries id={order.id}/>}</article>)}</div>:<div className="account-empty"><span><ShoppingBag/></span><h3>سفارشی برای نمایش پیدا نشد</h3><p>محصولات موردنیاز خانه را پیدا کنید و اولین سفارش خود را بسازید.</p><Link href="/shop">مشاهده محصولات <ArrowUpLeft/></Link></div>}
        {returnOrder&&<form className="return-form" onSubmit={submitReturn}><header><div><small>مرجوعی سفارش</small><h3>{returnOrder.number.toLocaleString("fa-IR")}</h3></div><button type="button" onClick={()=>setReturnOrder(undefined)}>بستن</button></header><p>تعداد کالاهایی را که می‌خواهید مرجوع کنید مشخص کنید.</p>{returnOrder.items?.map(item=>{const available=Math.max(0,item.quantity-claimedQuantity(item.id));return <label key={item.id}><span><b>{item.product_name}</b><small>{item.variant_title} · حداکثر {available.toLocaleString("fa-IR")}</small></span><input aria-label={`تعداد مرجوعی ${item.product_name}`} type="number" min="0" max={available} value={returnQuantities[item.id]||0} onChange={event=>setReturnQuantities(current=>({...current,[item.id]:Number(event.target.value)}))}/></label>})}<textarea name="reason" minLength={5} maxLength={1000} placeholder="دلیل مرجوعی را توضیح دهید" required/><button disabled={!Object.values(returnQuantities).some(Boolean)}>ثبت درخواست</button></form>}
      </section><section id="account-reviews" className="account-panel account-activity"><header className="account-section-head"><div><p>تجربه خرید</p><h2>نقدهای من</h2></div><Star/></header>{reviews.length?<div className="customer-reviews">{reviews.map(item=><article key={item.id}><header><Link href={`/product/${encodeURIComponent(item.product_slug||"")}`}>{item.product_name}</Link><em data-status={item.status}>{item.status==="approved"?"منتشرشده":item.status==="rejected"?"ردشده":"در انتظار بررسی"}</em></header><p>{"★".repeat(item.rating)}{"☆".repeat(5-item.rating)} {item.title}</p>{item.admin_reply&&<small>پاسخ فروشگاه: {item.admin_reply}</small>}</article>)}</div>:<div className="account-empty compact"><span><Star/></span><p>هنوز برای محصولی نظر ثبت نکرده‌اید.</p></div>}</section><section id="account-returns" className="account-panel account-activity"><header className="account-section-head"><div><p>خدمات پس از خرید</p><h2>درخواست‌های مرجوعی</h2></div><RotateCcw/></header>{returns.length?<div className="customer-returns">{returns.map(item=><article key={item.id}><header><span>سفارش {item.order_number.toLocaleString("fa-IR")}</span><em data-status={item.status}>{returnStatus[item.status]||item.status}</em></header><p>{item.reason}</p><small>{item.items.map(line=>`${line.product_name} (${line.quantity.toLocaleString("fa-IR")})`).join("، ")}</small>{item.refunds.map(refund=><p key={refund.id}>بازپرداخت: <Price amount={refund.amount_rial} allowZero/> — {refund.status==="succeeded"?"انجام‌شده":"ناموفق"}</p>)}{item.status==="requested"&&<button onClick={()=>void cancelReturn(item.id)}>لغو درخواست</button>}</article>)}</div>:<div className="account-empty compact"><span><RotateCcw/></span><p>درخواست مرجوعی فعالی ندارید.</p></div>}</section></div>
      <aside className="account-side-column"><section className="account-panel account-profile"><header className="account-section-head"><div><p>مشخصات حساب</p><h2>اطلاعات شخصی</h2></div><UserRound/></header><form className="address-form" onSubmit={saveProfile}><label><span>نام</span><input name="first" defaultValue={profile.first_name} placeholder="نام شما"/></label><label><span>نام خانوادگی</span><input name="last" defaultValue={profile.last_name} placeholder="نام خانوادگی"/></label><button>ذخیره تغییرات</button></form></section><section id="account-addresses" className="account-panel account-addresses"><header className="account-section-head"><div><p>تحویل سریع‌تر</p><h2>نشانی‌ها</h2></div><span>{addresses.length.toLocaleString("fa-IR")}</span></header>{addresses.length?<div className="address-list">{addresses.map(address=><article className="address-card" key={address.id}><div><span className="address-pin"><MapPin/></span><div><b>{address.recipient_name}</b><small>{address.province}، {address.city}</small></div><button type="button" onClick={()=>setEditing(address)}>ویرایش</button><button type="button" aria-label={`حذف نشانی ${address.recipient_name}`} onClick={()=>void removeAddress(address.id)}><Trash2/></button></div><p>{address.address}</p><bdi dir="ltr">{address.postal_code}</bdi></article>)}</div>:<div className="account-empty compact"><span><MapPin/></span><p>هنوز نشانی ذخیره‌شده‌ای ندارید.</p></div>}<details key={editing?.id||"new"} open={editing?true:undefined} className="address-create"><summary><Plus/>{editing?"ویرایش نشانی":"افزودن نشانی جدید"}</summary><form className="address-form" onSubmit={addAddress}><input defaultValue={editing?.recipient_name} name="name" placeholder="نام گیرنده" required/><input defaultValue={editing?.phone} name="phone" dir="ltr" placeholder="09123456789" required/><input defaultValue={editing?.province} name="province" placeholder="استان" required/><input defaultValue={editing?.city} name="city" placeholder="شهر" required/><textarea defaultValue={editing?.address} name="address" placeholder="نشانی کامل" required/><input defaultValue={editing?.postal_code} name="postal" dir="ltr" placeholder="کد پستی ۱۰ رقمی" required/><button>ذخیره نشانی</button>{editing&&<button type="button" onClick={()=>setEditing(undefined)}>انصراف</button>}</form></details></section></aside>
    </div>{message&&<p role="status" className="commerce-message account-toast">{message}</p>}
  </div>;
}
