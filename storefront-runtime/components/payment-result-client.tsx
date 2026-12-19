"use client";
import {Price} from "@commerce/storefront-contract/price";
import {OrderDeliveries} from "./order-deliveries";

import Link from "next/link";
import {CheckCircle2,Clock3,XCircle} from "lucide-react";
import {useEffect,useState} from "react";
import {api,requireLogin} from "@/lib/api";

import type {Order} from "@/lib/types";

const labels:Record<string,string>={pending_payment:"در انتظار پرداخت",paid:"پرداخت‌شده",processing:"در حال آماده‌سازی",shipped:"ارسال‌شده",delivered:"تحویل‌شده",cancelled:"لغوشده",refunded:"بازپرداخت‌شده",partially_refunded:"بازپرداخت جزئی"};

function retryKey(orderID:string){
  const name=`dysonkala_payment_retry_${orderID}`;
  const existing=sessionStorage.getItem(name);
  if(existing)return existing;
  const created=crypto.randomUUID();sessionStorage.setItem(name,created);return created;
}

export function PaymentResultClient({orderID,callbackStatus}:{orderID:string;callbackStatus:string}){
  const [order,setOrder]=useState<Order>();
  const [message,setMessage]=useState("در حال بررسی وضعیت سفارش…");
  const [busy,setBusy]=useState(false);
  async function load(){
    if(!orderID){setMessage("شناسهٔ سفارش در پاسخ پرداخت وجود ندارد.");return}
    try{setOrder(await api<Order>(`/orders/${encodeURIComponent(orderID)}`));setMessage("")}catch(error){if(!requireLogin(error,`/payment-result?order=${encodeURIComponent(orderID)}&status=${encodeURIComponent(callbackStatus)}`))setMessage(error instanceof Error?error.message:"دریافت سفارش انجام نشد")}
  }
  useEffect(()=>{void load()},[orderID]);
  async function retry(){
    if(!order)return;setBusy(true);setMessage("");
    try{const result=await api<Order>(`/orders/${order.id}/payment`,{method:"POST",headers:{"Idempotency-Key":retryKey(order.id)}});if(result.payment_url)location.assign(result.payment_url);else setMessage("درگاه پرداخت در دسترس نیست.")}catch(error){setMessage(error instanceof Error?error.message:"شروع دوبارهٔ پرداخت انجام نشد");setBusy(false)}
  }
  const success=!!order&&["paid","processing","shipped","delivered","partially_refunded","refunded"].includes(order.status);
  const pending=order?.status==="pending_payment";
  const verifying=pending&&order?.payment_status==="pending";
  return <section className={`payment-result-card ${success?"is-success":pending?"is-pending":"is-failed"}`}>
    <div className="payment-result-icon">{success?<CheckCircle2/>:pending?<Clock3/>:<XCircle/>}</div>
    <p className="eyebrow"><i/> نتیجهٔ پرداخت</p>
    <h1>{success?"پرداخت با موفقیت ثبت شد":verifying?"در حال تأیید پرداخت":pending?"سفارش در انتظار پرداخت است":"پرداخت کامل نشد"}</h1>
    <p>{success?"سفارش شما ثبت شده و برای آماده‌سازی به فروشگاه ارسال شد.":verifying?"فروشگاه نتیجه را از درگاه پیگیری می‌کند. برای دیدن آخرین وضعیت می‌توانید صفحه را تازه کنید.":pending?"رزرو موجودی محدود است؛ برای تکمیل سفارش دوباره وارد درگاه شوید.":"مبلغی برای این سفارش تأیید نشد. اگر مبلغی کسر شده باشد، وضعیت بانکی را پیگیری کنید."}</p>
    {order&&<>{order.shipping_pay_on_delivery&&<p>هزینهٔ ارسال را مشتری هنگام تحویل بسته پرداخت می‌کند.</p>}<div className="payment-order-meta"><span>شماره سفارش <b>{order.number.toLocaleString("fa-IR")}</b></span><span>وضعیت <b>{labels[order.status]||order.status}</b></span><span>مبلغ <b><Price amount={order.total_rial} allowZero size="large"/></b></span>{!!order.wallet_rial&&<span>سهم کیف پول <b><Price amount={order.wallet_rial}/></b> · سهم درگاه <b><Price amount={order.total_rial-order.wallet_rial} allowZero/></b></span>}</div>{order.stock_trace?.map(l=><p key={l.item+l.stock}>{l.name} · {l.expires?"سری ساخت":"سریال"} <bdi>{l.code}</bdi> × {l.quantity} {l.expires&&` · انقضا ${l.expires}`}</p>)}{order.items?.length?<div className="payment-order-items">{order.items.map(item=><div key={item.id}><span><b>{item.product_name}</b>{item.variant_title&&<small>{item.variant_title}</small>}</span><span>{item.quantity.toLocaleString("fa-IR")} × <Price amount={item.unit_price_rial}/></span></div>)}</div>:null}</>}
    {order?.has_fulfillments&&<OrderDeliveries key={order.id} id={order.id} initiallyOpen={success}/>}
    <p className="payment-result-message" role="status">{message}</p>
    <div className="payment-result-actions">{pending&&!verifying&&<button onClick={retry} disabled={busy}>{busy?"در حال اتصال…":"پرداخت دوباره"}</button>}<Link href="/account">مشاهده سفارش‌ها</Link><Link href="/shop">بازگشت به فروشگاه</Link></div>
  </section>;
}
