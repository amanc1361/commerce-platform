"use client";
import {useEffect,useState} from "react";
import {pendingProducts,removePending,resumeProduct,withProductLock,type PendingProduct} from "@/lib/product-recovery";
import {useNavigationGuard} from "./admin-navigation-guard";

export function ProductRecovery({open,canLeave}:{open:(id:string)=>void;canLeave:()=>boolean}){
  const [items,setItems]=useState<PendingProduct[]>([]);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  useNavigationGuard(false,busy);
  useEffect(()=>{
    let active=true;
    pendingProducts().then(data=>{if(active)setItems(data)}).catch(error=>{
      if(active&&error instanceof Error&&!(error instanceof DOMException))setMessage("دریافت پیش‌نویس‌های ناتمام انجام نشد. صفحه را تازه کنید.");
    });
    return ()=>{active=false};
  },[]);
  async function handle(task:PendingProduct,discard:boolean){
    if(discard?!window.confirm("نسخهٔ محلی و عکس‌های ارسال‌نشده حذف شوند؟ پیش‌نویس فروشگاه باقی می‌ماند."):!canLeave())return;
    setBusy(true);setMessage("");
    try{
      await withProductLock(task.id,()=>discard?removePending(task):resumeProduct(task,setMessage));
      setItems(current=>current.filter(t=>t.id!==task.id));
      setMessage("");
      if(!discard)open(task.id);
    }catch(error){setMessage(error instanceof Error?error.message:"ادامهٔ ذخیره انجام نشد.")}
    finally{setBusy(false)}
  }
  if(!items.length&&!message)return null;
  return <section className="product-panel" aria-label="ذخیره‌های ناتمام">
    {items.map(task=><article key={task.id}>
      <strong>ذخیرهٔ «{task.name}» کامل نشد</strong>
      <p>اطلاعات و عکس‌ها تا {new Date(task.expires).toLocaleString("fa-IR",{dateStyle:"short",timeStyle:"short"})} در این مرورگر قابل بازیابی‌اند. پس از تکمیل، پیش‌نویس را برای انتشار بررسی کنید.</p>
      <div className="admin-row-actions">
        <button type="button" className="admin-primary" disabled={busy} onClick={()=>void handle(task,false)}>ادامهٔ ذخیره</button>
        <button type="button" className="secondary" disabled={busy} onClick={()=>void handle(task,true)}>حذف نسخهٔ محلی</button>
      </div>
    </article>)}
    {message&&<p role="status">{message}</p>}
  </section>;
}
