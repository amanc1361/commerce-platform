"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import {AlertCircle,ArrowLeft,Check,CheckCircle2,ChevronDown,ExternalLink,FileArchive,Layers,LoaderCircle,PackageCheck,RefreshCw,RotateCcw,UploadCloud,X} from "lucide-react";
import {api} from "@/lib/api";

type Plan={scope:string;name:string;kind:string;key:string;new:boolean;required?:boolean;compatible:boolean;message:string};
type Entry={id:string;package:{label:string;version:string;image:string;digest:string;platform:string};state:string;operation:string;updated_at:string;scope:string[];message:string;preview_url:string};
type Notice={kind:"success"|"error";text:string};
const labels:Record<string,string>={uploaded:"آماده بررسی",prepare:"در صف آماده‌سازی",preparing:"در حال آماده‌سازی",ready:"آماده پیش‌نمایش",activate:"در صف فعال‌سازی",active:"فعال",failed:"نیازمند بررسی",rollback:"در حال بازگشت",reverted:"بازگردانده‌شده",superseded:"نسخه قبلی"};
function sameScope(a:string[],b:string[]){return a.length===b.length&&a.every(scope=>b.includes(scope))}
function previewURL(value:string){try{const url=new URL(value);return ["http:","https:"].includes(url.protocol)&&!url.username&&!url.password?url.href:null}catch{return null}}

