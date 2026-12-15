"use client";
import {AdminDraftRecovery} from "./admin-draft-recovery";

import { AdminSavedViews, useAdminListUrl, type AdminFilters } from "./admin-saved-views";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUpLeft, Boxes, ChevronLeft, ChevronRight, Package, Search, X } from "lucide-react";
import { useAdminPermissions } from "./admin-shell";
import {useMayLeave,useNavigationGuard} from "./admin-navigation-guard";
import {parseCatalogNumber} from "@/lib/catalog-money";
import { api } from "@/lib/api";

import {StockReceipts} from "./stock-trace";
import {BulkStock} from "./bulk-stock";
type Inventory = {
  tracking_mode:string; weighted:boolean; variant_id: string; product_name: string; variant_title: string; sku: string;
  on_hand: number; reserved: number; available: number;
};
type Movement = { id: number; delta: number; reason: string; created_at: string };
type Page = { items: Inventory[]; total: number };
const pageSize = 25;
const number = new Intl.NumberFormat("fa-IR");
const date = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "short", timeStyle: "short" });

const movementLabels: Record<string,string> = {
  sale: "فروش کالا", catalog_import: "ورود گروهی کالا", return_received: "دریافت کالای مرجوعی",
  admin_initial_stock: "موجودی اولیه", admin_stock_adjustment: "اصلاح موجودی",
};

