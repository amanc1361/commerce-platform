"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

type PrintableOrder = {
  shipping_pay_on_delivery?:boolean; id: string; number: number; customer_note: string; shipping_method: string;
  address: { recipient_name: string; phone: string; province: string; city: string; address: string; postal_code: string };
  items: Array<{ id: string; product_name: string; variant_title: string; sku: string; quantity: number }>;
};

export function AdminOrderPrint({ ids, mode, close }: { ids: string[]; mode: "pick" | "labels"; close: () => void }) {
  const [orders, setOrders] = useState<PrintableOrder[]>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setOrders(undefined);
    setError("");
    void Promise.all(ids.map(id => api<PrintableOrder>(`/admin/orders/${encodeURIComponent(id)}`, { signal: controller.signal })))
      .then(items => { if (!controller.signal.aborted) setOrders(items); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "دریافت سفارش‌ها انجام نشد."); });
    return () => controller.abort();
  }, [ids, revision]);
  return <section className="order-print-workspace" aria-label="پیش‌نمایش چاپ سفارش‌ها">
    <div className="order-print-controls">
      <h2>{mode === "pick" ? "فهرست جمع‌آوری اقلام" : "برچسب گیرنده"}</h2>
      <button className="inventory-primary" type="button" disabled={!orders} onClick={() => window.print()}>چاپ</button>
      <button className="secondary" type="button" onClick={close}>بستن پیش‌نمایش</button>
      {error && <p role="alert">{error} <button type="button" onClick={() => setRevision(value => value + 1)}>تلاش دوباره</button></p>}
      {!orders && !error && <p role="status">در حال دریافت سفارش‌ها…</p>}
    </div>
    {orders?.map(order => <article key={order.id} className={mode === "pick" ? "order-pick-sheet" : "order-shipping-label"}>
      <h3>سفارش {order.number.toLocaleString("fa-IR")}</h3>
      {mode === "pick" && <table><thead><tr><th>بررسی</th><th>کالا و تنوع</th><th>SKU</th><th>تعداد</th></tr></thead><tbody>
        {order.items.map(item => <tr key={item.id}><td>□</td><td>{item.product_name}<br/>{item.variant_title}</td><td><bdi dir="ltr">{item.sku}</bdi></td><td>{item.quantity.toLocaleString("fa-IR")}</td></tr>)}
      </tbody></table>}
      <address><strong>گیرنده {order.address.recipient_name}</strong><p>{order.address.province}، {order.address.city}، {order.address.address}</p>
        <p>کد پستی <bdi dir="ltr">{order.address.postal_code}</bdi></p><p>تلفن <bdi dir="ltr">{order.address.phone}</bdi></p></address>
      {order.shipping_method && <p>روش ارسال {order.shipping_method}</p>}{order.shipping_pay_on_delivery&&<p>هزینهٔ ارسال را مشتری هنگام تحویل بسته پرداخت می‌کند.</p>}
      {mode === "pick" && order.customer_note && <p>یادداشت مشتری {order.customer_note}</p>}
    </article>)}
  </section>;
}