export function ThemeImports({canActivate,onChanged,disabledReason}:{canActivate:boolean;onChanged:()=>void;disabledReason?:string}){
 const [items,setItems]=useState<Entry[]>([]),[notice,setNotice]=useState<Notice|null>(null);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(""),[workerOnline,setWorkerOnline]=useState<boolean|null>(null);
 const [workerVersion,setWorkerVersion]=useState("");
 const [listContent,setListContent]=useState(false),[scopedPreview,setScopedPreview]=useState(false);
 const [file,setFile]=useState<File|null>(null),[dragging,setDragging]=useState(false);
 const [plans,setPlans]=useState<Record<string,{pages:Plan[];revision:string}>>({}),[scopes,setScopes]=useState<Record<string,string[]>>({});
 const [confirm,setConfirm]=useState<{id:string;action:"activate"|"rollback"}|null>(null);
 const pending=useRef(false),previous=useRef<Record<string,string>>({}),changed=useRef(onChanged),input=useRef<HTMLInputElement>(null);
 changed.current=onChanged;
 const load=useCallback(async(signal?:AbortSignal)=>{
  const [entries,status]=await Promise.all([api<Entry[]>("/admin/storefront/imports",{signal}),api<{online:boolean;version?:string;list_content?:boolean;scoped_preview?:boolean}>("/admin/storefront/imports/status",{signal})]);
  if(signal?.aborted)return;
  setScopedPreview(status.scoped_preview===true);setWorkerVersion(status.version??"");setListContent(status.list_content===true);setWorkerOnline(status.online);pending.current=entries.some(i=>!!i.operation||i.state==="preparing");
  if(!entries.some(i=>!!i.operation)&&entries.some(i=>previous.current[i.id]&&previous.current[i.id]!==`${i.state}:${i.operation}`&&!i.operation&&["active","reverted"].includes(i.state)))changed.current();
  previous.current=Object.fromEntries(entries.map(i=>[i.id,`${i.state}:${i.operation}`]));setItems(entries);
 },[]);
 useEffect(()=>{
  const abort=new AbortController();let running=false;
  const refresh=async()=>{if(running||document.hidden)return;running=true;try{await load(abort.signal)}catch(e){if(!abort.signal.aborted)setNotice({kind:"error",text:e instanceof Error?e.message:"دریافت قالب‌ها انجام نشد. دوباره تلاش کنید."})}finally{running=false;if(!abort.signal.aborted)setLoading(false)}};
  void refresh();const timer=setInterval(()=>{if(pending.current)void refresh()},5000);
  const visible=()=>{if(!document.hidden)void refresh()};document.addEventListener("visibilitychange",visible);
  return()=>{abort.abort();clearInterval(timer);document.removeEventListener("visibilitychange",visible)};
 },[load]);
 async function reload(){setBusy("refresh");setNotice(null);try{await load()}catch(e){setNotice({kind:"error",text:e instanceof Error?e.message:"دریافت وضعیت انجام نشد."})}finally{setBusy("");setLoading(false)}}
 function selectFile(candidate:File|undefined){
  if(!candidate||busy)return;
  if(!candidate.name.toLowerCase().endsWith(".zip")){setFile(null);setNotice({kind:"error",text:"فایل بسته قالب باید با پسوند ZIP باشد."});return}
  if(!candidate.size||candidate.size>3*1024*1024){setFile(null);setNotice({kind:"error",text:"حجم بسته باید بیشتر از صفر و حداکثر ۳ مگابایت باشد."});return}
  setFile(candidate);setNotice(null);
 }
 async function send(id:string,action:"upload"|"prepare"|"activate"|"rollback"){
  if(busy)return;
  if(action==="upload"&&!file)return;
  if(action!=="upload"&&(!canActivate||workerOnline!==true||!scopedPreview))return;
  setBusy(id||"upload");setNotice(null);
  try{
   const route=action==="upload"?"":"/"+id+"/"+action;
   await api("/admin/storefront/imports"+route,{method:"POST",body:action==="upload"?file!:JSON.stringify({scope:action==="activate"||action==="prepare"?scopes[id]||[]:[]}),headers:{"Content-Type":action==="upload"?"application/zip":"application/json"}});
   if(action!=="upload")pending.current=true;
   setConfirm(null);
   if(action==="upload"){setFile(null);if(input.current)input.current.value=""}
   if(action!=="upload"){setPlans(old=>{const next={...old};delete next[id];return next})}
   setNotice({kind:"success",text:action==="upload"?"بسته دریافت شد. برای ساخت پیش‌نمایش، آماده‌سازی را شروع کنید.":action==="prepare"?"آماده‌سازی شروع شد. وضعیت همین‌جا به‌روز می‌شود.":action==="activate"?"درخواست فعال‌سازی ثبت شد. تا پایان عملیات، وضعیت را از همین صفحه دنبال کنید.":"درخواست بازگشت ثبت شد. وضعیت همین‌جا به‌روز می‌شود."});
   try{await load()}catch{setNotice({kind:"success",text:"درخواست ثبت شد. دریافت وضعیت جدید انجام نشد؛ تازه‌سازی وضعیت را بزنید."})}
  }catch(e){setNotice({kind:"error",text:e instanceof Error?e.message:"عملیات انجام نشد. دوباره تلاش کنید."})}finally{setBusy("")}
 }
 async function review(id:string,revision:string){
  setConfirm(null);
  setBusy(id);setNotice(null);
  try{const result=await api<Plan[]>("/admin/storefront/imports/"+id+"/plan");setPlans(old=>({...old,[id]:{pages:result,revision}}));setScopes(old=>({...old,[id]:(old[id]??items.find(item=>item.id===id)?.scope??[]).filter(scope=>result.some(p=>p.scope===scope&&p.compatible))}))}
  catch(e){setNotice({kind:"error",text:e instanceof Error?e.message:"بررسی سازگاری انجام نشد. دوباره تلاش کنید."})}finally{setBusy("")}
 }
 const queueBusy=items.some(item=>!!item.operation);
 const active=items.find(i=>i.state==="active"&&!i.operation);
 return <details className="sf-theme-imports">
  <summary><span className="sf-import-summary-icon"><Layers size={21}/></span><span><b>قالب‌های فروشگاه و نصب بسته جدید</b><small>{active?active.package.label+" · نسخه "+active.package.version:"قالب آماده خود را وارد و پیش از انتشار بررسی کنید."}</small></span><ChevronDown size={18} className="sf-import-chevron"/></summary>
  <div className="sf-theme-imports-body">
   <ol className="sf-import-steps" aria-label="مراحل نصب قالب">{[["۱","دریافت بسته","فایل آماده طراح"],["۲","آماده‌سازی","انتخاب صفحات و پیش‌نمایش"],["۳","انتشار","فعال‌سازی انتخاب بررسی‌شده"]].map(([n,title,help])=><li key={n}><span>{n}</span><div><b>{title}</b><small>{help}</small></div></li>)}</ol>
   <div className="sf-import-upload">
    <div className="sf-import-dropzone" data-dragging={dragging} onDragOver={e=>{e.preventDefault();if(!busy)setDragging(true)}} onDragLeave={()=>setDragging(false)} onDrop={e=>{e.preventDefault();setDragging(false);selectFile(e.dataTransfer.files[0])}}>
     <span className="sf-import-upload-icon"><UploadCloud size={27}/></span>
     <div><h3>بسته قالب را اینجا رها کنید</h3><p>فایل ZIP آماده نصب · حداکثر ۳ مگابایت</p></div>
     <label className="sf-import-file-button">انتخاب بسته قالب<input ref={input} type="file" aria-label="انتخاب بسته قالب" accept=".zip,application/zip" disabled={!!busy} onChange={e=>{selectFile(e.target.files?.[0]);e.target.value=""}}/></label>
    </div>
    {file&&<div className="sf-import-file-selected"><FileArchive size={22}/><div><b dir="auto">{file.name}</b><small>{(file.size/1024).toLocaleString("fa-IR",{maximumFractionDigits:0})} کیلوبایت · آماده ارسال</small></div><button type="button" className="sf-icon-button" aria-label="کنارگذاشتن فایل انتخاب‌شده" disabled={!!busy} onClick={()=>setFile(null)}><X size={18}/></button><button type="button" className="sf-primary" disabled={!!busy} onClick={()=>void send("","upload")}>{busy==="upload"?<LoaderCircle size={17} className="sf-spin"/>:<UploadCloud size={17}/>}ارسال بسته</button></div>}
    <p className="sf-import-help">فایل «بسته نصب قالب» را از طراح یا مسئول استقرار بگیرید. فایل ZIP سورس پروژه در این قسمت نصب نمی‌شود.</p>
   </div>
   <div className="sf-import-list-heading"><h3>نسخه‌های قالب <span>{items.length.toLocaleString("fa-IR")}</span></h3><button type="button" className="sf-text-button" disabled={!!busy} onClick={()=>void reload()}><RefreshCw size={15} className={busy==="refresh"?"sf-spin":undefined}/>تازه‌سازی وضعیت</button></div>
   {workerOnline===false&&<div className="sf-notice" data-kind="warning" role="status"><AlertCircle size={19}/><div><b>آماده‌سازی قالب موقتاً در دسترس نیست</b><p>می‌توانید بسته را ارسال کنید. برای آماده‌سازی و فعال‌سازی، از مسئول سیستم بخواهید سرویس استقرار را راه‌اندازی کند.</p></div></div>}
   {workerOnline===true&&!scopedPreview&&<div className="sf-notice" data-kind="warning" role="status"><AlertCircle size={19}/><p>برای آماده‌سازی انتخاب صفحات و بررسی سلامت فعال‌سازی و بازگشت، سرویس استقرار نسخهٔ ۰.۵ یا جدیدتر لازم است.</p></div>}
   {disabledReason&&<div className="sf-notice" data-kind="warning" role="status"><AlertCircle size={18}/><p>{disabledReason}</p></div>}
   {notice&&<div className="sf-notice" data-kind={notice.kind} role={notice.kind==="error"?"alert":"status"}>{notice.kind==="error"?<AlertCircle size={19}/>:<CheckCircle2 size={19}/>}<p>{notice.text}</p><button type="button" className="sf-icon-button" aria-label="بستن پیام قالب" onClick={()=>setNotice(null)}><X size={16}/></button></div>}
   {loading?<div className="sf-import-loading" role="status"><LoaderCircle size={22} className="sf-spin"/>در حال دریافت نسخه‌های قالب…</div>:!items.length&&!notice?.text&&<div className="sf-import-empty"><span><PackageCheck size={30}/></span><h3>اولین قالب فروشگاه را اضافه کنید</h3><p>بسته را در قسمت بالا انتخاب کنید. پس از آماده‌سازی، ظاهر سایت را پیش از فعال‌شدن می‌بینید.</p></div>}
   {items.map(i=>{
    const processing=!!i.operation||i.state==="preparing",working=busy===i.id,report=plans[i.id];
    const plan=report&&report.revision===i.updated_at?report.pages:undefined;
    const selected=plan?scopes[i.id]||[]:[];
    const compatible=plan?.filter(p=>p.compatible)||[],conflicts=plan?.filter(p=>!p.compatible)||[];
    const blocked=conflicts.filter(p=>p.required);
    const missing=compatible.filter(p=>p.required&&!selected.includes(p.scope));
    const reason=blocked.length?"تا رفع مشکل این صفحه‌ها، فعال‌سازی ممکن نیست. از طراح بخواهید انتقال محتوای آن‌ها را اصلاح کند. "+blocked.map(p=>p.name).join("، "):
      missing.length?"قالب جدید از نسخهٔ فعلی این صفحه‌ها پشتیبانی نمی‌کند. برای ادامه آن‌ها را هم انتخاب کنید. "+missing.map(p=>p.name).join("، "):
      selected.length>100?"در هر مرحله حداکثر ۱۰۰ صفحه را انتخاب کنید.":"";
    const ready=i.state==="ready",canPrepare=["uploaded","failed"].includes(i.state),canReview=["uploaded","failed","ready"].includes(i.state);
    const preparedSelection=ready&&sameScope(selected,i.scope);
    const canPublish=preparedSelection&&canActivate&&!processing&&!queueBusy&&!!plan&&selected.length>0&&!reason&&workerOnline===true&&scopedPreview;
    return <article key={i.id} className="sf-theme-import-card" data-state={i.state} aria-busy={working||processing}>
     <header className="sf-import-card-header"><span className="sf-import-card-icon">{i.state==="active"?<CheckCircle2 size={24}/>:<Layers size={24}/>}</span><div><h3>{i.package.label}</h3><p>نسخه <b dir="ltr">{i.package.version}</b>{i.state==="active"&&" · در حال نمایش به مشتریان"}</p></div><span className="sf-import-badge" data-state={processing?"processing":i.state} role="status">{processing?<LoaderCircle size={14} className="sf-spin"/>:i.state==="active"?<Check size={14}/>:null}{labels[i.operation||i.state]||i.state}</span></header>
     {i.message&&<div className="sf-notice" data-kind="warning" role="status"><AlertCircle size={18}/><p>{i.message}</p></div>}
     {processing&&<p className="sf-import-progress"><LoaderCircle size={17} className="sf-spin"/>عملیات در حال انجام است؛ وضعیت به‌صورت خودکار به‌روز می‌شود.</p>}
     {canReview&&!processing&&<div className="sf-import-next"><div><b>{ready?"قالب آماده بررسی شماست":"قدم بعد: آماده‌سازی قالب"}</b><p>{ready?"سازگاری محتوا را بررسی کنید، صفحات را انتخاب کنید و پیش‌نمایش را ببینید.":"ابتدا سازگاری را بررسی و صفحه‌ها را انتخاب کنید؛ سپس پیش‌نمایش همان انتخاب را آماده کنید."}</p></div>{canPrepare&&canActivate&&<button type="button" className="sf-primary" disabled={!!busy||queueBusy||workerOnline!==true||!scopedPreview||!plan||!selected.length||!!reason} onClick={()=>void send(i.id,"prepare")}>{working?<LoaderCircle size={17} className="sf-spin"/>:<ArrowLeft size={17}/>}آماده‌سازی</button>}</div>}
     {canReview&&!processing&&<div className="sf-import-card-actions"><button type="button" className="sf-secondary" disabled={!!busy} onClick={()=>void review(i.id,i.updated_at)}>{working?<LoaderCircle size={16} className="sf-spin"/>:<CheckCircle2 size={16}/>}بررسی سازگاری و انتقال محتوا</button>{preparedSelection&&previewURL(i.preview_url)&&<a className="sf-secondary" href={previewURL(i.preview_url)!} target="_blank" rel="noreferrer"><ExternalLink size={16}/>مشاهده پیش‌نمایش</a>}</div>}
     {plan&&<div className="sf-import-report" aria-label="گزارش انتقال محتوا"><div className="sf-import-report-heading"><div><b>صفحات این نسخه</b><p>{compatible.length.toLocaleString("fa-IR")} صفحه سازگار{conflicts.length>0&&" · "+conflicts.length.toLocaleString("fa-IR")+" صفحه نیازمند بررسی"}</p></div>{canReview&&canActivate&&compatible.length>0&&<button type="button" className="sf-text-button" disabled={!!busy||processing} onClick={()=>setScopes(old=>({...old,[i.id]:selected.length===compatible.length?[]:compatible.map(p=>p.scope)}))}>{selected.length===compatible.length?"لغو انتخاب همه":"انتخاب همه صفحات سازگار"}</button>}</div>
      {reason&&<div className="sf-notice" data-kind="warning" role="status"><AlertCircle size={18}/><p>{reason}</p></div>}
      {plan.length===0&&<p className="sf-import-help">صفحه‌ای برای بررسی دریافت نشد. تعریف صفحات بسته را با طراح بررسی کنید.</p>}
      {plan.map(p=><div key={p.scope} className="sf-import-page" data-compatible={p.compatible}><div className="sf-import-page-main">{canReview&&canActivate&&<input type="checkbox" aria-label={p.name+(p.new?" · جدید":"")} disabled={!p.compatible||!!busy||processing} checked={selected.includes(p.scope)} onChange={e=>setScopes(old=>({...old,[i.id]:e.target.checked?[...(old[i.id]||[]),p.scope]:(old[i.id]||[]).filter(k=>k!==p.scope)}))}/>}<span className="sf-import-page-icon">{p.compatible?<CheckCircle2 size={17}/>:<AlertCircle size={17}/>}</span><div><b>{p.name}</b><p>{p.message}</p></div><span className="sf-import-page-status">{p.required?(p.compatible?"انتخاب ضروری":"مانع فعال‌سازی"):p.new?"صفحه جدید":p.compatible?"سازگار":"نیازمند اصلاح نگاشت"}</span></div></div>)}
     </div>}
     {canReview&&canActivate&&!plan&&<p className="sf-import-help">برای انتخاب صفحه‌ها، ابتدا «بررسی سازگاری و انتقال محتوا» را بزنید.</p>}
     {ready&&canActivate&&!processing&&!preparedSelection&&<p className="sf-import-help">انتخاب صفحات تغییر کرده است. پیش از مشاهده و فعال‌سازی، پیش‌نمایش همین انتخاب را دوباره آماده کنید.</p>}
     {ready&&canActivate&&!processing&&<div className="sf-import-publish-bar"><div><b>{selected.length?selected.length.toLocaleString("fa-IR")+" صفحه برای انتشار انتخاب شده":"صفحه‌ای انتخاب نشده است"}</b><small>فقط صفحه‌های انتخاب‌شده با این نسخه فعال می‌شوند.</small></div><button type="button" className="sf-primary" disabled={!!busy||!canPublish} onClick={()=>setConfirm({id:i.id,action:"activate"})}><Check size={17}/>فعال‌سازی صفحه‌های انتخاب‌شده</button></div>}
     {confirm?.id===i.id&&(confirm.action==="activate"?canPublish:i.state==="active"&&canActivate&&!processing&&workerOnline===true&&scopedPreview)&&<div className="sf-import-confirm" role="group" aria-label={confirm.action==="activate"?"تأیید فعال‌سازی قالب":"تأیید بازگشت قالب"}><div><AlertCircle size={20}/><div><b>{confirm.action==="activate"?"قالب جدید منتشر شود؟":"به نسخه قبلی برگردیم؟"}</b><p>{confirm.action==="activate"?"صفحات انتخاب‌شده برای مشتریان نمایش داده می‌شوند. پیش از تأیید، پیش‌نمایش را بررسی کنید.":"نسخه قبلی قالب و محتوای سازگار آن بازیابی می‌شود. اگر صفحات بعداً تغییر کرده باشند، سیستم از بازنویسی آن‌ها جلوگیری می‌کند."}</p>{confirm.action==="activate"&&<p>صفحات: {plan?.filter(p=>selected.includes(p.scope)).map(p=>p.name).join("، ")}</p>}</div></div><div><button type="button" className="sf-primary" disabled={!!busy} onClick={()=>void send(i.id,confirm.action)}>{working?<LoaderCircle size={16} className="sf-spin"/>:<Check size={16}/>}تأیید</button><button type="button" className="sf-secondary" disabled={!!busy} onClick={()=>setConfirm(null)}>انصراف</button></div></div>}
     <footer className="sf-import-card-footer"><details><summary>اطلاعات فنی نسخه</summary><p>سرویس استقرار: {workerOnline===true?workerVersion||"نسخه اعلام نشده":"در دسترس نیست"} · انتقال تصاویر فهرست پویا: {listContent?"پشتیبانی می‌شود":"نیازمند نسخه ۰.۴ یا جدیدتر"}</p><code dir="ltr">{i.package.image}@{i.package.digest}</code><p dir="ltr">{i.package.platform}</p></details>{ready&&canActivate&&!processing&&<button type="button" className="sf-text-button" disabled={!!busy||queueBusy||workerOnline!==true||!scopedPreview||!plan||!selected.length||!!reason} onClick={()=>void send(i.id,"prepare")}><RefreshCw size={14}/>آماده‌سازی دوباره پیش‌نمایش</button>}{i.state==="active"&&canActivate&&!processing&&<button type="button" className="sf-text-button" disabled={!!busy||queueBusy||workerOnline!==true||!scopedPreview} onClick={()=>setConfirm({id:i.id,action:"rollback"})}><RotateCcw size={14}/>بازگشت به نسخه قبلی</button>}</footer>
    </article>
   })}
  </div>
 </details>;
}
