"use client";

import {useEffect,useState} from "react";
import {toLatinDigits} from "@/lib/format";
import {api} from "@/lib/api";

type Customer = {id:string; first_name:string; last_name:string; phone:string; orders:number};
type Purchase = {number:number; created_at:string; status:string; total_rial:number; returns:number};
const statuses:Record<string,string> = {paid:"پرداخت‌شده",processing:"در حال آماده‌سازی",shipped:"ارسال‌شده",delivered:"تحویل‌شده",pending_payment:"منتظر پرداخت",cancelled:"لغوشده",refunded:"بازپرداخت‌شده",partially_refunded:"بازپرداخت جزئی"};
export function AdminCustomers(){
  const [query,setQuery]=useState("");
  const [page,setPage]=useState(0);
  const [items,setItems]=useState<Customer[]>([]);
  const [customer,setCustomer]=useState<Customer>();
  const [history,setHistory]=useState<Purchase[]>();
  const [message,setMessage]=useState("");
  useEffect(()=>{
    const controller=new AbortController();
    setItems([]);setMessage("در حال دریافت مشتریان…");
    const term = toLatinDigits(query.trim());
    const search = /^09\d{9}$/.test(term) ? "+98" + term.slice(1) : term;
    const timer=setTimeout(()=>{
      api<Customer[]>(`/admin/customers?q=${encodeURIComponent(search)}&offset=${page*25}&limit=26`,{signal:controller.signal})
        .then(rows=>{if(!controller.signal.aborted){setItems(rows);setMessage(rows.length?"":"مشتری پیدا نشد.");}})
        .catch(()=>{if(!controller.signal.aborted)setMessage("دریافت مشتریان انجام نشد.");});
    },180);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[page,query]);
  useEffect(()=>{
    if(!customer)return;
    const controller=new AbortController();
    api<Purchase[]>(`/admin/customers/${customer.id}/history`,{signal:controller.signal})
      .then(rows=>{if(!controller.signal.aborted)setHistory(rows);})
      .catch(()=>{if(!controller.signal.aborted){setHistory([]);setMessage("دریافت سابقه انجام نشد.");}});
    return ()=>controller.abort();
  },[customer]);
  return <section className="operator-customers">
    <div className="inventory-register"><header className="inventory-register-head"><h2>مشتریان فروشگاه</h2></header>
      <label className="operator-search">جست‌وجوی نام یا موبایل<input value={query} onChange={e=>{setCustomer(undefined);setPage(0);setQuery(e.target.value);}}/></label>
      <p role="status">{message}</p>
      {items.slice(0,25).map(item=><button className="operator-customer" key={item.id} aria-pressed={customer?.id===item.id} onClick={()=>{if(customer?.id!==item.id){setHistory(undefined);setCustomer(item);}}}>
        <strong>{[item.first_name,item.last_name].join(" ").trim()||"مشتری بدون نام"}</strong><bdi dir="ltr">{item.phone}</bdi><small>{item.orders.toLocaleString("fa-IR")} سفارش</small></button>)}
      <div className="inventory-pagination"><button disabled={!page} onClick={()=>{setCustomer(undefined);setPage(page-1);}}>قبلی</button><span>صفحه {(page+1).toLocaleString("fa-IR")}</span><button disabled={items.length<26} onClick={()=>{setCustomer(undefined);setPage(page+1);}}>بعدی</button></div>
    </div>
    <section className="inventory-detail"><header className="inventory-register-head"><h2>سابقه سفارش و مرجوعی</h2>{customer&&<bdi dir="ltr">{customer.phone}</bdi>}</header>
      {!customer?<p>برای مشاهده پرونده، مشتری را انتخاب کنید.</p>:!history?<p>در حال دریافت سابقه…</p>:history.length===0?<p>سابقه‌ای برای نمایش در دسترس نیست.</p>:
      <div className="inventory-table-scroll"><table><caption>۱۰۰ سفارش اخیر</caption><thead><tr>{["سفارش","تاریخ","وضعیت","مبلغ (ریال)","درخواست مرجوعی"].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{history.map(row=><tr key={row.number}><td>{row.number.toLocaleString("fa-IR")}</td><td>{new Date(row.created_at).toLocaleDateString("fa-IR")}</td><td>{statuses[row.status]??row.status}</td><td>{row.total_rial.toLocaleString("fa-IR")}</td><td>{row.returns.toLocaleString("fa-IR")}</td></tr>)}</tbody></table></div>}
    </section>
  </section>;
}
