"use client";

import { useEffect, useState,type FormEvent } from "react";
import {useNavigationGuard} from "./admin-navigation-guard";
import { api } from "@/lib/api";
import { useAdminPermissions } from "./admin-shell";

type Event = { id: number; topic: string; attempts: number; last_error: string; created_at: string; available_at: string; running: boolean; needs_review?: boolean; order_id?: string; order_number?: number;aggregate_id?:string;amount_rial?:number;authority?:string;observed_success?:boolean };

type Reconciliation={actor_id:string;payment_id:string;outcome:string;bank_reference:string;note:string;created_at:string;amount_rial:number;order_number:number;actor_name:string};

export function AdminOutbox({ changed }: { changed: () => void }) {
  const permissions=useAdminPermissions();
  const canRetry = permissions.includes("settings.write"),canReconcile=canRetry&&permissions.includes("refunds.write");
  const [history,setHistory]=useState<Reconciliation[]>([]),[historyOpen,setHistoryOpen]=useState(false),[historyOffset,setHistoryOffset]=useState(0);
  const [selected,setSelected]=useState<Event|null>(null),[dirty,setDirty]=useState(false);
  const [events, setEvents] = useState<Event[]>([]);
  const [failed, setFailed] = useState(true);
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<number>();
  const [message, setMessage] = useState("");
  useNavigationGuard(dirty,busy!==undefined);
  function selectReview(event:Event|null){if(dirty&&!confirm("شرح رسیدگی ذخیره نشده است. آن را کنار می‌گذارید؟"))return;setDirty(false);setSelected(event)}
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api<Event[]>(`/admin/operations/outbox?failed=${failed}&offset=${offset}`, { signal: controller.signal })
      .then(items => { if (!controller.signal.aborted) { setEvents(items); setMessage(""); } })
      .catch(error => { if (!controller.signal.aborted) { setEvents([]); setMessage(error instanceof Error ? error.message : "دریافت صف انجام نشد."); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [failed, offset, revision]);

  useEffect(()=>{
    if(!historyOpen||!canReconcile)return;
    const controller=new AbortController();
    api<Reconciliation[]>(`/admin/operations/payment-reconciliations?offset=${historyOffset}`,{signal:controller.signal}).then(rows=>{if(!controller.signal.aborted)setHistory(rows)}).catch(error=>{if(!controller.signal.aborted)setMessage(error instanceof Error?error.message:"دریافت سوابق انجام نشد.")});
    return()=>controller.abort();
  },[historyOpen,historyOffset,revision,canReconcile]);
  async function retry(id: number) {
    if (busy !== undefined) return;
    setBusy(id);
    try {
      await api(`/admin/operations/outbox/${id}/retry`, { method: "POST" });
      setMessage("رویداد برای تلاش مجدد آماده شد.");
      setRevision(value => value + 1);
      changed();
    } catch (error) { setMessage(error instanceof Error ? error.message : "ثبت تلاش مجدد انجام نشد."); }
    finally { setBusy(undefined); }
  }
  async function reconcile(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!selected?.aggregate_id||busy!==undefined||!canReconcile)return;
    const form=new FormData(event.currentTarget);
    setBusy(selected.id);setMessage("");
    try{
      await api(`/admin/operations/payments/${selected.aggregate_id}/reconcile`,{method:"POST",body:JSON.stringify({outcome:form.get("outcome"),bank_reference:form.get("reference"),note:form.get("note"),confirmed:form.get("confirmed")==="on"})});
      setSelected(null);setDirty(false);setMessage("نتیجهٔ رسیدگی ثبت شد؛ هیچ انتقال وجهی از این فرم انجام نشد.");setRevision(value=>value+1);changed();
    }catch(error){setMessage(error instanceof Error?error.message:"ثبت رسیدگی انجام نشد.")}finally{setBusy(undefined)}
  }
  return <section className="admin-outbox" aria-label="صف رویدادها">
    <label><input type="checkbox" checked={failed} onChange={event => { setFailed(event.target.checked); setOffset(0); }}/> فقط رویدادهای دارای خطا</label>
    <button className="secondary" type="button" disabled={loading} onClick={() => setRevision(value => value + 1)}>تازه‌سازی صف</button>
    {message && <p role="status">{message}</p>}
    {canReconcile&&<button type="button" disabled={busy!==undefined} onClick={()=>setHistoryOpen(value=>!value)}>{historyOpen?"بستن سوابق رسیدگی":"سوابق رسیدگی بانکی"}</button>}
    {historyOpen&&canReconcile&&<section aria-label="سوابق رسیدگی بانکی"><h3>نتیجه‌های قطعی ثبت‌شده</h3>{history.slice(0,25).map(row=><article key={row.payment_id}><b>سفارش {row.order_number.toLocaleString("fa-IR")} · {row.outcome==="not_charged"?"عدم دریافت قطعی وجه":"بازپرداخت خارج سامانه"}</b><p>{row.note}</p><small>پیگیری: {row.bank_reference} · {row.amount_rial.toLocaleString("fa-IR")} ریال · {row.actor_name||row.actor_id} · {new Date(row.created_at).toLocaleString("fa-IR")}</small></article>)}{!history.length&&<p>رسیدگی ثبت‌شده‌ای در این صفحه نیست.</p>}<button type="button" disabled={historyOffset===0||busy!==undefined} onClick={()=>setHistoryOffset(value=>value-25)}>قبلی</button><button type="button" disabled={history.length<=25||busy!==undefined} onClick={()=>setHistoryOffset(value=>value+25)}>بعدی</button></section>}
    {selected&&canReconcile&&<form key={selected.id} onSubmit={reconcile} onChange={()=>setDirty(true)} aria-label="رسیدگی قطعی پرداخت"><h3>رسیدگی پرداخت سفارش {selected.order_number?.toLocaleString("fa-IR")}</h3><p>شناسهٔ درگاه: <bdi>{selected.authority}</bdi> · مبلغ: {selected.amount_rial?.toLocaleString("fa-IR")} ریال</p><p>پس از بررسی قطعی در بانک، نتیجه و شمارهٔ پیگیری را ثبت کنید. این فرم درخواست بازپرداخت به بانک ارسال نمی‌کند.</p><label>نتیجه<select name="outcome" defaultValue={selected.observed_success?"refunded_external":"not_charged"} disabled={busy!==undefined}>{!selected.observed_success&&<option value="not_charged">بانک قطعی تأیید کرده وجه دریافت نشده است</option>}<option value="refunded_external">وجه قبلاً خارج از سامانه بازپرداخت شده است</option></select></label><label>شمارهٔ پیگیری بانکی<input name="reference" required minLength={1} maxLength={160} disabled={busy!==undefined}/></label><label>شرح مستند رسیدگی<textarea name="note" required minLength={10} maxLength={2000} disabled={busy!==undefined}/></label><label><input name="confirmed" type="checkbox" required disabled={busy!==undefined}/>نتیجه قطعی و مدرک بانکی را بررسی کرده‌ام.</label><button disabled={busy!==undefined}>ثبت نتیجهٔ قطعی</button><button type="button" disabled={busy!==undefined} onClick={()=>selectReview(null)}>انصراف</button></form>}
    {loading ? <p role="status">در حال دریافت صف…</p> : <div className="table-wrap"><table><thead><tr><th>رویداد</th><th>زمان ثبت</th><th>تلاش‌ها</th><th>آخرین خطا</th><th>وضعیت</th></tr></thead><tbody>
      {events.slice(0, 25).map(event => <tr key={event.id}><td><bdi dir="ltr">{event.topic}</bdi><small>شناسه {event.id.toLocaleString("fa-IR")}</small>{event.order_number && <small>سفارش {event.order_number.toLocaleString("fa-IR")}</small>}</td><td>{new Date(event.created_at).toLocaleString("fa-IR")}</td><td>{event.attempts.toLocaleString("fa-IR")}</td><td>{event.last_error || "—"}</td><td>{event.running ? "در حال اجرا" : <>{event.needs_review ? "نیازمند رسیدگی؛ تلاش خودکار متوقف شده" : <>تلاش بعدی {new Date(event.available_at).toLocaleString("fa-IR")}</>}{canRetry && event.last_error && <button className="secondary" type="button" disabled={busy !== undefined} onClick={() => void retry(event.id)}>{busy === event.id ? "در حال ثبت…" : "تلاش مجدد"}</button>}{canReconcile&&event.topic==="payment.verify"&&event.aggregate_id&&event.last_error&&<button type="button" className="secondary" disabled={busy!==undefined} onClick={()=>selectReview(event)}>ثبت نتیجهٔ بررسی بانکی</button>}</>}</td></tr>)}
    </tbody></table>{events.length === 0 && <p>رویدادی با این فیلتر در صف نیست.</p>}</div>}
    <div className="admin-pager"><button className="secondary" type="button" disabled={loading || offset === 0} onClick={() => setOffset(value => value - 25)}>قبلی</button><button className="secondary" type="button" disabled={loading || events.length <= 25} onClick={() => setOffset(value => value + 25)}>بعدی</button></div>
  </section>;
}
