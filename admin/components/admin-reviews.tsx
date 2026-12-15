"use client";
import {useNavigationGuard} from "./admin-navigation-guard";
import {AdminDraftRecovery} from "./admin-draft-recovery";

import {useAdminPermissions} from "./admin-shell";
import {useCallback,useEffect,useState} from "react";
import {BadgeCheck,MessageSquareText,Star,XCircle} from "lucide-react";
import {api} from "@/lib/api";
import type {Review} from "@/lib/types";

type Page={items:Review[];total:number;limit:number;offset:number};
const labels:Record<string,string>={pending:"در انتظار بررسی",approved:"تأییدشده",rejected:"ردشده"};

export function AdminReviews(){
  const canWrite=useAdminPermissions().includes("reviews.write");
  const[page,setPage]=useState<Page>({items:[],total:0,limit:25,offset:0});const[status,setStatus]=useState("pending");const[query,setQuery]=useState("");const[selected,setSelected]=useState<Review>();const[reply,setReply]=useState("");const[message,setMessage]=useState("");const[busy,setBusy]=useState(false);
  const dirty=canWrite&&!!selected&&reply!==(selected.admin_reply||"");
  useNavigationGuard(dirty,busy);
  const load=useCallback(async()=>{try{const params=new URLSearchParams({limit:"25",offset:"0"});if(status)params.set("status",status);if(query.trim())params.set("q",query.trim());const result=await api<Page>(`/admin/reviews?${params}`);setPage(result);setSelected(current=>current)}catch(error){setMessage(error instanceof Error?error.message:"دریافت نظرها انجام نشد.")}},[status,query]);
  useEffect(()=>{void load()},[load]);
  async function moderate(target:"approved"|"rejected"){if(!canWrite||!selected)return;setBusy(true);setMessage("");try{await api<Review>(`/admin/reviews/${selected.id}`,{method:"PATCH",body:JSON.stringify({status:target,admin_reply:reply})});setMessage(target==="approved"?"نظر تأیید و منتشر شد.":"نظر رد شد.");setSelected(undefined);setReply("");await load()}catch(error){setMessage(error instanceof Error?error.message:"بررسی نظر انجام نشد.")}finally{setBusy(false)}}
  function choose(item:Review){if(busy||(dirty&&!confirm("پاسخ ذخیره‌نشده کنار گذاشته شود؟")))return;setSelected(item);setReply(item.admin_reply||"")}
  return <section id="reviews" className="admin-reviews"><div className="admin-section-title"><div><span>اعتماد و محتوای مشتری</span><h2>مدیریت نقد و امتیاز</h2><p>نظر خریداران واقعی را بررسی کنید و فقط محتوای مفید را در صفحه محصول منتشر کنید.</p></div><MessageSquareText aria-hidden="true"/></div><div className="review-admin-filters"><label>وضعیت<select value={status} onChange={event=>setStatus(event.target.value)}><option value="">همه نظرها</option><option value="pending">در انتظار بررسی</option><option value="approved">تأییدشده</option><option value="rejected">ردشده</option></select></label><label>جست‌وجو<input value={query} onChange={event=>setQuery(event.target.value)} placeholder="نام محصول یا عنوان نظر"/></label><span>{page.total.toLocaleString("fa-IR")} نظر</span></div><p role="status" className="admin-message">{message}</p>
    <div className="review-admin-layout"><div className="review-admin-list">{page.items.map(item=><button key={item.id} className={selected?.id===item.id?"selected":""} onClick={()=>choose(item)}><span><b>{item.product_name}</b><small>{item.reviewer_name}</small></span><span className="review-admin-rating"><Star/> {item.rating.toLocaleString("fa-IR")}</span><em data-status={item.status}>{labels[item.status||""]||item.status}</em></button>)}{!page.items.length&&<p className="analytics-empty">نظری با این وضعیت وجود ندارد.</p>}</div>
      {selected&&<article className="review-admin-detail"><AdminDraftRecovery id={`review:${selected.id}`} label="پاسخ نظر" value={reply} baseline={selected.admin_reply||""} dirty={dirty} enabled={canWrite} busy={busy} restore={setReply}/><header><div><small>نظر خریدار تأییدشده</small><h3>{selected.product_name}</h3></div><em data-status={selected.status}>{labels[selected.status||""]}</em></header><div className="review-admin-score">{[1,2,3,4,5].map(value=><Star key={value} className={value<=selected.rating?"filled":""}/>)}</div>{selected.title&&<h4>{selected.title}</h4>}<p>{selected.body}</p>{canWrite?<><label>پاسخ فروشگاه<textarea value={reply} maxLength={1000} onChange={event=>setReply(event.target.value)} placeholder="پاسخ اختیاری که زیر نظر نمایش داده می‌شود"/></label><div className="review-admin-actions"><button disabled={busy} onClick={()=>void moderate("approved")}><BadgeCheck/> تأیید و انتشار</button><button className="danger" disabled={busy} onClick={()=>void moderate("rejected")}><XCircle/> رد نظر</button></div></>:selected.admin_reply&&<p>پاسخ فروشگاه — {selected.admin_reply}</p>}</article>}
    </div>
  </section>
}
