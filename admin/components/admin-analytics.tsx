"use client";

import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {CirclePlus,Activity,AlertTriangle,Banknote,Download,Eye,PackageCheck,RefreshCw,ShoppingBag} from "lucide-react";
import {AdminOutbox} from "./admin-outbox";
import {CatalogActivity} from "./catalog-operations";
import {api,APIError} from "@/lib/api";
import {formatToman} from "@/lib/format";
import { useAdminPermissions } from "./admin-shell";
import Link from "next/link";
import {ArrowUpLeft, Box, ClipboardList, Layers3, LayoutTemplate, RotateCcw} from "lucide-react";

type DailyPoint={day:string;orders:number;units:number;revenue_rial:number};
type StatusCount={status:string;count:number};
type TopProduct={product_id:string;slug:string;name:string;views:number;units_sold:number;revenue_rial:number};
type Snapshot={received_rial:number;refunded_rial:number;net_received_rial:number;period_days:number;summary:{orders:number;units:number;revenue_rial:number|null;average_order_rial:number|null};daily:DailyPoint[];order_statuses:StatusCount[];top_products:TopProduct[];operations:{pending_outbox:number;failed_outbox:number;oldest_pending_seconds:number;audit_last_24_hours:number;stale_payments:number}};
const statusLabels:Record<string,string>={pending_payment:"در انتظار پرداخت",paid:"پرداخت‌شده",processing:"در حال پردازش",shipped:"ارسال‌شده",delivered:"تحویل‌شده",cancelled:"لغوشده",refunded:"مرجوع‌شده",partially_refunded:"بازپرداخت جزئی"};
const amount = (value: number | null) => value == null
  ? <span role="img" aria-label="قیمت ثبت نشده">—</span>
  : formatToman(value);

