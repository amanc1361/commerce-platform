"use client";

import {CalendarDays,ChevronDown,ChevronLeft,ChevronRight,Search} from "lucide-react";
import {useEffect, useRef, useState} from "react";
import {useAdminPermissions} from "./admin-shell";
import {formatToman} from "@/lib/format";
import {api,APIError} from "@/lib/api";

type Kind = "product" | "order";
type HistoryKind=Kind | "activity";
type Change = {before: string | number | boolean | null; after: string | number | boolean | null};
type Entry = {id: string; kind: HistoryKind; entity_id: string; label: string; actor: string; changed_at: string; changes: Record<string, Change>};

const labels: Record<string, string> = {
  operation:"عملیات پنل",
  name: "نام", slug: "نشانی", model: "مدل", state: "وضعیت انتشار", short_description: "معرفی کوتاه",
  description: "توضیحات", sku: "کد کالا", title: "عنوان تنوع", is_active: "تنوع فعال",
  price_rial: "قیمت", compare_at_rial: "قیمت قبل از تخفیف", on_hand: "موجودی",
  url: "نشانی رسانه", alt: "متن جایگزین", is_primary: "تصویر اصلی", position: "ترتیب تصویر",
  status: "وضعیت ارسال", carrier: "شرکت حمل", order_status: "وضعیت سفارش",
};
const statuses: Record<string, string> = {
  pending_payment: "در انتظار پرداخت", paid: "پرداخت‌شده", processing: "در حال آماده‌سازی",
  ready: "آماده ارسال", shipped: "ارسال‌شده", delivered: "تحویل‌شده", cancelled: "لغوشده",
  returned: "برگشت‌خورده", refunded: "بازپرداخت‌شده", pending: "در انتظار",
  draft: "پیش‌نویس", active: "فعال", archived: "بایگانی",
};

function valueLabel(field: string, value: Change["before"]) {
  if (value === null) return "—";
  if (typeof value === "boolean") return value ? "بله" : "خیر";
  if ((field==="price_rial"||field==="compare_at_rial")&&/^-?\d+$/.test(String(value)))return formatToman(Number(value));
  if (typeof value === "number") return value.toLocaleString("fa-IR");
  return ["state", "status", "order_status"].includes(field) ? statuses[value] ?? value : value;
}

function HistoryList({kind, id, revision, actor}: {kind?: HistoryKind; id?: string; revision?: string; actor?:string}) {
  const [page, setPage] = useState(0);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [retry, setRetry] = useState(0);
  const pageSize = 25;

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({limit: String(pageSize + 1), offset: String(page * pageSize)});
    if (actor) params.set("actor",actor);
    if (kind) params.set("kind", kind);
    if (id) params.set("id", id);
    setStatus("loading");
    api<Entry[]>(`/admin/history?${params}`, {signal: controller.signal})
      .then(rows => {
        if (controller.signal.aborted) return;
        setEntries(rows ?? []);
        setStatus("ready");
      })
      .catch(() => { if (!controller.signal.aborted) setStatus("error"); });
    return () => controller.abort();
  }, [kind, id, page, revision, retry, actor]);

  if (status === "loading") return <p role="status">در حال دریافت تاریخچه…</p>;
  if (status === "error") return <p role="alert">تاریخچه دریافت نشد. <button type="button" onClick={() => setRetry(value => value + 1)}>تلاش دوباره</button></p>;

  return <div className="admin-change-list">
    {!entries.length && <p className="history-empty">تغییری برای نمایش پیدا نشد.</p>}
    {!!entries.length && <div className="history-columns history-column-labels" aria-hidden="true">
      <span>موضوع و تغییرات</span><span>انجام‌دهنده</span><span>زمان</span><span/>
    </div>}
    {entries.slice(0, pageSize).map(entry => {
      const changes=Object.entries(entry.changes ?? {});
      const date=new Date(entry.changed_at);
      const type=entry.kind==="order"?"سفارش":entry.kind==="activity"?"عملیات پنل":"محصول";
      return <details key={entry.id} className="history-record">
        <summary className="history-columns">
          <span className="history-subject">
            <strong>{entry.kind==="order" ? `سفارش ${entry.label}` : entry.label}</strong>
            <small><span className="history-kind">{type}</span>{changes.map(([field])=>labels[field]??field).join("، ")}</small>
          </span>
          <span className="history-actor">{entry.actor || "ثبت نشده"}</span>
          <time dateTime={entry.changed_at}>{date.toLocaleDateString("fa-IR",{timeZone:"Asia/Tehran"})}<small>{date.toLocaleTimeString("fa-IR",{timeZone:"Asia/Tehran",hour:"2-digit",minute:"2-digit"})}</small></time>
          <ChevronDown className="history-chevron" size={16} aria-hidden="true"/>
        </summary>
        <div className="history-change-details">
          {changes.length ? <table><thead><tr><th scope="col">فیلد</th><th scope="col">قبل</th><th scope="col">بعد</th></tr></thead>
            <tbody>{changes.map(([field,change])=><tr key={field}><th scope="row">{labels[field]??field}</th><td><bdi>{valueLabel(field,change.before)}</bdi></td><td><bdi>{valueLabel(field,change.after)}</bdi></td></tr>)}</tbody>
          </table> : <p>جزئیات این تغییر ثبت نشده است.</p>}
        </div>
      </details>;
    })}
    {(page > 0 || entries.length > pageSize) && <div className="admin-pager">
      <button type="button" disabled={page === 0} onClick={() => setPage(value => value - 1)}>صفحه قبل</button>
      <button type="button" disabled={entries.length <= pageSize} onClick={() => setPage(value => value + 1)}>صفحه بعد</button>
    </div>}
  </div>;
}

