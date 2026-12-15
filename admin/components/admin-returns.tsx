"use client";
import {useNavigationGuard} from "./admin-navigation-guard";

import {FormEvent,useCallback,useEffect,useRef,useState} from "react";
import {PackageCheck,RotateCcw} from "lucide-react";
import {useAdminPermissions} from "./admin-shell";
import {api} from "@/lib/api";
import {AdminMoneyInput} from "./admin-money-input";
import {formatToman,formatPrice} from "@/lib/format";
import type {ReturnRequest} from "@/lib/types";

type Page={items:ReturnRequest[];total:number;limit:number;offset:number};
const labels:Record<string,string>={requested:"در انتظار بررسی",approved:"تأییدشده",rejected:"ردشده",received:"دریافت‌شده",completed:"تکمیل‌شده",cancelled:"لغوشده"};

import type {StockSelection} from "@/lib/types";
export function AdminReturns(){
  const[page,setPage]=useState<Page>({items:[],total:0,limit:25,offset:0});const[status,setStatus]=useState("");const[selected,setSelected]=useState<ReturnRequest>();const[restock,setRestock]=useState(true);const[busy,setBusy]=useState(false);const[message,setMessage]=useState("");
  const [refundDirty,setRefundDirty]=useState(false);
  useNavigationGuard(refundDirty,busy);
  const mayDiscard=()=>!busy&&(!refundDirty||confirm("اطلاعات بازپرداخت ذخیره نشده است. آن‌ها را کنار می‌گذارید؟"));
  const permissions = useAdminPermissions();
  const canTransition = permissions.includes("returns.write");
  const [checked,setChecked]=useState<StockSelection>({});
  const canRefund = permissions.includes("refunds.write");
  useEffect(()=>{setStatus(new URLSearchParams(window.location.search).get("status") ?? "")},[]);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const requestVersion = useRef(0);
  const refundAttempt = useRef<{payload:string;key:string} | undefined>(undefined);
  const load = useCallback(async () => {
    const request = ++requestVersion.current;
    setLoading(true);
    setLoadError("");
    try {
      const params = new URLSearchParams({limit:"25",offset:String(offset),status});
      const result = await api<Page>(`/admin/returns?${params}`);
      if (request !== requestVersion.current) return;
      if (offset && !result.items.length && offset >= result.total) {
        setOffset(Math.max(0, Math.floor((result.total - 1) / 25) * 25));
        return;
      }
      setPage(result);
    } catch (error) {
      if (request === requestVersion.current) setLoadError(error instanceof Error ? error.message : "دریافت مرجوعی‌ها انجام نشد.");
    } finally {
      if (request === requestVersion.current) setLoading(false);
    }
  }, [offset,status]);
  useEffect(() => { void load(); return () => { requestVersion.current++; }; }, [load]);
  function moveTo(next:number) {
    if(!mayDiscard())return;
    setRefundDirty(false);
    setOffset(next);
    setSelected(undefined);
    setMessage("");
  }
  async function transition(target:string){if(!selected || !canTransition || busy||!mayDiscard())return;setBusy(true);setMessage("");try{const updated=await api<ReturnRequest>(`/admin/returns/${selected.id}`,{method:"PATCH",body:JSON.stringify({status:target,checked,restock:target==="received"&&restock})});setSelected(updated);setRefundDirty(false);setMessage("مرحله مرجوعی به‌روزرسانی شد.");await load()}catch(error){setMessage(error instanceof Error?error.message:"تغییر مرحله انجام نشد.")}finally{setBusy(false)}}
  async function refund(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !canRefund || busy) return;
    const form = new FormData(event.currentTarget);
    const values = {to_wallet:form.get("destination")==="wallet",amount_rial:Number(form.get("amount")),status:form.get("status"),provider_reference:String(form.get("reference") ?? "").trim()};
    if(!Number.isSafeInteger(values.amount_rial)||values.amount_rial<1||values.amount_rial>remaining){
      setMessage("مبلغ بازپرداخت را با ماندهٔ مجاز بررسی کنید.");return;
    }
    const payload = JSON.stringify([selected.id,values]);
    if (refundAttempt.current?.payload !== payload) refundAttempt.current = {payload,key:crypto.randomUUID()};
    setBusy(true);
    setMessage("");
    try {
      const updated = await api<ReturnRequest>(`/admin/returns/${selected.id}/refunds`, {
        method:"POST",body:JSON.stringify({...values,idempotency_key:refundAttempt.current.key}),
      });
      refundAttempt.current = undefined;setRefundDirty(false);
      setSelected(updated);
      setMessage("نتیجه بازپرداخت ثبت شد.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "ثبت بازپرداخت انجام نشد.");
    } finally {
      setBusy(false);
    }
  }
  const succeeded=selected?.refunds.filter(item=>item.status==="succeeded").reduce((sum,item)=>sum+item.amount_rial,0)||0;const pending = selected?.refunds.filter(item=>item.status==="pending").reduce((sum,item)=>sum+item.amount_rial,0) ?? 0;
  const remaining=Math.max(0,(selected?.max_refundable_rial||0)-succeeded-pending);
  return <section id="returns" className="admin-returns"><div className="admin-section-title"><div><span>خدمات پس از فروش</span><h2>مرجوعی و بازپرداخت</h2><p>درخواست مشتری، دریافت کالا، بازگشت موجودی و نتیجه بازپرداخت را یک‌جا مدیریت کنید.</p></div><RotateCcw aria-hidden="true"/></div><div className="return-filter"><label>وضعیت<select value={status} disabled={busy} onChange={event=>{if(!mayDiscard())return;setRefundDirty(false);setStatus(event.target.value);setOffset(0);setSelected(undefined);}}><option value="">همه درخواست‌ها</option>{Object.entries(labels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><span>{page.total.toLocaleString("fa-IR")} درخواست</span></div><p role="status" className="admin-message">{message}</p>
    <div className="return-admin-layout"><div className="return-admin-list" aria-busy={loading}>{loading ? <p className="analytics-empty" role="status">در حال دریافت درخواست‌ها…</p> : loadError ? <p role="alert">{loadError} <button type="button" onClick={()=>void load()}>تلاش دوباره</button></p> : page.items.map(item=><button key={item.id} className={selected?.id===item.id?"selected":""} disabled={busy} aria-pressed={selected?.id===item.id} onClick={()=>{if(!mayDiscard())return;setRefundDirty(false);setChecked({});setSelected(item);setRestock(true);setMessage("");}}><span><b>سفارش {item.order_number.toLocaleString("fa-IR")}</b><small>{item.customer_name||item.customer_phone}</small></span><em data-status={item.status}>{labels[item.status]||item.status}</em><time>{new Intl.DateTimeFormat("fa-IR-u-ca-persian",{dateStyle:"medium"}).format(new Date(item.created_at))}</time></button>)}{!loadError&&!loading&&!page.items.length&&<p className="analytics-empty">درخواستی با این وضعیت وجود ندارد.</p>}
      {!loadError && !loading && page.total > page.limit && <nav className="inventory-pagination" aria-label="صفحه‌های مرجوعی"><span>صفحه {(Math.floor(offset/page.limit)+1).toLocaleString("fa-IR")} از {Math.ceil(page.total/page.limit).toLocaleString("fa-IR")}</span><div>
        <button type="button" disabled={busy || offset===0} onClick={()=>moveTo(offset-page.limit)}>قبلی</button>
        <button type="button" disabled={busy || offset+page.limit>=page.total} onClick={()=>moveTo(offset+page.limit)}>بعدی</button>
      </div></nav>}</div>
      {!selected && <div className="ops-unselected"><RotateCcw aria-hidden="true"/><h3>پرونده مرجوعی</h3><p>برای دیدن اقلام، دلیل مرجوعی و سوابق بازپرداخت، یک درخواست را انتخاب کنید.</p></div>}
      {selected&&<article key={selected.id} className="return-admin-detail"><header><div><small>پرونده مرجوعی</small><h3>سفارش {selected.order_number.toLocaleString("fa-IR")}</h3></div><em data-status={selected.status}>{labels[selected.status]||selected.status}</em></header><p className="return-reason">{selected.reason}</p>{!!selected.received_codes?.length&&<section><h4>شناسه‌های دریافت‌شده در این مرجوعی</h4>{selected.received_codes.map(row=><p key={row.sku+row.code}><bdi>{row.sku} · {row.code}</bdi> × {row.quantity} · {row.restocked?"بازگشت به موجودی فروش":"خارج از موجودی فروش"}</p>)}</section>}<div className="return-items">{selected.items.map(item=><div key={item.order_item_id}><span><b>{item.product_name}</b><small><bdi dir="ltr">{item.sku}</bdi> · {item.variant_title}</small></span><span>{item.quantity.toLocaleString("fa-IR")} × {formatPrice(item.unit_price_rial)}</span></div>)}</div><dl className="ops-shipping-summary"><div><dt>ارزش اقلام مرجوعی</dt><dd>{formatToman(selected.max_refundable_rial)}</dd></div><div><dt>بازپرداخت موفق</dt><dd>{formatToman(succeeded)}</dd></div><div><dt>مانده از سقف اقلام</dt><dd>{formatToman(remaining)}</dd></div></dl>
        {canTransition&&selected.status==="requested"&&<div className="return-actions"><button disabled={busy} onClick={()=>void transition("approved")}>تأیید درخواست</button><button className="danger" disabled={busy} onClick={()=>void transition("rejected")}>رد درخواست</button></div>}
        {canTransition&&selected.status==="approved"&&<div className="return-receive">{selected.stock_trace?.filter(l=>selected.items.some(i=>i.order_item_id===l.item)).map(l=><label key={l.item+l.stock}>تعداد دریافتی از {l.name} · <bdi>{l.code}</bdi> {l.expired&&" (منقضی)"}<input type="number" min="0" max={l.quantity-l.returned} value={checked[l.item]?.[l.stock]||0} onChange={e=>setChecked({...checked,[l.item]:{...checked[l.item],[l.stock]:Number(e.target.value)}})}/></label>)}<label><input type="checkbox" checked={restock} onChange={event=>setRestock(event.target.checked)}/> کالاهای سالم به موجودی برگردند</label><button disabled={busy} onClick={()=>void transition("received")}><PackageCheck/> ثبت دریافت فیزیکی</button></div>}
        {selected.status==="received"&&<>{canRefund && remaining>0 && <form key={selected.id+":"+remaining} className="refund-form" onChange={()=>setRefundDirty(true)} onSubmit={refund}><h4>ثبت نتیجه بازپرداخت</h4><label>مبلغ بازپرداخت<AdminMoneyInput label="مبلغ بازپرداخت" name="amount" min={1} max={remaining} defaultValue={remaining} required/></label><label>نتیجه<select name="status"><option value="succeeded">موفق</option><option value="failed">ناموفق</option></select></label><label>مقصد بازپرداخت<select name="destination"><option value="external">پرداخت خارج از کیف پول</option><option value="wallet">اعتبار کیف پول مشتری</option></select></label><label>شماره پیگیری پرداخت خارجی<input name="reference" dir="ltr" placeholder="REF-..."/></label><button disabled={busy||remaining===0}>ثبت بازپرداخت</button></form>}{canTransition&&succeeded>0&&<button className="complete-return" disabled={busy} onClick={()=>void transition("completed")}>تکمیل پرونده مرجوعی</button>}</>}
        {!!selected.refunds.length&&<div className="return-refunds"><h4>سوابق بازپرداخت</h4>{selected.refunds.map(item=><p key={item.id}><span>{formatPrice(item.amount_rial)}</span><em data-status={item.status}>{item.status==="succeeded"?"موفق":item.status==="pending"?"در انتظار":"ناموفق"}</em><bdi dir="ltr">{item.provider_reference}</bdi></p>)}</div>}
      </article>}
    </div>
  </section>
}
