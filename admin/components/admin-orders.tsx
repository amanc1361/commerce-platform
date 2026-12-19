"use client";
import {OrderFulfillments} from "./order-fulfillments";
import {useNavigationGuard} from "./admin-navigation-guard";
import {AdminDraftRecovery} from "./admin-draft-recovery";

import { AdminSavedViews, useAdminListUrl, type AdminFilters } from "./admin-saved-views";

import {AdminManualOrder} from "./admin-manual-order";
import {AdminOrderPaymentLink} from "./admin-order-payment-link";
import {AdminOrderPrint} from "./admin-order-print";
import {EntityChangeHistory} from "./admin-change-history";

import {FormEvent,useCallback,useEffect,useRef,useState} from "react";
import {api} from "@/lib/api";
import {useAdminPermissions} from "./admin-shell";
import {toLatinDigits, formatToman as formatPrice} from "@/lib/format";
import {ArrowUpLeft, ClipboardList, Plus, Printer, Search, Tag} from "lucide-react";

import {PickList,RecallSearch} from "./stock-trace";
import type {StockSelection} from "@/lib/types";
type OrderSummary={shipping_pay_on_delivery?:boolean;id:string;number:number;status:string;payment_status:string;total_rial:number;shipping_method:string;tracking_code:string;customer_phone:string;customer_name:string;created_at:string};
type Page<T>={items:T[];total:number;limit:number;offset:number};
type OrderDetail=OrderSummary&{has_fulfillments?:boolean;requires_shipping?:boolean;is_manual?:boolean;wallet_rial:number;allowed_shipment_statuses?:string[];subtotal_rial:number;shipping_rial:number;discount_rial:number;customer_note:string;address:{recipient_name:string;phone:string;province:string;city:string;address:string;postal_code:string};items:Array<{id:string;product_name:string;variant_title:string;sku:string;unit_price_rial:number;quantity:number;line_total_rial:number}>;payments:Array<{id:string;provider:string;authority:string;reference_number:string;status:string;amount_rial:number;verified_at?:string;created_at:string;events:Array<{type:string;created_at:string}>}>;shipments:Array<{id:string;carrier:string;tracking_code:string;status:string;shipped_at?:string;delivered_at?:string;created_at:string}>;history:Array<{from_status:string;to_status:string;reason:string;actor:string;created_at:string}>;refunds:Array<{id:string;status:string;amount_rial:number;provider_reference:string;created_at:string}>};


const orderLabels:Record<string,string>={pending_payment:"در انتظار پرداخت",paid:"پرداخت‌شده",processing:"در حال آماده‌سازی",shipped:"ارسال‌شده",delivered:"تحویل‌شده",cancelled:"لغوشده",refunded:"بازپرداخت‌شده",partially_refunded:"بازپرداخت جزئی"};
const paymentLabels:Record<string,string>={initiated:"آغازشده",pending:"در انتظار",succeeded:"موفق",failed:"ناموفق",cancelled:"لغوشده",refunded:"بازپرداخت‌شده",partially_refunded:"بازپرداخت جزئی"};
const shipmentLabels:Record<string,string>={pending:"ثبت اولیه",ready:"آماده ارسال",shipped:"ارسال‌شده",delivered:"تحویل‌شده",returned:"مرجوع‌شده",cancelled:"لغوشده"};
const nextStatus:Record<string,string|undefined>={paid:"processing",pending_payment:"cancelled"};
const nextLabel:Record<string,string>={processing:"شروع آماده‌سازی",shipped:"ثبت ارسال",delivered:"ثبت تحویل",cancelled:"لغو سفارش"};
const pageSize=20;

