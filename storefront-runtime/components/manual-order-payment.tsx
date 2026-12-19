"use client";
import {Price} from "@commerce/storefront-contract/price";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock3, XCircle } from "lucide-react";
import { api } from "@/lib/api";
import type { ManualPaymentPage } from "@/lib/types";

export function ManualOrderPayment({ id, token }: { id: string; token: string }) {
  const [order, setOrder] = useState<ManualPaymentPage>();
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);
  const attemptKey = useRef("");
  const endpoint = `/order-payment-links/${encodeURIComponent(id)}/${encodeURIComponent(token)}`;
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const result = await api<ManualPaymentPage>(endpoint, { signal, cache: "no-store" });
      if (!signal?.aborted) { setOrder(result); setMessage(""); setNow(Date.now()); }
    } catch (error) { if (!signal?.aborted) setMessage(error instanceof Error ? error.message : "دریافت سفارش انجام نشد."); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [endpoint]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);
  useEffect(() => {
    if (order?.status !== "pending_payment") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [order?.status]);
  const paid = !!order && ["paid", "processing", "shipped", "delivered"].includes(order.status);
  const verifying = order?.status === "pending_payment" && order.verification_pending;
  const canPay = order?.can_pay && now < Date.parse(order.expires_at);
  async function pay() {
    if (!canPay || busy) return;
    if (!attemptKey.current) attemptKey.current = crypto.randomUUID();
    setBusy(true);
    setMessage("");
    try {
      const result = await api<{ payment_url: string }>(endpoint, { method: "POST", headers: { "Idempotency-Key": attemptKey.current } });
      if (result.payment_url) location.assign(result.payment_url);
      else { setMessage("لینک درگاه دریافت نشد. دوباره تلاش کنید."); setBusy(false); }
    } catch (error) { setMessage(error instanceof Error ? error.message : "اتصال به درگاه انجام نشد."); setBusy(false); }
  }
  return <section className={`payment-result-card manual-payment-card ${paid ? "is-success" : verifying || canPay || loading && !order ? "is-pending" : "is-failed"}`} aria-busy={loading || busy}>
    <div className="payment-result-icon">{paid ? <CheckCircle2/> : verifying || canPay || loading && !order ? <Clock3/> : <XCircle/>}</div>
    <h1>{loading && !order ? "در حال دریافت سفارش…" : paid ? "پرداخت با موفقیت ثبت شد" : verifying ? "در حال تأیید پرداخت" : canPay ? "پرداخت سفارش" : order?.status === "cancelled" ? "سفارش لغو شده است" : order?.status === "pending_payment" ? "مهلت پرداخت پایان یافته است" : order ? "این سفارش قابل پرداخت نیست" : "لینک پرداخت در دسترس نیست"}</h1>
    {order && <>
      <p className="manual-payment-number">شماره سفارش <b>{order.number.toLocaleString("fa-IR")}</b></p>
      <div className="payment-order-items">{order.items.map(item => <div key={item.id}><span><b>{item.product_name}</b><small>{item.variant_title}</small></span><span>{item.quantity.toLocaleString("fa-IR")} × <Price amount={item.unit_price_rial} allowZero/></span></div>)}</div>
      <dl className="manual-payment-summary"><div><dt>جمع کالاها</dt><dd><Price amount={order.subtotal_rial} allowZero/></dd></div><div><dt>ارسال</dt><dd>{order.shipping_pay_on_delivery?"پس‌کرایه؛ پرداخت هزینه توسط مشتری هنگام تحویل":<Price amount={order.shipping_rial} allowZero/>}</dd></div><div><dt>تخفیف</dt><dd><Price amount={order.discount_rial} allowZero/></dd></div><div><dt>قابل پرداخت</dt><dd><Price amount={order.total_rial} allowZero size="large"/></dd></div></dl>
      {canPay && <p>مهلت پرداخت تا {new Date(order.expires_at).toLocaleString("fa-IR")}</p>}
      {paid && <p>سفارش برای آماده‌سازی به فروشگاه ارسال شد.</p>}
      {order.status === "pending_payment" && !canPay && !verifying && <p>برای ثبت سفارش تازه با فروشگاه تماس بگیرید.</p>}
    </>}
    {message && <p role="alert" className="payment-result-message">{message}</p>}
    <div className="payment-result-actions">{canPay && <button type="button" disabled={busy || loading} onClick={() => void pay()}>{busy ? "در حال اتصال…" : <>پرداخت <Price amount={order!.total_rial} allowZero/></>}</button>}<button type="button" disabled={loading || busy} onClick={() => void load()}>بررسی دوباره وضعیت</button><Link href="/shop">بازگشت به فروشگاه</Link></div>
  </section>;
}
