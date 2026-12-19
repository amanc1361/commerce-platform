"use client";
import {AdminDraftRecovery} from "./admin-draft-recovery";

import {useEffect, useState, type FormEvent} from "react";
import {api} from "@/lib/api";
import {displayToman, parseToman} from "@/lib/catalog-money";
import {useNavigationGuard} from "./admin-navigation-guard";

type Shipping = {
  pay_on_delivery?:boolean; code:string; name:string; is_active:boolean; base_price_rial:number;
  free_from_subtotal_rial:number|null; provinces:string[]; delivery_note:string;
};

function formValues(item?:Shipping){
  return {
    pay_on_delivery:item?.pay_on_delivery??false, code:item?.code??"", name:item?.name??"", is_active:item?.is_active??true,
    cost:item?displayToman(item.base_price_rial):"",
    threshold:item?.free_from_subtotal_rial!=null?displayToman(item.free_from_subtotal_rial):"",
    provinces:item?.provinces?.join("\n")??"", delivery_note:item?.delivery_note??"",
  };
}

function costLabel(amount:number){
  return amount===0?"بدون هزینهٔ ارسال در پرداخت آنلاین":displayToman(amount)+" تومان";
}

export function ShippingSettings({canWrite}:{canWrite:boolean}){
  const [methods,setMethods]=useState<Shipping[]>();
  const [loadingAttempt,retry]=useState(0);
  const [error,setError]=useState("");
  const [status,setStatus]=useState("");
  const [busy,setBusy]=useState(false);
  const [selected,setSelected]=useState<string|null>(null);
  const [draft,setDraft]=useState(formValues());
  const item=methods?.find(m=>m.code===selected);
  const dirty=canWrite&&selected!==null&&JSON.stringify(draft)!==JSON.stringify(formValues(item));
  useNavigationGuard(dirty,busy);

  useEffect(()=>{
    const controller=new AbortController();
    api<Shipping[]>("/admin/shipping-methods",{signal:controller.signal}).then(rows=>{
      if(controller.signal.aborted)return;
      setMethods(rows);
      if(!rows.length&&canWrite)setSelected("");
    }).catch(()=>{
      if(!controller.signal.aborted)setError("دریافت روش‌های ارسال انجام نشد.");
    });
    return ()=>controller.abort();
  },[loadingAttempt,canWrite]);

  function choose(code:string|null){
    if(busy||code===selected)return;
    if(dirty&&!window.confirm("تغییرات ذخیره‌نشدهٔ روش ارسال کنار گذاشته شود؟"))return;
    setError("");setStatus("");
    setDraft(formValues(methods?.find(m=>m.code===code)));
    setSelected(code);
  }

  const cost=parseToman(draft.cost);
  const threshold=parseToman(draft.threshold);
  const invalidThreshold=!!draft.threshold.trim()&&(threshold===null||threshold===0);
  const invalidCode=!!draft.code.trim()&&!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(draft.code.trim());
  const valid=!!draft.name.trim()&&cost!==null&&!invalidThreshold&&!invalidCode&&(!draft.pay_on_delivery||(cost===0&&!draft.threshold.trim()));

  async function save(event:FormEvent){
    event.preventDefault();
    if(!methods||!dirty||!valid||busy||!canWrite||cost===null)return;
    const code=item?.code||draft.code.trim()||"ship-"+Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>n.toString(16).padStart(2,"0")).join("");
    if(!item&&methods.some(m=>m.code===code)){
      setError("این شناسه قبلاً استفاده شده است. در تنظیمات پیشرفته آن را پاک کنید تا شناسهٔ تازه ساخته شود.");
      return;
    }
    const body:Shipping={
      pay_on_delivery:draft.pay_on_delivery,code,name:draft.name.trim(),is_active:draft.is_active,base_price_rial:cost,
      free_from_subtotal_rial:threshold,delivery_note:draft.delivery_note.trim(),
      provinces:draft.provinces.split("\n").map(v=>v.trim()).filter(Boolean),
    };
    setBusy(true);setError("");setStatus("");
    try{
      const saved=await api<Shipping>("/admin/shipping-methods",{method:item?"PUT":"POST",body:JSON.stringify(body)});
      setMethods(item?methods.map(m=>m.code===saved.code?saved:m):[...methods,saved]);
      setStatus("روش «"+saved.name+"» ذخیره شد.");
      setSelected(null);setDraft(formValues());
    }catch(e){setError(e instanceof Error?e.message:"ذخیرهٔ روش ارسال انجام نشد.")}
    finally{setBusy(false)}
  }

  if(!methods)return error?<div role="alert">{error} <button type="button" onClick={()=>{setError("");retry(v=>v+1)}}>تلاش دوباره</button></div>:<p role="status">در حال دریافت روش‌های ارسال…</p>;
  return <section className="content-admin-card shipping-settings">
    {methods&&<AdminDraftRecovery id="shipping-method" label="روش ارسال" value={{selected,draft}} baseline={methods} dirty={dirty} enabled={canWrite} busy={busy} restore={v=>{setSelected(v.selected);setDraft(v.draft)}}/>}

    <div className="shipping-heading">
      <h2>ارسال سفارش‌ها</h2>
      {canWrite&&selected!==""&&<button type="button" disabled={busy} onClick={()=>choose("")}>افزودن روش ارسال</button>}
    </div>
    {status&&<p role="status">{status}</p>}
    {!methods.length&&<p>هنوز روش ارسالی ثبت نشده است.</p>}
    {!!methods.length&&<div className="shipping-options">{methods.map(m=>
      <button key={m.code} type="button" aria-pressed={selected===m.code} disabled={busy} onClick={()=>choose(m.code)}>
        <span><strong>{m.name}</strong><small>{m.is_active?"فعال":"غیرفعال"} · {m.provinces?.length?m.provinces.length.toLocaleString("fa-IR")+" استان":"سراسر کشور"}</small></span>
        <span>{m.pay_on_delivery?"پس‌کرایه؛ پرداخت هنگام تحویل":costLabel(m.base_price_rial)}{m.free_from_subtotal_rial!=null&&<small>ارسال رایگان از {displayToman(m.free_from_subtotal_rial)} تومان</small>}</span>
      </button>
    )}</div>}
    {selected!==null&&<form onSubmit={save} key={selected}>
      <fieldset className="store-profile-fields" disabled={!canWrite||busy}>
        <h3>{!item?"روش ارسال جدید":(canWrite?"ویرایش ":"جزئیات ")+item.name}</h3>
        <div className="content-admin-inline">
          <label>نام روش ارسال<input required maxLength={120} placeholder="مثلاً پست پیشتاز" value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
          <label className="check-label"><input type="checkbox" checked={!!draft.pay_on_delivery} onChange={e=>setDraft({...draft,pay_on_delivery:e.target.checked,cost:e.target.checked?"0":draft.cost,threshold:e.target.checked?"":draft.threshold})}/> پس‌کرایه؛ مشتری هزینهٔ ارسال را هنگام تحویل بسته می‌پردازد</label>
          <label>هزینه ثابت (تومان)<input disabled={draft.pay_on_delivery} required inputMode="decimal" dir="ltr" placeholder="۰" value={draft.cost} aria-invalid={!!draft.cost&&cost===null} onChange={e=>setDraft({...draft,cost:e.target.value})}/>
            {draft.cost&&cost===null&&<small role="alert">مبلغ را با حداکثر یک رقم اعشار بنویسید.</small>}
            {draft.pay_on_delivery&&<small>هزینهٔ ارسال در مبلغ پرداخت آنلاین نیست و مشتری آن را هنگام تحویل بسته می‌پردازد.</small>}
          </label>
          <label>حداقل خرید برای ارسال رایگان (تومان)<input disabled={draft.pay_on_delivery} inputMode="decimal" dir="ltr" placeholder="اختیاری" value={draft.threshold} aria-invalid={invalidThreshold} onChange={e=>setDraft({...draft,threshold:e.target.value})}/>
            {invalidThreshold?<small role="alert">مبلغ مثبت وارد کنید یا این قسمت را خالی بگذارید.</small>:<small>مجموع قیمت کالاها پیش از تخفیف ملاک است. برای هزینهٔ ثابت، خالی بگذارید.</small>}
          </label>
          <label>زمان تحویل و شرایط ارسال<input maxLength={150} value={draft.delivery_note} placeholder="مثلاً تحویل در ۲ تا ۴ روز کاری" onChange={e=>setDraft({...draft,delivery_note:e.target.value})}/></label>
          <label>استان‌های تحت پوشش<textarea rows={2} placeholder="سراسر کشور" value={draft.provinces} onChange={e=>setDraft({...draft,provinces:e.target.value})}/>
            <small>هر استان در یک خط. برای پوشش سراسر کشور خالی بگذارید.</small>
          </label>
          <label className="check-label"><input type="checkbox" checked={draft.is_active} onChange={e=>setDraft({...draft,is_active:e.target.checked})}/> فعال در تسویه‌حساب</label>
        </div>
        <details><summary>تنظیمات پیشرفته</summary>
          <label>شناسهٔ روش ارسال<input dir="ltr" maxLength={40} readOnly={!!item} value={draft.code} placeholder="ساخت خودکار" onChange={e=>setDraft({...draft,code:e.target.value})}/></label>
          {!item&&<small>اختیاری است. می‌توانید از حروف کوچک انگلیسی، عدد، خط تیره و زیرخط استفاده کنید.</small>}
        </details>
        {invalidCode&&<small role="alert">شناسهٔ تنظیمات پیشرفته را اصلاح یا پاک کنید. شناسه باید با حرف کوچک انگلیسی یا عدد شروع شود.</small>}
        {error&&<p role="alert">{error}</p>}
      </fieldset>
      <div className="content-admin-actions">
        {canWrite&&<button disabled={busy||!dirty||!valid}>{busy?"در حال ذخیره…":"ذخیره روش ارسال"}</button>}
        <button type="button" className="secondary" disabled={busy} onClick={()=>choose(null)}>{canWrite?"انصراف":"بستن"}</button>
      </div>
    </form>}
  </section>;
}