export function AdminInventory() {
  const canAdjust = useAdminPermissions().includes("catalog.write");
  const mayLeave=useMayLeave();
  const [page, setPage] = useState<Page>();
  const [offset, setOffset] = useState(0);
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [low, setLow] = useState(false);
  const [outOfStock,setOutOfStock]=useState(false);
  const [selected, setSelected] = useState<Inventory>();
  const [movements, setMovements] = useState<Movement[]>();
  const [message, setMessage] = useState("");
  const [success,setSuccess]=useState("");
  const [detailMessage, setDetailMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const filters = {q: submittedQuery, low_stock: low ? "true" : "", out_of_stock: outOfStock ? "true" : ""};
  function applyFilters(values: AdminFilters) {
    setQuery(values.q || ""); setSubmittedQuery(values.q || "");
    setLow(values.low_stock === "true"); setOutOfStock(values.out_of_stock === "true"); setOffset(0);
  }
  const urlReady = useAdminListUrl({...filters, page:String(offset/pageSize+1)}, values => {
    applyFilters(values);
    const parsed=Number(values.page);
    setOffset(Number.isInteger(parsed) && parsed>0 && parsed<=4001 ? (parsed-1)*pageSize : 0);
  });
  const openedVariant=useRef("");
  const selectedId = selected?.variant_id;
  const detailRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selectedId && window.matchMedia("(max-width: 1259px)").matches) {
      detailRef.current?.scrollIntoView({ block: "start" });
    }
  }, [selectedId]);

  useEffect(() => {
    const controller = new AbortController();
    if (!urlReady) return;
    const params = new URLSearchParams({ limit: String(pageSize), offset: String(offset), low_stock: String(low), out_of_stock: String(outOfStock) });
    if (submittedQuery) params.set("q", submittedQuery);
    setLoading(true);
    setPage(undefined);
    setMessage("");
    api<Page>(`/admin/inventory?${params}`, { signal: controller.signal })
      .then(result => {
        if(controller.signal.aborted)return;
        setPage(result);
        const target=new URLSearchParams(location.search).get("variant");
        if(!target||target===openedVariant.current)return;
        const match=result.items.find(item=>item.variant_id===target);
        if(match){
          openedVariant.current=target;
          setSelected(match);
        }
      })
      .catch(error => { if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : "دریافت موجودی انجام نشد."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [offset, submittedQuery, low, outOfStock, version, urlReady]);

  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    setMovements(undefined);
    api<Movement[]>(`/admin/inventory/${encodeURIComponent(selectedId)}/movements`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setMovements(result); })
      .catch(error => {
        if (!controller.signal.aborted) {
          setMovements([]);
          setDetailMessage(error instanceof Error ? error.message : "دریافت گردش موجودی انجام نشد.");
        }
      });
    return () => controller.abort();
  }, [selectedId, version]);

  async function adjust(delta:number,reason:string) {
    if (!canAdjust || !selectedId || busy) return false;
    setBusy(true);
    setDetailMessage("");
    try {
      const updated = await api<Inventory>(`/admin/inventory/${encodeURIComponent(selectedId)}/adjustments`, {
        method: "POST", body: JSON.stringify({ delta, reason, previous_stock:selected?.on_hand }),
      });
      setSelected(updated);
      setDetailMessage("اصلاح موجودی ثبت شد.");
      setVersion(current => current + 1);
      return true;
    } catch (error) {
      setDetailMessage(error instanceof Error ? error.message : "اصلاح موجودی انجام نشد.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const items = page?.items ?? [];
  const total = page?.total ?? 0;
  // Different package sizes can draw from the same bin.
  const counted=items.filter(item=>!item.weighted);
  const hasWeighted=counted.length!==items.length;

  return <section className="inventory-workspace" aria-label="مدیریت موجودی">
    <div className="inventory-summary">
      <div><Boxes aria-hidden="true"/><span>تنوع‌های یافت‌شده</span><strong>{page ? number.format(total) : "—"}</strong></div>
      <div><Package aria-hidden="true"/><span>{hasWeighted?"قابل فروش غیر‌وزنی":"قابل فروش در این صفحه"}</span><strong>{page ? number.format(counted.reduce((sum, item) => sum + item.available, 0)) : "—"}</strong></div>
      <div><Package aria-hidden="true"/><span>{hasWeighted?"رزرو غیر‌وزنی":"رزروشده در این صفحه"}</span><strong>{page ? number.format(counted.reduce((sum, item) => sum + item.reserved, 0)) : "—"}</strong></div>
    </div>
    {hasWeighted&&<p>تعداد بسته‌های وزنی از موجودی مشترک محاسبه می‌شود. برای جلوگیری از شمارش تکراری، این بسته‌ها در جمع بالای صفحه نیامده‌اند.</p>}
    <div className="inventory-split" data-detail={Boolean(selected)}>
      <div className="inventory-register" aria-busy={loading}>
        <AdminSavedViews section="inventory" filters={filters} apply={applyFilters}/>
        <form className="inventory-filters" onSubmit={event => { event.preventDefault(); setOffset(0); setSubmittedQuery(query.trim()); }}>
          <label className="inventory-search"><Search size={17} aria-hidden="true"/>
            <input value={query} onChange={event => setQuery(event.target.value)} placeholder="نام، مدل، SKU یا بارکد" aria-label="جست‌وجوی نام، مدل، SKU یا بارکد"/>
          </label>
          <label className="inventory-toggle"><input type="checkbox" checked={low} onChange={event => { setLow(event.target.checked); setOffset(0); }}/> فقط کم‌موجود</label>
          <label className="inventory-toggle"><input type="checkbox" checked={outOfStock} onChange={event=>{setOutOfStock(event.target.checked);setOffset(0)}}/> فقط ناموجود</label>
          <button className="inventory-primary">جست‌وجو</button>
          {(submittedQuery||query||low||outOfStock)&&<button type="button" className="secondary" onClick={()=>applyFilters({})}>پاک‌کردن فیلترها</button>}
        </form>
        {success&&<p className="inventory-feedback" role="status">{success}</p>}
        {message && <p className="inventory-feedback" role="alert">{message} <button type="button" onClick={()=>setVersion(v=>v+1)}>تلاش دوباره</button></p>}
        {loading && !page ? <p className="inventory-empty" role="status">در حال دریافت موجودی…</p> :
          page && items.length === 0 ? <p className="inventory-empty">کالایی مطابق فیلترها پیدا نشد.</p> :
          items.length > 0 && <div className="inventory-table-scroll"><table>
            <thead><tr><th scope="col">کالا و تنوع</th><th scope="col">کل</th><th scope="col">رزرو</th><th scope="col">قابل فروش</th><th scope="col">عملیات</th></tr></thead>
            <tbody>{items.map(item => <tr key={item.variant_id} data-selected={selectedId === item.variant_id}>
              <td><strong>{item.product_name}</strong><small>{item.weighted&&"وزنی · "}{item.variant_title} · <bdi dir="ltr">{item.sku}</bdi></small></td>
              <td>{number.format(item.on_hand)}</td>
              <td>{number.format(item.reserved)}</td>
              <td><span className="inventory-availability" data-empty={item.available <= 0}>{number.format(item.available)}</span></td>
              <td><button type="button" disabled={busy} className="inventory-row-action"
                aria-label={`جزئیات موجودی ${item.product_name} ${item.sku}`}
                onClick={() => { if(selectedId===item.variant_id||!mayLeave())return; setSuccess("");setDetailMessage(""); setSelected(item); }}>
                جزئیات <ArrowUpLeft size={15} aria-hidden="true"/>
              </button></td>
            </tr>)}</tbody>
          </table></div>}
        {total > pageSize && <div className="inventory-pagination">
          <span>صفحه {number.format(Math.floor(offset / pageSize) + 1)} از {number.format(Math.ceil(total / pageSize))}</span>
          <div>
            <button type="button" aria-label="صفحه قبل" disabled={loading || offset === 0} onClick={() => setOffset(value => Math.max(0, value - pageSize))}><ChevronRight size={17}/></button>
            <button type="button" aria-label="صفحه بعد" disabled={loading || offset + pageSize >= total} onClick={() => setOffset(value => value + pageSize)}><ChevronLeft size={17}/></button>
          </div>
        </div>}
      </div>
      {selected && <aside ref={detailRef} className="inventory-detail" aria-label="جزئیات موجودی">
        <div className="inventory-register-head">
          <div><h2>{selected.product_name}</h2><small><bdi dir="ltr">{selected.sku}</bdi></small></div>
          <button type="button" className="inventory-icon-button" aria-label="بستن جزئیات" disabled={busy} onClick={() => {if(mayLeave())setSelected(undefined)}}><X size={17}/></button>
        </div>
        <div className="inventory-detail-metrics">
          <span>کل<strong>{number.format(selected.on_hand)}</strong></span>
          <span>رزرو<strong>{number.format(selected.reserved)}</strong></span>
          <span>قابل فروش<strong>{number.format(selected.available)}</strong></span>
        </div>
        <InventoryActions key={selectedId} item={selected} canAdjust={canAdjust} busy={busy} save={adjust}
          done={notice=>{setSuccess(notice);setVersion(v=>v+1);setSelected(undefined)}}/>
        {detailMessage && <p className="inventory-feedback" role="status">{detailMessage}</p>}
        <div className="inventory-history">
          <h3>آخرین گردش‌ها</h3>
          {movements === undefined ? <p>در حال دریافت گردش‌ها…</p> : movements.length ? <ul>{movements.map(item =>
            <li key={item.id}><b data-positive={item.delta > 0}><bdi>{item.delta > 0 ? "+" : ""}{number.format(item.delta)}</bdi></b>
              <span>{movementLabels[item.reason] ?? item.reason.replace(/^admin:/, "مدیریت: ")}<small>{date.format(new Date(item.created_at))}</small></span></li>
          )}</ul> : <p>گردشی برای این تنوع ثبت نشده است.</p>}
        </div>
      </aside>}
    </div>
  </section>;
}

function InventoryActions({item,canAdjust,busy,save,done}:{
  item:Inventory;canAdjust:boolean;busy:boolean;save:(delta:number,reason:string)=>Promise<boolean>;done:(notice:string)=>void;
}){
  const [operation,setOperation]=useState("quantity");
  const mayLeave=useMayLeave();
  const tracked=!!item.tracking_mode&&item.tracking_mode!=="none";
  if(!canAdjust&&!tracked&&!item.weighted)return null;
  return <>
    {!tracked&&!item.weighted&&<div className="inventory-adjust">
      <label>عملیات انبار<select disabled={busy} value={operation} onChange={event=>{
        if(mayLeave())setOperation(event.target.value);
      }}>
        <option value="quantity">اصلاح موجودی</option>
        <option value="trace" disabled={item.reserved>0}>فعال‌سازی رهگیری کالا</option>
        <option value="weight" disabled={item.on_hand>0}>فعال‌سازی فروش وزنی</option>
      </select></label>
      {item.reserved>0&&<small>شروع رهگیری پس از تعیین تکلیف رزروها امکان‌پذیر است.</small>}
      {item.on_hand>0&&<small>برای فروش وزنی یک مدل جدید با موجودی صفر بسازید.</small>}
    </div>}
    {item.weighted||operation==="weight"
      ?<BulkStock canAdjust={canAdjust} id={item.variant_id} changed={()=>done("موجودی و قیمت وزنی ثبت شد.")}/>
      :tracked||operation==="trace"
        ?<StockReceipts onHand={item.on_hand} reserved={item.reserved} tracking={item.tracking_mode} id={item.variant_id} canWrite={canAdjust} refresh={()=>done("رسید انبار ثبت شد.")}/>
        :<QuantityAdjustment item={item} busy={busy} save={save}/>}
  </>;
}

function QuantityAdjustment({item,busy,save}:{
  item:Inventory;busy:boolean;save:(delta:number,reason:string)=>Promise<boolean>;
}){
  const [direction,setDirection]=useState("add");
  const [raw,setRaw]=useState("");
  const [reason,setReason]=useState("");
  useNavigationGuard(!!raw||!!reason,busy);
  const count=parseCatalogNumber(raw);
  const delta=(count??0)*(direction==="add"?1:-1);
  const next=item.on_hand+delta;
  const error=!count?"تعداد را به صورت عدد صحیح مثبت وارد کنید."
    :next<item.reserved?"حداکثر "+number.format(item.available)+" عدد قابل کسر است. موجودی رزروشده را نمی‌توانید کم کنید."
    :next>2147483647?"تعداد از ظرفیت انبار بیشتر است.":"";
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy||error||!reason.trim())return;
    if(await save(delta,reason.trim())){
      setRaw("");setReason("");setDirection("add");
    }
  }
  return <form className="inventory-adjust" onSubmit={submit}>
    <AdminDraftRecovery id={`product-stock:${item.variant_id}`} label="اصلاح موجودی" value={{direction,raw,reason}} baseline={{stock:item.on_hand,reserved:item.reserved}} dirty={!!raw||!!reason} busy={busy} restore={v=>{setDirection(v.direction);setRaw(v.raw);setReason(v.reason)}}/>

    <label>نوع تغییر<select disabled={busy} value={direction} onChange={e=>setDirection(e.target.value)}>
      <option value="add">افزایش موجودی</option><option value="remove">کاهش موجودی</option>
    </select></label>
    <label>تعداد تغییر<input inputMode="numeric" dir="ltr" value={raw} onChange={e=>setRaw(e.target.value)} required disabled={busy}/></label>
    {raw&&(error?<small role="alert">{error}</small>:<p role="status">موجودی از {number.format(item.on_hand)} به {number.format(next)} عدد می‌رسد.</p>)}
    <label>دلیل اصلاح<input value={reason} onChange={e=>setReason(e.target.value)} placeholder={direction==="add"?"مثلاً ورود کالا":"مثلاً خرابی کالا"} required disabled={busy}/></label>
    <button className="inventory-primary" disabled={busy||!!error||!reason.trim()}>{busy?"در حال ثبت…":"ثبت تغییر موجودی"}</button>
  </form>;
}