export function EntityChangeHistory({kind, id, revision}: {kind: Kind; id: string; revision?: string}) {
  const [open, setOpen] = useState(false);
  return <details className="admin-subsection" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>تاریخچه تغییرات</summary>
    {open && <HistoryList key={id} kind={kind} id={id} revision={revision}/>}
  </details>;
}

type StaffDay = {user_id:string; name:string; count:number};

const tehranDate=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit"});
const persianDate=new Intl.DateTimeFormat("fa-IR-u-ca-persian",{timeZone:"Asia/Tehran",dateStyle:"long"});
const persianMonth=new Intl.DateTimeFormat("fa-IR-u-ca-persian",{timeZone:"Asia/Tehran",year:"numeric",month:"long"});
const persianDay=new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn",{timeZone:"Asia/Tehran",day:"numeric"});
const dayLabel=new Intl.NumberFormat("fa-IR");
function shiftDay(day:Date,offset:number){return new Date(day.getTime()+offset*86400000);}
function monthStart(day:Date){return shiftDay(day,1-Number(persianDay.format(day)));}

function PersianReportDate({day,change}:{day:string;change:(day:string)=>void}){
  const today=tehranDate.format(new Date());
  const selected=new Date(`${day||today}T12:00:00Z`);
  const [month,setMonth]=useState(()=>monthStart(selected));
  const picker=useRef<HTMLDetailsElement>(null);
  const monthName=persianMonth.format(month);
  const firstWeekday=(month.getUTCDay()+1)%7;
  const cells=Array.from({length:31},(_,index)=>shiftDay(month,index)).filter(date=>persianMonth.format(date)===monthName);
  return <div className="staff-day-tools">
    <details ref={picker} className="staff-date-picker" onToggle={event=>{if(event.currentTarget.open)setMonth(monthStart(selected));}}>
      <summary aria-label="انتخاب روز گزارش"><CalendarDays size={16} aria-hidden="true"/>{persianDate.format(selected)}</summary>
      <div className="staff-calendar">
        <div className="staff-calendar-nav">
          <button type="button" aria-label="ماه قبل" onClick={()=>setMonth(monthStart(shiftDay(month,-1)))}><ChevronRight size={16}/></button>
          <strong>{monthName}</strong>
          <button type="button" aria-label="ماه بعد" onClick={()=>setMonth(monthStart(shiftDay(month,32)))}><ChevronLeft size={16}/></button>
        </div>
        <div className="staff-calendar-grid">
          {["ش","ی","د","س","چ","پ","ج"].map(label=><span key={label} aria-hidden="true">{label}</span>)}
          {Array.from({length:firstWeekday},(_,index)=><span key={`blank-${index}`} aria-hidden="true"/>)}
          {cells.map(date=>{
            const key=tehranDate.format(date);
            return <button key={key} type="button" aria-label={persianDate.format(date)} aria-pressed={key===(day||today)}
              onClick={()=>{change(key);if(picker.current)picker.current.open=false;}}>
              {dayLabel.format(Number(persianDay.format(date)))}
            </button>;
          })}
        </div>
      </div>
    </details>
    <button type="button" onClick={()=>{change("");if(picker.current)picker.current.open=false;}}>امروز</button>
  </div>;
}

