"use client";
import {completeAdminDraft} from "@/lib/admin-draft-events";
import {AdminDraftRecovery} from "./admin-draft-recovery";
import {useNavigationGuard} from "./admin-navigation-guard";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, ChevronLeft, ChevronRight, Link2, Package, Plus, Search, Trash2, Truck, UserRound, X } from "lucide-react";
import { api } from "@/lib/api";
import { displayToman, formatToman, toLatinDigits } from "@/lib/format";
import type { ManualOrderResult, ShippingMethod } from "@/lib/types";
import { AdminMoneyInput } from "./admin-money-input";
import { AdminOrderPaymentLink } from "./admin-order-payment-link";

type Product = { kind?:"physical"|"digital"|"service"; requires_address?:boolean; id: string; name: string; title: string; sku: string; is_active: boolean; price_rial: number | null; on_hand: number; reserved: number };
type Line = Product & { quantity: number };

export function AdminManualOrder({ close, created, openOrder }: { close: () => void; created: () => void; openOrder: (id: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [step, setStep] = useState(0);
  const [productPage, setProductPage] = useState(0);
  const [requestKey,setRequestKey] = useState(() => crypto.randomUUID());
  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [searching, setSearching] = useState(true);
  const [searchRevision, setSearchRevision] = useState(0);
  const [searchError, setSearchError] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [province, setProvince] = useState("");
  const [methods, setMethods] = useState<ShippingMethod[]>([]);
  const [shipping, setShipping] = useState("");
  const [shippingOverride, setShippingOverride] = useState("");
  const [discount, setDiscount] = useState(0);
  const [shippingRevision, setShippingRevision] = useState(0);
  const [shippingError, setShippingError] = useState("");
  const [shippingLoading, setShippingLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<ManualOrderResult>();
  const [customer,setCustomer]=useState({recipient_name:"",phone:"",city:"",address:"",postal_code:"",note:""});
  const dirty=!result&&(lines.length>0||Object.values(customer).some(Boolean)||!!province||!!shippingOverride||!!discount);
  useNavigationGuard(dirty,busy);
  function requestClose(){if(!busy&&(!dirty||window.confirm("فرم سفارش بسته شود؟ پیش‌نویس ذخیره‌شده با بازکردن دوبارهٔ ثبت سفارش قابل بازیابی است.")))close()}
  const subtotal = lines.reduce((sum, line) => sum + (line.price_rial ?? 0) * line.quantity, 0);
  const needsShipping=lines.some(item=>!item.kind||item.kind==="physical");
  const requiresAddress=needsShipping||lines.some(item=>item.requires_address);
  const shippingPrice = !needsShipping?0:shippingOverride === "" ? methods.find(item => item.code === shipping)?.price_rial ?? 0 : Number(shippingOverride);
  const total = subtotal + shippingPrice - discount;
  const steps = ["مشتری و نشانی", "انتخاب کالا", "ارسال و پرداخت"];
  const stepIcons = [UserRound, Package, Truck];
  const productPages = Math.ceil(products.length / 4);
  const visibleProducts = products.slice(productPage * 4, productPage * 4 + 4);

  function goToStep(target: number) {
    if (target > step) {
      const inputs = form.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[data-step="${step}"] input, [data-step="${step}"] select, [data-step="${step}"] textarea`);
      for (const input of inputs ?? []) if (!input.reportValidity()) return;
      if (step === 1 && !lines.length) { setMessage("حداقل یک کالا به سفارش اضافه کنید."); return; }
    }
    setMessage("");
    setStep(target);
    dialog.current?.querySelector(".manual-order-body")?.scrollTo(0, 0);
  }

  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    setSearching(true);
    setSearchError("");
    const timer = setTimeout(() => {
      api<Product[]>(`/admin/order-products?q=${encodeURIComponent(query.trim())}`, { signal: controller.signal })
        .then(items => { if (!controller.signal.aborted) setProducts(items.filter(item => item.id && item.is_active && item.price_rial !== null && item.price_rial > 0)); })
        .catch(error => { if (!controller.signal.aborted) { setProducts([]); setSearchError(error instanceof Error ? error.message : "جست‌وجوی کالا انجام نشد."); } })
        .finally(() => { if (!controller.signal.aborted) setSearching(false); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, searchRevision]);
  useEffect(() => {
    const controller = new AbortController();
    setShippingLoading(true);
    setShippingError("");
    if(!needsShipping){setMethods([{code:"nonphysical",title:"بدون ارسال پستی",description:"تحویل فایل یا هماهنگی خدمت",price_rial:0}]);setShipping("nonphysical");setShippingLoading(false);return ()=>controller.abort()}
    const timer = setTimeout(() => {
      api<ShippingMethod[]>(`/shipping-methods?subtotal=${subtotal}&province=${encodeURIComponent(province)}`, { signal: controller.signal })
        .then(items => {
          if (controller.signal.aborted) return;
          setMethods(items);
          setShipping(current => items.some(item => item.code === current) ? current : items[0]?.code ?? "");
        })
        .catch(error => { if (!controller.signal.aborted) { setMethods([]); setShippingError(error instanceof Error ? error.message : "دریافت روش‌های ارسال انجام نشد."); } })
        .finally(() => { if (!controller.signal.aborted) setShippingLoading(false); });
    }, 150);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [subtotal, province, shippingRevision,needsShipping]);

  function add(product: Product) {
    setLines(items => {
      const current = items.find(item => item.id === product.id);
      if (current) return items.map(item => item.id === product.id ? { ...item, quantity: Math.min(item.quantity + 1, product.on_hand - product.reserved) } : item);
      return [...items, { ...product, quantity: 1 }];
    });
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || result) return;
    if (step < 2) { goToStep(step + 1); return; }
    const invalid = form.current?.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input:invalid,select:invalid,textarea:invalid");
    if (invalid) {
      setStep(Number(invalid.closest("[data-step]")?.getAttribute("data-step") ?? 0));
      requestAnimationFrame(() => invalid.reportValidity());
      return;
    }
    if (!lines.length || !shipping || !Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(discount) || discount < 0 || !Number.isSafeInteger(shippingPrice) || shippingPrice < 0) {
      setMessage("اقلام، روش ارسال و مبلغ‌های سفارش را بررسی کنید."); return;
    }
    const fields = new FormData(event.currentTarget);
    const phone = toLatinDigits(String(fields.get("phone") || "")).trim();
    const body = {
      phone,
      address: { recipient_name: fields.get("recipient_name"), phone, province, city: fields.get("city")||"", address: fields.get("address")||"", postal_code: toLatinDigits(String(fields.get("postal_code") || "")) },
      items: lines.map(item => ({ variant_id: item.id, quantity: item.quantity })),
      shipping_method: needsShipping?shipping:"nonphysical",
      shipping_rial: shippingOverride === "" ? null : shippingPrice,
      discount_rial: discount,
      note: fields.get("note"),
    };
    setBusy(true);
    setMessage("");
    try {
      const saved = await api<ManualOrderResult>("/admin/orders", { method: "POST", headers: { "Idempotency-Key": requestKey }, body: JSON.stringify(body) });
      await completeAdminDraft("manual-order:editor");setResult(saved);
      created();
    } catch (error) { setMessage(error instanceof Error ? error.message : "ثبت سفارش انجام نشد."); }
    finally { setBusy(false); }
  }

  return <dialog ref={dialog} className="admin-manual-order" aria-labelledby="manual-order-title" onCancel={event => { event.preventDefault(); if (!busy) requestClose(); }}>
    <header className="manual-order-header"><div><h2 id="manual-order-title">ثبت سفارش توسط مدیر</h2><p>{result ? "سفارش ثبت شد؛ لینک پرداخت را برای مشتری بفرستید." : "مشخصات و کالاها را وارد کنید و لینک پرداخت بسازید."}</p></div><button type="button" className="secondary" disabled={busy} aria-label="بستن ثبت سفارش" onClick={requestClose}><X size={18}/></button></header>
    <AdminDraftRecovery id="manual-order:editor" label="سفارش دستی" value={{customer,lines,province,shipping,shippingOverride,discount,step,requestKey}} baseline={null} dirty={dirty} busy={busy} restore={v=>{setCustomer(v.customer);setLines(v.lines);setProvince(v.province);setShipping(v.shipping);setShippingOverride(v.shippingOverride);setDiscount(v.discount);setStep(v.step);setRequestKey(v.requestKey)}}/>
    {result ? <div className="manual-order-success"><AdminOrderPaymentLink orderId={result.order.id} initial={result}/><button type="button" className="inventory-primary" onClick={() => openOrder(result.order.id)}>مشاهده سفارش</button></div> :
      <form ref={form} onSubmit={submit} noValidate>
        <nav className="manual-order-steps" aria-label="مراحل ثبت سفارش">{steps.map((title, index) => {
          const Icon = stepIcons[index];
          return <button key={title} type="button" disabled={busy || index > step + 1} aria-current={index === step ? "step" : undefined} onClick={() => goToStep(index)}><span>{index < step ? <Check size={16}/> : <Icon size={16}/>}</span><b>{title}</b><small>{(index + 1).toLocaleString("fa-IR")}</small></button>;
        })}</nav>
        <div className="manual-order-body">
        <fieldset disabled={busy} className="manual-order-fields">
          <section className="manual-order-section" data-step="0" hidden={step !== 0}><div className="manual-order-section-heading"><h3>مشتری و نشانی تحویل</h3><p>سفارش با این شماره موبایل ثبت می‌شود. نشانی فقط برای کالای فیزیکی و خدمت در محل لازم است؛ پس از انتخاب اقلام مشخص می‌شود.</p></div><div className="manual-order-grid">
            <label>نام گیرنده<input name="recipient_name" value={customer.recipient_name} onChange={e=>setCustomer(v=>({...v,recipient_name:e.target.value}))} autoComplete="name" required maxLength={160}/></label>
            <label>موبایل مشتری<input name="phone" value={customer.phone} onChange={e=>setCustomer(v=>({...v,phone:e.target.value}))} type="tel" dir="ltr" inputMode="tel" placeholder="09123456789" required/></label>
            <label>استان<input value={province} onChange={event => setProvince(event.target.value)} required={requiresAddress} maxLength={100}/></label>
            <label>شهر<input name="city" value={customer.city} onChange={e=>setCustomer(v=>({...v,city:e.target.value}))} required={requiresAddress} maxLength={100}/></label>
            <label className="manual-order-wide">نشانی<textarea name="address" value={customer.address} onChange={e=>setCustomer(v=>({...v,address:e.target.value}))} required={requiresAddress} minLength={5} maxLength={2000} rows={2}/></label>
            <label>کد پستی<input name="postal_code" value={customer.postal_code} onChange={e=>setCustomer(v=>({...v,postal_code:e.target.value}))} inputMode="numeric" dir="ltr" placeholder="۱۰ رقم" required={needsShipping} maxLength={10}/></label>
          </div></section>
          <section className="manual-order-section" data-step="1" hidden={step !== 1}><div className="manual-order-section-heading"><h3>اقلام سفارش</h3><p>کالا را پیدا کنید و تعداد مورد نیاز را مشخص کنید.</p></div>
            <label className="manual-order-search"><Search size={17} aria-hidden="true"/><input aria-label="جست‌وجوی کالا برای سفارش" placeholder="جست‌وجو با نام کالا، مدل یا کد" value={query} onChange={event => { setQuery(event.target.value); setProductPage(0); }}/></label>
            <div className="manual-order-products">
              {searching ? <p role="status">در حال جست‌وجو…</p> : searchError ? <p role="alert">{searchError} <button type="button" className="secondary" onClick={() => setSearchRevision(value => value + 1)}>تلاش دوباره</button></p> : !products.length ? <p>کالایی پیدا نشد.</p> : visibleProducts.map(product => <div key={product.id}><div><strong>{product.name}</strong><small>{product.title} · <bdi dir="ltr">{product.sku}</bdi></small><small>{formatToman(product.price_rial ?? 0)} · موجودی {(product.on_hand - product.reserved).toLocaleString("fa-IR")}</small></div><button type="button" className="secondary" disabled={product.on_hand <= product.reserved || lines.length >= 50 && !lines.some(item => item.id === product.id)} onClick={() => add(product)}><Plus size={16} aria-hidden="true"/>افزودن</button></div>)}
            </div>
            {!searching && productPages > 1 && <div className="manual-order-pagination"><span>نتایج {(productPage * 4 + 1).toLocaleString("fa-IR")} تا {Math.min((productPage + 1) * 4, products.length).toLocaleString("fa-IR")}</span><button type="button" className="secondary" aria-label="کالاهای قبلی" disabled={productPage === 0} onClick={() => setProductPage(value => value - 1)}><ChevronRight size={16}/></button><button type="button" className="secondary" aria-label="کالاهای بعدی" disabled={productPage + 1 >= productPages} onClick={() => setProductPage(value => value + 1)}><ChevronLeft size={16}/></button></div>}
            <h4 className="manual-order-selected-title">کالاهای انتخاب‌شده <span>{lines.length.toLocaleString("fa-IR")}</span></h4>
            {!lines.length && <div className="manual-order-empty"><Package size={24}/><p>هنوز کالایی اضافه نشده است.</p><small>از فهرست بالا، کالاهای سفارش را انتخاب کنید.</small></div>}
            {lines.length > 0 && <div className="manual-order-lines">{lines.map(line => <div key={line.id}><div><strong>{line.name}</strong><small>{line.title} · <bdi dir="ltr">{line.sku}</bdi></small></div><label>تعداد<input type="number" min={1} max={line.on_hand - line.reserved} value={line.quantity} onChange={event => setLines(items => items.map(item => item.id === line.id ? { ...item, quantity: Number(event.target.value) } : item))} required/></label><span>{formatToman((line.price_rial ?? 0) * line.quantity)}</span><button type="button" className="secondary" aria-label={`حذف ${line.sku}`} onClick={() => setLines(items => items.filter(item => item.id !== line.id))}><Trash2 size={16}/></button></div>)}</div>}
          </section>
          <section className="manual-order-section" data-step="2" hidden={step !== 2}><div className="manual-order-section-heading"><h3>ارسال و مبلغ سفارش</h3><p>هزینه ارسال و تخفیف را پیش از ساخت لینک بررسی کنید.</p></div><div className="manual-order-grid">
            <label>روش ارسال<select value={shipping} onChange={event => setShipping(event.target.value)} required disabled={shippingLoading}><option value="">انتخاب روش ارسال</option>{methods.map(method => <option key={method.code} value={method.code}>{method.title}</option>)}</select></label>
            {needsShipping&&<label>هزینه ارسال<AdminMoneyInput name="shipping_rial" label="هزینه ارسال" placeholder={displayToman(methods.find(item => item.code === shipping)?.price_rial??0)} onValueChange={setShippingOverride}/></label>}
            <label>تخفیف سفارش<AdminMoneyInput name="discount_rial" label="تخفیف سفارش" defaultValue={0} onValueChange={value => setDiscount(Number(value || 0))}/></label>
            <label className="manual-order-wide">یادداشت سفارش<textarea name="note" value={customer.note} onChange={e=>setCustomer(v=>({...v,note:e.target.value}))} maxLength={2000} rows={2}/></label>
          </div>{shippingError && <p role="alert">{shippingError} <button type="button" className="secondary" onClick={() => setShippingRevision(value => value + 1)}>تلاش دوباره</button></p>}{!shippingLoading && !shippingError && !methods.length && <p role="status">روش ارسال فعالی برای این استان ثبت نشده است.</p>}
          </section>
        </fieldset>
        <div className="manual-order-summary" role="complementary" aria-label="خلاصه سفارش" data-current-step={step}><h3>خلاصه سفارش</h3><p>{lines.reduce((sum, line) => sum + line.quantity, 0).toLocaleString("fa-IR")} کالا در سفارش</p>
          <dl className="manual-order-totals"><div><dt>جمع کالاها</dt><dd>{formatToman(subtotal)}</dd></div><div><dt>ارسال</dt><dd>{formatToman(shippingPrice)}</dd></div><div><dt>تخفیف</dt><dd>{formatToman(discount)}</dd></div><div><dt>قابل پرداخت</dt><dd>{formatToman(total)}</dd></div></dl>
          <div className="manual-order-link-note"><Link2 size={18}/><p>پس از ثبت، لینک پرداخت ساخته می‌شود.<small>مهلت پرداخت و رزرو موجودی ۳۰ دقیقه است.</small></p></div>
        </div>
        </div>
        {message && <p role="alert" className="manual-order-message">{message}</p>}
        <footer className="manual-order-footer"><button type="button" className="secondary" disabled={busy} onClick={() => step === 0 ? requestClose() : goToStep(step - 1)}>{step === 0 ? "انصراف" : "مرحله قبل"}</button><span>{step === 2 ? <>قابل پرداخت <strong>{formatToman(total)}</strong></> : `مرحله ${(step + 1).toLocaleString("fa-IR")} از ۳`}</span><button type="submit" className="inventory-primary" disabled={busy || step === 2 && (shippingLoading || !shipping || !lines.length || total <= 0)}>{busy ? "در حال ثبت…" : step === 0 ? "ادامه و انتخاب کالا" : step === 1 ? "ادامه و تنظیم ارسال" : "ثبت سفارش و ساخت لینک پرداخت"}{step < 2 && <ChevronLeft size={16}/>}</button></footer>
      </form>}
  </dialog>;
}
