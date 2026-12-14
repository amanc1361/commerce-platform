"use client";
import {useEffect,useState} from "react";
import {changeForm,listForms,readForm,type LocalForm,type FormSummary} from "@/lib/product-form-drafts";

export function LocalProductForms({resume,canLeave}:{resume:(form:LocalForm)=>void;canLeave:()=>boolean}){
  const [forms,setForms]=useState<FormSummary[]>([]);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let active=true;
    listForms().then(rows=>{if(active)setForms(rows)}).catch(()=>{
      if(active)setError("دریافت فرم‌های محلی ممکن نشد. برای تلاش دوباره صفحه را تازه کنید.");
    });
    return ()=>{active=false};
  },[]);
  async function handle(row:FormSummary,remove:boolean){
    if(remove){
      if(!confirm("فرم ثبت‌نشده و عکس‌های آن از این مرورگر حذف شوند؟"))return;
    }else{
      if(!canLeave())return;
      if(row.sending&&!confirm("نتیجهٔ ثبت قبلی مشخص نیست. ابتدا فهرست محصولات را بررسی کنید. اگر محصول ثبت نشده، فرم را باز کنید. ادامه می‌دهید؟"))return;
    }
    setBusy(true);setError("");
    try{
      if(remove){
        await changeForm(row);
        setForms(old=>old.filter(item=>item.id!==row.id));
      }else resume(await readForm(row));
    }catch(error){setError(error instanceof Error?error.message:"دریافت فرم انجام نشد.")}
    finally{setBusy(false)}
  }
  if(!forms.length&&!error)return null;
  return <section className="product-panel" aria-label="فرم‌های ثبت‌نشده">
    {forms.map(row=><article key={row.id}>
      <strong>{row.name.trim()||"محصول بدون نام"}</strong>
      <p>{row.sending?"نتیجهٔ ثبت نامشخص است. ابتدا فهرست را بررسی کنید.":"هنوز در فروشگاه ثبت نشده است."} تا {new Date(row.expires).toLocaleString("fa-IR",{dateStyle:"short",timeStyle:"short"})} در همین مرورگر قابل بازیابی است.</p>
      <div className="admin-row-actions">
        <button type="button" className="admin-primary" disabled={busy} onClick={()=>void handle(row,false)}>ادامهٔ تکمیل فرم</button>
        <button type="button" className="secondary" disabled={busy} onClick={()=>void handle(row,true)}>حذف فرم محلی</button>
      </div>
    </article>)}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