function StaffDailyHistory(){
  const [day,setDay]=useState("");
  const [rows,setRows]=useState<StaffDay[]>([]);
  const [status,setStatus]=useState<"loading"|"ready"|"error">("loading");
  const [retry,setRetry]=useState(0);
  const [errorMessage,setErrorMessage]=useState("");
  useEffect(()=>{
    const controller=new AbortController();
    setStatus("loading");
    api<StaffDay[]>(`/admin/history/staff-daily?date=${encodeURIComponent(day)}`,{signal:controller.signal})
      .then(items=>{if(!controller.signal.aborted){setRows(items??[]);setStatus("ready");}})
      .catch((error:unknown)=>{
        if(controller.signal.aborted)return;
        setErrorMessage(error instanceof APIError
          ? error.status===404 ? "مسیر آمار در بک‌اند در دسترس نیست (۴۰۴)." : `${error.message} (${dayLabel.format(error.status)})`
          : "ارتباط با سرور برقرار نشد.");
        setStatus("error");
      });
    return ()=>controller.abort();
  },[day,retry]);
  return <section className="staff-daily-history">
    <div className="staff-daily-toolbar">
      <small>تعداد عملیات موفق ثبت‌شده · به وقت تهران</small>
      <PersianReportDate day={day} change={setDay}/>
    </div>
    {status==="loading" ? <p role="status">در حال دریافت آمار…</p> : status==="error" ?
      <p role="alert">{errorMessage} <button type="button" onClick={()=>setRetry(value=>value+1)}>تلاش دوباره</button></p> :
      rows.length ? <table><thead><tr><th scope="col">نام همکار</th><th scope="col">تعداد عملیات</th></tr></thead>
        <tbody>{rows.map(item=><tr key={item.user_id}><th scope="row">{item.name}</th><td>{item.count.toLocaleString("fa-IR")}</td></tr>)}</tbody>
      </table> : <p>همکاری برای نمایش وجود ندارد.</p>}
  </section>;
}

export function AdminChangeHistory() {
  const [kind, setKind] = useState<HistoryKind>();
  const [actor,setActor]=useState("");
  const canViewActivity=useAdminPermissions().includes("users.read");
  return <section className="admin-history-workspace" aria-label="سوابق تغییرات">
    {canViewActivity&&<details className="staff-history-panel"><summary>آمار روزانهٔ همکاران</summary><StaffDailyHistory/></details>}
    <form className="history-filters" onSubmit={event=>{
      event.preventDefault();
      const values=new FormData(event.currentTarget);
      setActor(String(values.get("actor")||"").trim());
    }} onReset={()=>{setActor("");setKind(undefined);}}>
      <label>نوع فعالیت<select value={kind ?? ""} onChange={event=>setKind(event.target.value as HistoryKind || undefined)}>
        <option value="">محصولات و سفارش‌ها</option><option value="product">محصولات</option><option value="order">سفارش‌ها</option>
        {canViewActivity&&<option value="activity">فعالیت‌های پنل</option>}
      </select></label>
      <label>انجام‌دهنده<input name="actor" placeholder="نام و نام خانوادگی یا نام کاربری"/></label>
      <button className="history-search" type="submit"><Search size={16} aria-hidden="true"/>جست‌وجو</button>
      <button className="history-clear" type="reset">پاک کردن فیلترها</button>
    </form>
    <HistoryList key={JSON.stringify([kind,actor])} kind={kind} actor={actor}/>
  </section>;
}