function downloadReport(report: Snapshot) {
  const rows = [
    ["تاریخ", "سفارش قطعی", "تعداد کالا", "فروش (ریال)"],
    ...report.daily.map(point => [point.day, point.orders, point.units, point.revenue_rial]),
    [], ["دریافتی تأییدشده", "بازپرداخت موفق", "خالص دریافتی (ریال)"],
    [report.received_rial, report.refunded_rial, report.net_received_rial],
  ];
  const url = URL.createObjectURL(new Blob(["\uFEFF", rows.map(row => row.join(",")).join("\r\n")], {type:"text/csv;charset=utf-8"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = `sales-${report.daily.at(-1)?.day}-${report.period_days}d.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AdminAnalytics(){
  const [days,setDays]=useState(30);const [snapshot,setSnapshot]=useState<Snapshot>();const [message,setMessage]=useState("");const [loading,setLoading]=useState(true);
  const permissions = useAdminPermissions();
  const canReadOrders=permissions.includes("orders.read");
  const canReadReturns=permissions.includes("returns.read");
  const canReadInventory=permissions.includes("catalog.read");
  const [report,setReport]=useState<"sales"|"catalog">("sales");
  const [queueError,setQueueError]=useState(false);
  const [queueOpen,setQueueOpen]=useState(false);
  const [queueRevision,setQueueRevision]=useState(0);
  const [queueCounts,setQueueCounts]=useState<Record<string,number>>({});
  useEffect(()=>{
    const controller=new AbortController();
    if (canReadOrders || canReadReturns || canReadInventory) {
      setQueueError(false);
      void api<Record<string,number>>("/admin/queue-counts",{signal:controller.signal})
        .then(counts=>{if(!controller.signal.aborted)setQueueCounts(counts)})
        .catch(()=>{if(!controller.signal.aborted){setQueueCounts({});setQueueError(true)}});
    }
    return ()=>controller.abort();
  },[canReadOrders,canReadReturns,canReadInventory,queueRevision]);
  const latest = useRef(0);
  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    setMessage("");
    try {
      const result = await api<Snapshot>(`/admin/analytics?days=${days}`);
      if (latest.current === request) setSnapshot(result);
    } catch (error) {
      if (latest.current !== request) return;
      setSnapshot(undefined);
      setMessage(error instanceof APIError && error.status === 403 ? "دسترسی مشاهده گزارش را ندارید." : "دریافت گزارش انجام نشد.");
    } finally {
      if (latest.current === request) setLoading(false);
    }
  }, [days]);
  useEffect(() => {
    void load();
    return () => { latest.current++; };
  }, [load]);
  const maximum=useMemo(()=>Math.max(1,...(snapshot?.daily.map(item=>item.revenue_rial)??[])),[snapshot]);
  const firstDay=snapshot?.daily.at(0)?.day;const lastDay=snapshot?.daily.at(-1)?.day;
  return <section id="analytics" className="admin-analytics" aria-labelledby="analytics-title">
      <div className="admin-route-heading admin-analytics-head">
        <div className="admin-analytics-title">
          <h1 id="analytics-title">داشبورد</h1>

        </div>
        <div className="admin-analytics-actions">
          <label><span>بازه گزارش</span><select value={days} onChange={event=>{setSnapshot(undefined);setDays(Number(event.target.value));}}>
            <option value="7">۷ روز</option><option value="30">۳۰ روز</option><option value="90">۹۰ روز</option>
          </select></label>
          {report==="sales"&&<button type="button" disabled={loading || !snapshot || !!message || snapshot.period_days !== days} onClick={()=>snapshot && downloadReport(snapshot)}><Download aria-hidden="true"/>خروجی CSV</button>}
          <button className="analytics-refresh" type="button" onClick={()=>{void load();setQueueRevision(value=>value+1)}} disabled={loading}><RefreshCw aria-hidden="true"/>{loading?"در حال دریافت":"به‌روزرسانی"}</button>
        </div>
      </div>
    {(canReadOrders||canReadReturns||canReadInventory||permissions.includes("content.read"))&&(
    <nav className="admin-quick-actions" aria-label="دسترسی سریع">
      {permissions.includes("orders.read") && <Link href="/admin/orders?status=processing"><ClipboardList aria-hidden="true"/>آماده‌سازی سفارش‌ها{queueCounts.orders!==undefined&&<b>{queueCounts.orders.toLocaleString("fa-IR")}</b>}<ArrowUpLeft aria-hidden="true"/></Link>}
      {permissions.includes("returns.read") && <Link href="/admin/returns?status=requested"><RotateCcw aria-hidden="true"/>بررسی مرجوعی‌ها{queueCounts.returns!==undefined&&<b>{queueCounts.returns.toLocaleString("fa-IR")}</b>}<ArrowUpLeft aria-hidden="true"/></Link>}
      {canReadInventory&&(permissions.includes("catalog.write")?
        <Link className="work-create" href="/admin/products?area=create"><CirclePlus aria-hidden="true"/>محصول جدید<ArrowUpLeft aria-hidden="true"/></Link>:
        <Link href="/admin/products"><Layers3 aria-hidden="true"/>مدیریت کالاها<ArrowUpLeft aria-hidden="true"/></Link>)}
      {permissions.includes("catalog.read") && <Link href="/admin/inventory?low_stock=true"><Box aria-hidden="true"/>موجودی کم{queueCounts.inventory!==undefined&&<b>{queueCounts.inventory.toLocaleString("fa-IR")}</b>}<ArrowUpLeft aria-hidden="true"/></Link>}
      {permissions.includes("content.read")&&<Link href="/admin/theme-content"><LayoutTemplate aria-hidden="true"/>ویرایش فروشگاه<ArrowUpLeft aria-hidden="true"/></Link>}
    </nav>
    )}
    {queueError&&<p role="status">تعداد کارهای در انتظار دریافت نشد. <button onClick={()=>setQueueRevision(v=>v+1)}>تلاش دوباره</button></p>}
    <div className="work-tabs" role="group" aria-label="نوع گزارش">
      <button aria-pressed={report==="sales"} onClick={()=>setReport("sales")}>فروش و سفارش‌ها</button>
      <button aria-pressed={report==="catalog"} onClick={()=>setReport("catalog")}>بازدید و جست‌وجوی کالا</button>
    </div>
    {report==="catalog"?<CatalogActivity key={queueRevision} days={days}/>:<>
    {message&&<p role="alert" className="admin-message admin-report-error">{message}</p>}
    {snapshot&&<><div className="analytics-kpis"><article><span className="analytics-kpi-icon"><ShoppingBag aria-hidden="true"/></span><span>سفارش قطعی</span><b>{snapshot.summary.orders.toLocaleString("fa-IR")}</b></article><article><span className="analytics-kpi-icon"><PackageCheck aria-hidden="true"/></span><span>کالای فروخته‌شده</span><b>{snapshot.summary.units.toLocaleString("fa-IR")}</b></article><article><span className="analytics-kpi-icon"><Activity aria-hidden="true"/></span><span>فروش بازه</span><b>{amount(snapshot.summary.revenue_rial)}</b></article><article><span className="analytics-kpi-icon"><Banknote aria-hidden="true"/></span><span>میانگین سفارش</span><b>{amount(snapshot.summary.average_order_rial)}</b></article></div>
      <section className="operator-settlement" aria-label="دریافت و بازپرداخت در بازه گزارش">
        <div><span>دریافتی تأییدشده</span><strong>{amount(snapshot.received_rial)}</strong></div>
        <div><span>بازپرداخت موفق</span><strong>{amount(snapshot.refunded_rial)}</strong></div>
        <div><span>خالص دریافتی بازه</span><strong>{amount(snapshot.net_received_rial)}</strong></div>
      </section>
      <div className="analytics-layout"><article className="analytics-panel analytics-chart"><header><div><h3>روند فروش</h3><p>درآمد روزانه سفارش‌های قطعی</p></div><strong>{snapshot.period_days.toLocaleString("fa-IR")} روز</strong></header>{snapshot.daily.some(point=>point.revenue_rial>0)?<><div className="analytics-bars" role="img" aria-label={`نمودار فروش ${snapshot.period_days.toLocaleString("fa-IR")} روز اخیر`}>{snapshot.daily.map(point=><span key={point.day} style={{height:`${Math.max(3,point.revenue_rial/maximum*100)}%`}} title={`${point.day}: ${formatToman(point.revenue_rial)}`} aria-label={`${point.day}: ${formatToman(point.revenue_rial)}`}/>)}</div><footer><time>{firstDay}</time><time>{lastDay}</time></footer></>:<p className="analytics-empty">فروشی در این بازه ثبت نشده است.</p>}</article>
        <article className="analytics-panel"><header><div><h3>وضعیت سفارش‌ها</h3><p>تعداد سفارش‌ها در هر وضعیت</p></div></header><div className="analytics-statuses">{snapshot.order_statuses.length?snapshot.order_statuses.map(item=><span key={item.status}><i data-status={item.status}/>{statusLabels[item.status]??item.status}<b>{item.count.toLocaleString("fa-IR")}</b></span>):<p className="analytics-empty">هنوز سفارشی ثبت نشده است.</p>}</div></article></div>
      <div className="analytics-layout analytics-bottom"><article className="analytics-panel"><header><div><h3>محصولات پربازده</h3><p>بر پایه فروش و بازدید همین بازه</p></div></header>{snapshot.top_products.length?<div className="analytics-products">{snapshot.top_products.map(product=><div key={product.product_id}><span><b>{product.name}</b><small><Eye/> {product.views.toLocaleString("fa-IR")} بازدید · {product.units_sold.toLocaleString("fa-IR")} فروش</small></span><strong>{formatToman(product.revenue_rial)}</strong></div>)}</div>:<p className="analytics-empty">با ثبت بازدید و فروش، محصولات برتر اینجا نمایش داده می‌شوند.</p>}</article>
        <article className="analytics-panel"><header><div><h3>پیگیری عملیات</h3><p>پرداخت‌های معطل و رویدادهای ناموفق</p></div>{(snapshot.operations.failed_outbox>0||snapshot.operations.stale_payments>0)&&<AlertTriangle className="analytics-warning"/>}</header><div className="analytics-health"><span data-warning={snapshot.operations.failed_outbox>0}><small>رویداد ناموفق</small><b>{snapshot.operations.failed_outbox.toLocaleString("fa-IR")}</b></span><span><small>رویداد در صف</small><b>{snapshot.operations.pending_outbox.toLocaleString("fa-IR")}</b></span><span data-warning={snapshot.operations.stale_payments>0}><small>پرداخت معطل</small><b>{snapshot.operations.stale_payments.toLocaleString("fa-IR")}</b></span><span><small>عملیات مدیریتی ۲۴ ساعت</small><b>{snapshot.operations.audit_last_24_hours.toLocaleString("fa-IR")}</b></span></div></article></div></>}
    {!snapshot&&loading&&<div className="analytics-loading" aria-live="polite">در حال آماده‌سازی گزارش…</div>}
    <button className="admin-outbox-toggle secondary" type="button" aria-expanded={queueOpen} onClick={()=>setQueueOpen(value=>!value)}>{queueOpen?"بستن صف رویدادها":"بررسی صف رویدادها"}</button>
    {queueOpen&&<AdminOutbox changed={()=>{void load();setQueueRevision(value=>value+1)}}/>}
    </>}

  </section>;
}
