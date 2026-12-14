"use client";

import { useEffect, useState } from "react";
import { Copy, Share2 } from "lucide-react";
import { api } from "@/lib/api";
import { formatToman } from "@/lib/format";
import type { ManualOrderResult } from "@/lib/types";

export function AdminOrderPaymentLink({ orderId, initial }: { orderId: string; initial?: ManualOrderResult }) {
  const [result, setResult] = useState(initial);
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (initial) return;
    const controller = new AbortController();
    api<ManualOrderResult>(`/admin/orders/${orderId}/payment-link`, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) { setResult(value); setMessage(""); } })
      .catch(error => { if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : "دریافت لینک انجام نشد."); });
    return () => controller.abort();
  }, [initial, orderId, revision]);
  const canPay = !!result?.order.can_pay && Date.parse(result.order.expires_at) > Date.now();
  async function copy() {
    if (!result || !result.order.can_pay || Date.parse(result.order.expires_at) <= Date.now()) return;
    try { await navigator.clipboard.writeText(result.payment_link); setMessage("لینک پرداخت کپی شد."); }
    catch { setMessage("لینک را از کادر زیر انتخاب و کپی کنید."); }
  }
  async function share() {
    if (!result || !result.order.can_pay || Date.parse(result.order.expires_at) <= Date.now()) return;
    if (!navigator.share) { await copy(); return; }
    try {
      await navigator.share({ title: `پرداخت سفارش ${result.order.number}`, text: `پرداخت سفارش ${result.order.number.toLocaleString("fa-IR")} به مبلغ ${formatToman(result.order.total_rial)}`, url: result.payment_link });
    } catch (error) { if (!(error instanceof DOMException && error.name === "AbortError")) setMessage("اشتراک‌گذاری انجام نشد. می‌توانید لینک را کپی کنید."); }
  }
  return <section className="admin-order-payment-link" aria-label="لینک پرداخت سفارش">
    {result && <>
      <h3>لینک پرداخت سفارش {result.order.number.toLocaleString("fa-IR")}</h3>
      <p>مبلغ قابل پرداخت <strong>{formatToman(result.order.total_rial)}</strong></p>
      <label>لینک پرداخت<input dir="ltr" readOnly value={result.payment_link} onFocus={event => event.target.select()}/></label>
      <p className="manual-order-hint">مهلت پرداخت تا {new Date(result.order.expires_at).toLocaleString("fa-IR")}</p>
      {!canPay && <p className="manual-order-hint">این سفارش در حال حاضر قابل پرداخت نیست.</p>}
      <div className="admin-row-actions"><button className="secondary" type="button" disabled={!canPay} onClick={() => void copy()}><Copy size={16} aria-hidden="true"/>کپی لینک پرداخت</button><button className="secondary" type="button" disabled={!canPay} onClick={() => void share()}><Share2 size={16} aria-hidden="true"/>اشتراک‌گذاری لینک</button></div>
    </>}
    {message && <p role="status">{message}</p>}
    {!result && message && <button type="button" className="secondary" onClick={() => setRevision(value => value + 1)}>تلاش دوباره</button>}
  </section>;
}