export function AdminOrders(){
  const [creating,setCreating]=useState(false);
  const [printRequest,setPrintRequest]=useState<{ids:string[];mode:"pick"|"labels"}>();
  const [selectedOrders,setSelectedOrders]=useState<string[]>([]);
  const [checked,setChecked]=useState<StockSelection>({});
  const [page,setPage]=useState<Page<OrderSummary>>({items:[],total:0,limit:pageSize,offset:0});
  const [offset,setOffset]=useState(0);const [query,setQuery]=useState("");const [status,setStatus]=useState("");const [payment,setPayment]=useState("");
  const [selected,setSelected]=useState<OrderDetail>();const [busy,setBusy]=useState(false);const [message,setMessage]=useState("");
  const [shipmentDraft,setShipmentDraft]=useState<{carrier:string;tracking_code:string;status:string}>();
  const [shipmentDirty,setShipmentDirty]=useState(false);
  useNavigationGuard(shipmentDirty,busy);
  function closeDetail(){if(!busy&&(!shipmentDirty||confirm("تغییرات ارسال ذخیره نشده است. پرونده بسته شود؟"))){setSelected(undefined);setShipmentDraft(undefined);setShipmentDirty(false)}}
  const canManage = useAdminPermissions().includes("orders.write");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [listError,setListError] = useState("");
  const listRequest = useRef(0);
  const detailRequest = useRef(0);
  const drawer=useRef<HTMLDialogElement>(null);
  const selectedId=selected?.id;
  useEffect(()=>{if(selectedId&&!drawer.current?.open)drawer.current?.showModal()},[selectedId]);
  const filters={q:search,status,payment_status:payment};
  function applyFilters(values:AdminFilters) {
    setQuery(values.q || "");setSearch(values.q || "");
    setStatus(Object.hasOwn(orderLabels,values.status) ? values.status : "");
    setPayment(Object.hasOwn(paymentLabels,values.payment_status) ? values.payment_status : "");
    setOffset(0);
  }
  const urlReady=useAdminListUrl({...filters,page:String(offset/pageSize+1)},values=>{
    applyFilters(values);
    const parsed=Number(values.page);
    setOffset(Number.isInteger(parsed)&&parsed>0&&parsed<=5000001?(parsed-1)*pageSize:0);
  });
  const load = useCallback(async () => {
    if(!urlReady)return;
    const request = ++listRequest.current;
    setLoading(true);
    setListError("");
    const params = new URLSearchParams({limit:String(pageSize),offset:String(offset)});
    if (search) params.set("q",search);
    if (status) params.set("status",status);
    if (payment) params.set("payment_status",payment);
    try {
      const result = await api<Page<OrderSummary>>(`/admin/orders?${params}`);
      if (request === listRequest.current) setPage(result);
    } catch (error) {
      if (request === listRequest.current) setListError(error instanceof Error ? error.message : "دریافت سفارش‌ها انجام نشد.");
    } finally {
      if (request === listRequest.current) setLoading(false);
    }
  }, [offset,search,status,payment,urlReady]);
  useEffect(()=>{setSelectedOrders([])},[offset,search,status,payment]);
  useEffect(() => { void load(); return () => { listRequest.current++; }; }, [load]);
  useEffect(()=>()=>{detailRequest.current++},[]);
  useEffect(()=>{if(!urlReady)return;const id=new URLSearchParams(location.search).get("order");if(id)void open(id)},[urlReady]);
  async function open(id:string) {
    if(busy||(shipmentDirty&&!confirm("تغییرات ارسال فعلی کنار گذاشته شود؟")))return;
    setShipmentDraft(undefined);setShipmentDirty(false);
    setChecked({});
    const request = ++detailRequest.current;
    try {
      const order = await api<OrderDetail>(`/admin/orders/${id}`);
      if (request === detailRequest.current) { setSelected(order); setMessage(""); }
    } catch (error) {
      if (request === detailRequest.current) setMessage(error instanceof Error ? error.message : "دریافت جزئیات سفارش انجام نشد.");
    }
  }
  async function changeStatus(target:string){if(!selected || !canManage || busy)return;setBusy(true);try{const reason=target==="cancelled"?"لغو توسط اپراتور":"تغییر مرحله توسط اپراتور";const item=await api<OrderDetail>(`/admin/orders/${selected.id}`,{method:"PATCH",body:JSON.stringify({status:target,reason})});setSelected(item);setMessage("وضعیت سفارش به‌روزرسانی شد.");await load()}catch(error){setMessage(error instanceof Error?error.message:"تغییر وضعیت انجام نشد.")}finally{setBusy(false)}}
  async function saveShipment(event:FormEvent<HTMLFormElement>){event.preventDefault();if(!selected || !canManage || busy)return;const form=new FormData(event.currentTarget);setBusy(true);try{const item=await api<OrderDetail>(`/admin/orders/${selected.id}/shipment`,{method:"PUT",body:JSON.stringify({checked,carrier:form.get("carrier"),tracking_code:form.get("tracking_code"),status:form.get("status")})});setSelected(item);setShipmentDraft(undefined);setShipmentDirty(false);setMessage("اطلاعات ارسال ذخیره شد.");await load()}catch(error){setMessage(error instanceof Error?error.message:"ثبت ارسال انجام نشد.")}finally{setBusy(false)}}
  const currentShipment=selected?.shipments[0];const target=selected?nextStatus[selected.status]:undefined;
  const shipmentStates = selected?.allowed_shipment_statuses ?? Object.keys(shipmentLabels);
  const shippingForm=shipmentDraft??{carrier:currentShipment?.carrier||"",tracking_code:currentShipment?.tracking_code||"",status:shipmentStates.includes(currentShipment?.status??"")?currentShipment!.status:shipmentStates[0]??""};
  return <section id="orders" className="orders-workspace">
    <div className="inventory-register">
      <div className="inventory-register-head"><h1>فهرست سفارش‌ها</h1><div className="admin-order-head-actions"><span>{page.total.toLocaleString("fa-IR")} سفارش</span>{canManage&&<button type="button" className="inventory-primary" onClick={()=>setCreating(true)}><Plus size={16} aria-hidden="true"/>ثبت سفارش</button>}</div></div>
      <form className="inventory-filters order-filters" onSubmit={event=>{event.preventDefault();const term=toLatinDigits(query.trim());const next=/^09\d{9}$/.test(term)?"+98"+term.slice(1):term;setMessage("");if(offset===0 && next===search)void load();setSearch(next);setOffset(0)}}>
        <label className="inventory-search"><Search size={17} aria-hidden="true"/><input aria-label="جست‌وجوی سفارش" value={query} onChange={event=>setQuery(event.target.value)} placeholder="شماره سفارش، نام یا موبایل"/></label>
        <select aria-label="وضعیت سفارش" value={status} onChange={event=>{setStatus(event.target.value);setOffset(0)}}><option value="">همه وضعیت‌ها</option>{Object.entries(orderLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
        <select aria-label="وضعیت پرداخت" value={payment} onChange={event=>{setPayment(event.target.value);setOffset(0)}}><option value="">همه پرداخت‌ها</option>{Object.entries(paymentLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
        <button className="inventory-primary">جست‌وجو</button>
        {(query||search||status||payment)&&<button className="secondary" type="button" onClick={()=>applyFilters({})}>پاک‌کردن فیلترها</button>}
      </form>
      <div className="admin-order-tools">
        <button className="admin-order-queue secondary" type="button" aria-pressed={status==="processing"} onClick={()=>{setStatus(status==="processing"?"":"processing");setOffset(0)}}><ClipboardList size={16} aria-hidden="true"/>سفارش‌های در حال آماده‌سازی</button>
        <AdminSavedViews section="orders" filters={filters} apply={applyFilters}/>
      </div>
      <div className="admin-order-recall"><RecallSearch/></div>
      {selectedOrders.length>0&&<div className="admin-order-preparation">
        <span>{selectedOrders.length.toLocaleString("fa-IR")} سفارش انتخاب شده</span>
        <div>
          <button className="secondary" type="button" onClick={()=>setPrintRequest({ids:[...selectedOrders],mode:"pick"})}><Printer size={16} aria-hidden="true"/>فهرست جمع‌آوری اقلام</button>
          <button className="secondary" type="button" onClick={()=>setPrintRequest({ids:[...selectedOrders],mode:"labels"})}><Tag size={16} aria-hidden="true"/>برچسب گیرنده</button>
        </div>
      </div>}
      {message&&<p role="status" className="inventory-feedback">{message}</p>}
      {loading ? <p className="inventory-empty" role="status">در حال دریافت سفارش‌ها…</p> : listError ? <p className="inventory-feedback" role="alert">{listError} <button type="button" onClick={()=>void load()}>تلاش دوباره</button></p> : page.items.length ? <div className="inventory-table-scroll"><table>
        <thead><tr><th scope="col"><input type="checkbox" aria-label="انتخاب همه سفارش‌های این صفحه" checked={page.items.length>0&&page.items.every(order=>selectedOrders.includes(order.id))} onChange={event=>setSelectedOrders(event.target.checked?page.items.map(order=>order.id):[])}/></th><th scope="col">سفارش و مشتری</th><th scope="col">وضعیت سفارش</th><th scope="col">پرداخت</th><th scope="col">مبلغ</th><th scope="col">تاریخ ثبت</th><th scope="col">عملیات</th></tr></thead>
        <tbody>{page.items.map(order=><tr key={order.id} data-selected={selected?.id===order.id}>
          <td><input type="checkbox" aria-label={`انتخاب سفارش ${order.number}`} checked={selectedOrders.includes(order.id)} onChange={event=>setSelectedOrders(ids=>event.target.checked?[...ids,order.id]:ids.filter(id=>id!==order.id))}/></td>
          <td><strong>{order.number.toLocaleString("fa-IR")}</strong><small>{order.customer_name||order.customer_phone}</small></td>
          <td><span className="order-status-chip" data-status={order.status}>{orderLabels[order.status]||order.status}</span></td>
          <td>{paymentLabels[order.payment_status]||order.payment_status}</td>
          <td>{formatPrice(order.total_rial)}</td>
          <td><time>{new Intl.DateTimeFormat("fa-IR-u-ca-persian",{dateStyle:"medium"}).format(new Date(order.created_at))}</time></td>
          <td><button type="button" className="inventory-row-action" disabled={busy} onClick={()=>void open(order.id)}>پرونده <ArrowUpLeft size={15} aria-hidden="true"/></button></td>
        </tr>)}</tbody>
      </table></div> : <p className="inventory-empty">سفارشی مطابق فیلترها پیدا نشد.</p>}
      {!loading&&!listError&&page.total>pageSize&&<div className="inventory-pagination">
        <span>صفحه {(Math.floor(offset/pageSize)+1).toLocaleString("fa-IR")} از {Math.ceil(page.total/pageSize).toLocaleString("fa-IR")}</span>
        <div><button type="button" disabled={offset===0} onClick={()=>setOffset(value=>Math.max(0,value-pageSize))}>قبلی</button><button type="button" disabled={offset+pageSize>=page.total} onClick={()=>setOffset(value=>value+pageSize)}>بعدی</button></div>
      </div>}
    </div>
    {selected&&<dialog className="admin-order-drawer" ref={drawer} aria-label="پرونده سفارش" onCancel={event=>{event.preventDefault();if(!busy)closeDetail()}}><div className="admin-order-detail"><header><div><p>پرونده سفارش</p><h3>سفارش {selected.number.toLocaleString("fa-IR")}</h3></div><button type="button" disabled={busy} onClick={closeDetail}>بستن</button></header>{message&&<p className="inventory-feedback" role="status">{message}</p>}<div className="admin-order-facts"><span>مشتری<b>{selected.customer_name||"بدون نام"}</b><bdi dir="ltr">{selected.customer_phone}</bdi></span><span>وضعیت<b>{orderLabels[selected.status]||selected.status}</b></span><span>پرداخت<b>{paymentLabels[selected.payment_status]||selected.payment_status}</b></span><span>جمع کل<b>{formatPrice(selected.total_rial)}{selected.wallet_rial>0&&<small> · کیف پول {formatPrice(selected.wallet_rial)} · درگاه {formatPrice(selected.total_rial-selected.wallet_rial)}</small>}</b></span></div>
      {canManage&&selected.is_manual&&<AdminOrderPaymentLink orderId={selected.id}/>}
      <EntityChangeHistory key={selected.id} kind="order" id={selected.id} revision={busy ? "saving" : "ready"}/>
      <div className="admin-order-columns"><section><h4>اقلام سفارش</h4>{selected.items.map(item=><article className="admin-order-item" key={item.id}><span><b>{item.product_name}</b><small>{item.variant_title} · <bdi dir="ltr">{item.sku}</bdi></small></span><span>{item.quantity.toLocaleString("fa-IR")} × {formatPrice(item.unit_price_rial)}</span></article>)}<div className="admin-totals"><span>کالاها <b>{formatPrice(selected.subtotal_rial)}</b></span><span>ارسال <b>{selected.shipping_pay_on_delivery?"پس‌کرایه؛ پرداخت توسط مشتری هنگام تحویل":formatPrice(selected.shipping_rial)}</b></span><span>تخفیف <b>{formatPrice(selected.discount_rial)}</b></span></div><h4>نشانی تحویل</h4><address>{selected.address.recipient_name}<br/>{selected.address.province}، {selected.address.city}، {selected.address.address}<br/><bdi dir="ltr">{selected.address.phone} · {selected.address.postal_code}</bdi></address>{selected.customer_note&&<p className="admin-note">یادداشت مشتری: {selected.customer_note}</p>}</section>
        <section><h4>ارسال و پیگیری</h4>
          <PickList key={selected.id} id={selected.id} canPick={canManage&&["paid","processing"].includes(selected.status)} onSelect={setChecked}/>{currentShipment && <dl className="ops-shipping-summary"><div><dt>شرکت حمل</dt><dd>{currentShipment.carrier || "ثبت نشده"}</dd></div><div><dt>رهگیری</dt><dd><bdi dir="ltr">{currentShipment.tracking_code || "—"}</bdi></dd></div><div><dt>وضعیت مرسوله</dt><dd>{shipmentLabels[currentShipment.status] || currentShipment.status}</dd></div></dl>}
          {!currentShipment && <p>هنوز مرسوله‌ای ثبت نشده است.</p>}
          {canManage && target&&<button className="admin-primary" disabled={busy} onClick={()=>void changeStatus(target)}>{nextLabel[target]}</button>}{canManage && selected.requires_shipping!==false && shipmentStates.length > 0 && <form key={selected.id + selected.status} className="admin-shipment-form" onChange={()=>setShipmentDirty(true)} onSubmit={saveShipment}><AdminDraftRecovery id={`shipment:${selected.id}`} label="ارسال سفارش" value={shippingForm} baseline={currentShipment} dirty={shipmentDirty} enabled={canManage} busy={busy} restore={v=>{setShipmentDraft(v);setShipmentDirty(true)}}/><label>شرکت حمل<input name="carrier" value={shippingForm.carrier} onChange={e=>setShipmentDraft({...shippingForm,carrier:e.target.value})} placeholder="پست، تیپاکس…"/></label><label>کد رهگیری<input name="tracking_code" dir="ltr" value={shippingForm.tracking_code} onChange={e=>setShipmentDraft({...shippingForm,tracking_code:e.target.value})}/></label><label>وضعیت<select name="status" value={shippingForm.status} onChange={e=>setShipmentDraft({...shippingForm,status:e.target.value})}>{shipmentStates.map(value=><option key={value} value={value}>{shipmentLabels[value] ?? value}</option>)}</select></label><button disabled={busy}>ذخیره اطلاعات ارسال</button></form>}{selected.has_fulfillments&&<OrderFulfillments key={selected.id} id={selected.id} changed={()=>void open(selected.id)}/>}<h4>تلاش‌های پرداخت</h4>{selected.payments.length?selected.payments.map(item=><article className="admin-payment" key={item.id}><span><b>{item.provider}</b><em data-status={item.status}>{paymentLabels[item.status]||item.status}</em></span><span>{formatPrice(item.amount_rial)}</span><small dir="ltr">{item.reference_number||item.authority}</small></article>):<p>تلاشی برای پرداخت ثبت نشده است.</p>}<h4>تاریخچه وضعیت</h4><ol className="admin-timeline">{selected.history.map((item,index)=><li key={`${item.created_at}-${index}`}><b>{orderLabels[item.to_status]||item.to_status}</b><small>{item.reason||item.actor||"ثبت سیستمی"}</small><time>{new Intl.DateTimeFormat("fa-IR-u-ca-persian",{dateStyle:"short",timeStyle:"short"}).format(new Date(item.created_at))}</time></li>)}</ol></section></div></div></dialog>}
    {creating&&<AdminManualOrder close={()=>setCreating(false)} created={()=>void load()} openOrder={id=>{setCreating(false);void open(id)}}/>}
    {printRequest&&<AdminOrderPrint ids={printRequest.ids} mode={printRequest.mode} close={()=>setPrintRequest(undefined)}/>}
  </section>;
}
