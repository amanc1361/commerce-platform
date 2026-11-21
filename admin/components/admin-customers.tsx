"use client";

import {useEffect,useState} from "react";
import {toLatinDigits} from "@/lib/format";
import {api} from "@/lib/api";

import {CustomerWallet} from "./customer-wallet";
import {useAdminPermissions} from "./admin-shell";
import {formatRial} from "@/lib/format";
type Summary={count:number;gross:number;refunds:number;net:number;last:string|null};
type Customer = {id:string; first_name:string; last_name:string; phone:string; orders:number};
type Purchase = {id:string;number:number; created_at:string; status:string; total_rial:number; returns:number};
const statuses:Record<string,string> = {paid:"پرداخت‌شده",processing:"در حال آماده‌سازی",shipped:"ارسال‌شده",delivered:"تحویل‌شده",pending_payment:"منتظر پرداخت",cancelled:"لغوشده",refunded:"بازپرداخت‌شده",partially_refunded:"بازپرداخت جزئی"};
export function AdminCustomers(){
  const permissions=useAdminPermissions();
  const [summary,setSummary]=useState<Summary>();
  const [historyPage,setHistoryPage]=useState(0);
  const [number,setNumber]=useState("");
  const [buyers,setBuyers]=useState(false);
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
      api<Customer[]>(`/admin/customers?buyers=${buyers}&q=${encodeURIComponent(search)}&offset=${page*25}&limit=26`,{signal:controller.signal})
        .then(rows=>{if(!controller.signal.aborted){setItems(rows);setMessage(rows.length?"":"مشتری پیدا نشد.");}})
        .catch(()=>{if(!controller.signal.aborted)setMessage("دریافت مشتریان انجام نشد.");});
    },180);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[page,query,buyers]);
  useEffect(()=>{
    if(!customer)return;
    const controller=new AbortController();
    setHistory(undefined);
    api<Summary>(`/admin/customers/${customer.id}/summary`,{signal:controller.signal}).then(setSummary).catch(()=>{if(!controller.signal.aborted)setMessage("دریافت خلاصه خرید انجام نشد.")});
    api<Purchase[]>(`/admin/customers/${customer.id}/history?limit=26&offset=${historyPage*25}&q=${encodeURIComponent(toLatinDigits(number))}`,{signal:controller.signal})
      .then(rows=>{if(!controller.signal.aborted)setHistory(rows);})
      .catch(()=>{if(!controller.signal.aborted){setHistory([]);setMessage("دریافت سابقه انجام نشد.");}});
    return ()=>controller.abort();
  },[customer,historyPage,number]);
  return <section className="operator-customers">
    <div className="inventory-register"><header className="inventory-register-head"><h2>مشتریان فروشگاه</h2></header>
      <label className="operator-search">جست‌وجوی نام یا موبایل<input value={query} onChange={e=>{setCustomer(undefined);setPage(0);setQuery(e.target.value);}}/></label>
      <label><input type="checkbox" checked={buyers} onChange={e=>{setBuyers(e.target.checked);setPage(0);setCustomer(undefined)}}/> فقط مشتریان دارای خرید موفق</label><p role="status">{message}</p>
      {items.slice(0,25).map(item=><button className="operator-customer" key={item.id} aria-pressed={customer?.id===item.id} onClick={()=>{if(customer?.id!==item.id){setHistory(undefined);setSummary(undefined);setNumber("");setHistoryPage(0);setCustomer(item);}}}>
        <strong>{[item.first_name,item.last_name].join(" ").trim()||"مشتری بدون نام"}</strong><bdi dir="ltr">{item.phone}</bdi><small>{item.orders.toLocaleString("fa-IR")} سفارش</small></button>)}
      <div className="inventory-pagination"><button disabled={!page} onClick={()=>{setCustomer(undefined);setPage(page-1);}}>قبلی</button><span>صفحه {(page+1).toLocaleString("fa-IR")}</span><button disabled={items.length<26} onClick={()=>{setCustomer(undefined);setPage(page+1);}}>بعدی</button></div>
    </div>
    <section className="inventory-detail"><header className="inventory-register-head"><h2>سابقه سفارش و مرجوعی</h2>{customer&&<bdi dir="ltr">{customer.phone}</bdi>}</header>
      {customer&&<><CustomerWallet key={customer.id} customer={customer.id} manage={permissions.includes("wallet.write")}/>{summary&&<dl>{[["خرید موفق",summary.count.toLocaleString("fa-IR")],["مبلغ خرید",formatRial(summary.gross)],["بازپرداخت",formatRial(summary.refunds)],["خرید خالص",formatRial(summary.net)],["آخرین خرید موفق",summary.last?new Date(summary.last).toLocaleDateString("fa-IR"):"—"]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}<label>شماره سفارش<input value={number} onChange={e=>{setNumber(e.target.value);setHistoryPage(0)}}/></label></>}
      {!customer?<p>برای مشاهده پرونده، مشتری را انتخاب کنید.</p>:!history?<p>در حال دریافت سابقه…</p>:history.length===0?<p>سابقه‌ای برای نمایش در دسترس نیست.</p>:
      <div className="inventory-table-scroll"><table><caption>سفارش‌های مشتری</caption><thead><tr>{["سفارش","تاریخ","وضعیت","مبلغ (ریال)","درخواست مرجوعی"].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{history.slice(0,25).map(row=><tr key={row.number}><td>{permissions.includes("orders.read")?<a href={`/admin/orders?order=${row.id}`}>{row.number.toLocaleString("fa-IR")}</a>:row.number.toLocaleString("fa-IR")}</td><td>{new Date(row.created_at).toLocaleDateString("fa-IR")}</td><td>{statuses[row.status]??row.status}</td><td>{row.total_rial.toLocaleString("fa-IR")}</td><td>{row.returns.toLocaleString("fa-IR")}</td></tr>)}</tbody></table></div>}
    {customer&&<div><button disabled={!historyPage} onClick={()=>setHistoryPage(historyPage-1)}>قبلی</button><button disabled={!history||history.length<=25} onClick={()=>setHistoryPage(historyPage+1)}>بعدی</button></div>}
    </section>
  </section>;
}
