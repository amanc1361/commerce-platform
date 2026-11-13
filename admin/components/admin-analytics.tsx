"use client";

import {useCallback,useEffect,useMemo,useState} from "react";
import {Activity,AlertTriangle,Eye,PackageCheck,RefreshCw,ShoppingBag} from "lucide-react";
import {api,APIError} from "@/lib/api";
import {formatPrice} from "@/lib/format";

type DailyPoint={day:string;orders:number;units:number;revenue_rial:number};
type StatusCount={status:string;count:number};
type TopProduct={product_id:string;slug:string;name:string;views:number;units_sold:number;revenue_rial:number};
type Snapshot={period_days:number;summary:{orders:number;units:number;revenue_rial:number;average_order_rial:number};daily:DailyPoint[];order_statuses:StatusCount[];top_products:TopProduct[];operations:{pending_outbox:number;failed_outbox:number;oldest_pending_seconds:number;audit_last_24_hours:number;stale_payments:number}};
const statusLabels:Record<string,string>={pending_payment:"در انتظار پرداخت",paid:"پرداخت‌شده",processing:"در حال پردازش",shipped:"ارسال‌شده",delivered:"تحویل‌شده",cancelled:"لغوشده",refunded:"مرجوع‌شده",partially_refunded:"بازپرداخت جزئی"};

export function AdminAnalytics(){
  const [days,setDays]=useState(30);const [snapshot,setSnapshot]=useState<Snapshot>();const [message,setMessage]=useState("");const [loading,setLoading]=useState(true);
  const load=useCallback(async()=>{setLoading(true);setMessage("");try{setSnapshot(await api<Snapshot>(`/admin/analytics?days=${days}`))}catch(error){setMessage(error instanceof APIError&&(error.status===401||error.status===403)?"برای مشاهده گزارش تحلیلی باید با دسترسی مدیریت وارد شوید.":error instanceof Error?error.message:"دریافت گزارش انجام نشد.")}finally{setLoading(false)}},[days]);
  useEffect(()=>{void load()},[load]);
  const maximum=useMemo(()=>Math.max(1,...(snapshot?.daily.map(item=>item.revenue_rial)??[])),[snapshot]);
  const firstDay=snapshot?.daily.at(0)?.day;const lastDay=snapshot?.daily.at(-1)?.day;
  return <section id="analytics" className="admin-analytics" aria-labelledby="analytics-title">
    <div className="admin-analytics-head"><div><span>گزارش مدیریتی</span><h2 id="analytics-title">فروش و سلامت سامانه</h2><p>نمای یکپارچه فروش، رفتار محصولات و پردازش‌های داخلی</p></div><div className="admin-analytics-actions"><label>بازه گزارش<select value={days} onChange={event=>setDays(Number(event.target.value))}><option value="7">۷ روز</option><option value="30">۳۰ روز</option><option value="90">۹۰ روز</option></select></label><button type="button" onClick={()=>void load()} disabled={loading}><RefreshCw aria-hidden="true"/>{loading?"در حال دریافت":"به‌روزرسانی"}</button></div></div>
    {message&&<p role="status" className="admin-message">{message}</p>}
    {snapshot&&<><div className="analytics-kpis"><article><ShoppingBag/><span>سفارش قطعی</span><b>{snapshot.summary.orders.toLocaleString("fa-IR")}</b></article><article><PackageCheck/><span>کالای فروخته‌شده</span><b>{snapshot.summary.units.toLocaleString("fa-IR")}</b></article><article><Activity/><span>فروش بازه</span><b>{formatPrice(snapshot.summary.revenue_rial)}</b></article><article><span className="analytics-rial">ریال</span><span>میانگین سفارش</span><b>{formatPrice(snapshot.summary.average_order_rial)}</b></article></div>
      <div className="analytics-layout"><article className="analytics-panel analytics-chart"><header><div><h3>روند فروش</h3><p>درآمد روزانه سفارش‌های قطعی</p></div><strong>{snapshot.period_days.toLocaleString("fa-IR")} روز</strong></header><div className="analytics-bars" role="img" aria-label={`نمودار فروش ${snapshot.period_days.toLocaleString("fa-IR")} روز اخیر`}>{snapshot.daily.map(point=><span key={point.day} style={{height:`${Math.max(3,point.revenue_rial/maximum*100)}%`}} title={`${point.day}: ${formatPrice(point.revenue_rial)}`} aria-label={`${point.day}: ${formatPrice(point.revenue_rial)}`}/>)}</div><footer><time>{firstDay}</time><time>{lastDay}</time></footer></article>
        <article className="analytics-panel"><header><div><h3>وضعیت سفارش‌ها</h3><p>توزیع جاری چرخه سفارش</p></div></header><div className="analytics-statuses">{snapshot.order_statuses.length?snapshot.order_statuses.map(item=><span key={item.status}><i data-status={item.status}/>{statusLabels[item.status]??item.status}<b>{item.count.toLocaleString("fa-IR")}</b></span>):<p>هنوز سفارشی ثبت نشده است.</p>}</div></article></div>
      <div className="analytics-layout analytics-bottom"><article className="analytics-panel"><header><div><h3>محصولات پربازده</h3><p>بر پایه فروش و بازدید همین بازه</p></div></header>{snapshot.top_products.length?<div className="analytics-products">{snapshot.top_products.map(product=><div key={product.product_id}><span><b>{product.name}</b><small><Eye/> {product.views.toLocaleString("fa-IR")} بازدید · {product.units_sold.toLocaleString("fa-IR")} فروش</small></span><strong>{formatPrice(product.revenue_rial)}</strong></div>)}</div>:<p className="analytics-empty">با ثبت بازدید و فروش، محصولات برتر اینجا نمایش داده می‌شوند.</p>}</article>
        <article className="analytics-panel"><header><div><h3>سلامت عملیاتی</h3><p>صف رویداد، پرداخت و ممیزی مدیریت</p></div>{(snapshot.operations.failed_outbox>0||snapshot.operations.stale_payments>0)&&<AlertTriangle className="analytics-warning"/>}</header><div className="analytics-health"><span data-warning={snapshot.operations.failed_outbox>0}><small>رویداد ناموفق</small><b>{snapshot.operations.failed_outbox.toLocaleString("fa-IR")}</b></span><span><small>رویداد در صف</small><b>{snapshot.operations.pending_outbox.toLocaleString("fa-IR")}</b></span><span data-warning={snapshot.operations.stale_payments>0}><small>پرداخت معطل</small><b>{snapshot.operations.stale_payments.toLocaleString("fa-IR")}</b></span><span><small>عملیات مدیریتی ۲۴ ساعت</small><b>{snapshot.operations.audit_last_24_hours.toLocaleString("fa-IR")}</b></span></div></article></div></>}
    {!snapshot&&loading&&<div className="analytics-loading" aria-live="polite">در حال آماده‌سازی گزارش…</div>}
  </section>;
}
