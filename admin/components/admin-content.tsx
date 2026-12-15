"use client";
import {AdminDraftRecovery} from "./admin-draft-recovery";

import {useStorefrontFeatures} from "./use-storefront-features";
import {StorefrontNavigation} from "./storefront-navigation";
import {AdminImageField} from "./admin-image-field";
import {useAdminPermissions} from "./admin-shell";
import {ManagedBody} from "./managed-content-body";
import {useAdminProductSearch} from "./admin-product-search";

import {FormEvent,useCallback,useEffect,useMemo,useState} from "react";
import {FileText,LayoutGrid,Search,Trash2,Undo2} from "lucide-react";
import {api} from "@/lib/api";
import type {Collection,ContentPage,ContentSEO,RedirectRule} from "@/lib/types";
import {AdminHeroSlides} from "./admin-hero-slides";

type Workspace="showcase"|"pages"|"rows"|"redirects";
const emptySEO:ContentSEO={title:"",description:"",canonical_url:"",robots:"index,follow",og_image_url:""};
const newPage=():ContentPage=>({id:"",slug:"",title:"",body:"",status:"draft",seo:{...emptySEO}});
function suggestPath(title:string) {
 return Array.from(title.trim().replace(/[^\p{L}\p{N}]+/gu,"-").replace(/^-|-$/g,"")).slice(0,160).join("");
}
const newRow=():Collection=>({id:"",slug:"",title:"",is_active:false,position:0,product_ids:[]});

export function AdminContent({initialWorkspace,entry}:{initialWorkspace?:string;entry?:string} = {}){
 const {features}=useStorefrontFeatures();
 const permissions=useAdminPermissions();
 const canEdit=permissions.includes("content.write");
 const canChooseProducts=permissions.includes("catalog.read");
 const [pageVersions,setPageVersions]=useState<Array<{id:number;created_at:string;payload:ContentPage}>>([]);
 const [draftBusy,setDraftBusy]=useState(false);
 const startingWorkspace:Workspace=initialWorkspace==="pages"||initialWorkspace==="rows"||initialWorkspace==="redirects"?initialWorkspace:"showcase";
 const[workspace,setWorkspace]=useState<Workspace>(startingWorkspace),[pages,setPages]=useState<ContentPage[]>([]),[rows,setRows]=useState<Collection[]>([]),[redirects,setRedirects]=useState<RedirectRule[]>([]);
 const[page,setPage]=useState<ContentPage>(newPage),[row,setRow]=useState<Collection>(newRow),[redirect,setRedirect]=useState<RedirectRule>({source_path:"",target_path:"",status_code:301});
 const[productQuery,setProductQuery]=useState(""),[message,setMessage]=useState("");
 const load=useCallback(async(signal?:AbortSignal)=>{
   try{
     if(workspace==="pages")setPages(await api<ContentPage[]>("/admin/content/pages",{signal}));
     if(workspace==="rows")setRows(await api<Collection[]>("/admin/content/collections",{signal}));
     if(workspace==="redirects")setRedirects(await api<RedirectRule[]>("/admin/content/redirects",{signal}));
   }catch(error){if(!signal?.aborted)setMessage(error instanceof Error?error.message:"دریافت محتوای سایت انجام نشد.")}
 },[workspace]);
 useEffect(()=>{const controller=new AbortController();void load(controller.signal);return ()=>controller.abort()},[load]);
 const savedPage=pages.find(item=>item.id===page.id);
 const pageBase=savedPage?{...savedPage,seo:{...emptySEO,...savedPage.seo}}:newPage();
 const rowBase=rows.find(item=>item.id===row.id)??newRow();
 const dirty=canEdit&&(workspace==="pages"?JSON.stringify(page)!==JSON.stringify(pageBase):
   workspace==="rows"?JSON.stringify(row)!==JSON.stringify(rowBase):
   workspace==="redirects"?!!(redirect.source_path||redirect.target_path||redirect.status_code!==301):false);
 const mayReset=()=>!draftBusy&&(!dirty||window.confirm("تغییرات ذخیره نشده‌اند. آن‌ها را کنار می‌گذارید؟"));
 const [selectedEntry,setSelectedEntry]=useState("");
 useEffect(()=>{
   if(!entry || selectedEntry===entry) return;
   if(startingWorkspace==="pages"){
     const match=pages.find(item=>item.slug===entry);
     if(match){setPage({...match,seo:{...emptySEO,...match.seo}});setSelectedEntry(entry)}
   }else if(startingWorkspace==="rows"){
     const match=rows.find(item=>item.id===entry);
     if(match){setRow({...match,product_ids:[...match.product_ids]});setSelectedEntry(entry)}
   }
 },[entry,startingWorkspace,selectedEntry,pages,rows]);
 const selectedProducts=useMemo(()=>new Set(row.product_ids),[row.product_ids]);
 const {products:visibleProducts,status:productStatus}=useAdminProductSearch(productQuery,workspace==="rows"&&canChooseProducts);
 useEffect(()=>{
   setPageVersions([]);
   if(!page.id || workspace!=="pages")return;
   const controller=new AbortController();
   api<typeof pageVersions>(`/admin/content/versions/page/${page.id}`,{signal:controller.signal})
     .then(items=>{if(!controller.signal.aborted)setPageVersions(items)})
     .catch(()=>{if(!controller.signal.aborted)setMessage("نسخه‌های قبلی دریافت نشد.")});
   return ()=>controller.abort();
 },[page.id,workspace]);
 async function pageDraft(method:"GET"|"PUT"){
   if(!canEdit||draftBusy)return;
   setDraftBusy(true);
   try{
     const saved=await api<ContentPage|null>(`/admin/content/drafts/page/${page.id||"new"}`,method==="PUT"?{method,body:JSON.stringify(page)}:{});
     if(method==="GET"&&saved)setPage({...saved,id:page.id,seo:{...emptySEO,...saved.seo}});
     setMessage(method==="PUT"?"پیش‌نویس ذخیره شد.":saved?"پیش‌نویس باز شد.":"پیش‌نویسی ثبت نشده است.");
   }catch(error){setMessage(error instanceof Error?error.message:"پیش‌نویس در دسترس نیست.")}
   finally{setDraftBusy(false)}
 }
 function open(next:Workspace){setWorkspace(next);setMessage("")}
 function editPage(item:ContentPage){if(!mayReset())return;setPage({...item,seo:{...emptySEO,...item.seo}});open("pages")}
 function editRow(item:Collection){if(!mayReset())return;setRow({...item,product_ids:[...item.product_ids]});setProductQuery("");open("rows")}
 async function savePage(event:FormEvent){event.preventDefault();if(!canEdit||draftBusy)return;setDraftBusy(true);try{await api(`/admin/content/pages${page.id?`/${page.id}`:""}`,{method:page.id?"PUT":"POST",body:JSON.stringify(page)});setPage(newPage());setMessage("صفحه ذخیره شد.");await load()}catch(error){setMessage(error instanceof Error?error.message:"ذخیره صفحه انجام نشد.")}finally{setDraftBusy(false)}}
 async function removePage(item:ContentPage){if(!canEdit||draftBusy)return;if(!confirm(`صفحه «${item.title}» حذف شود؟`))return;try{await api(`/admin/content/pages/${item.id}`,{method:"DELETE"});if(page.id===item.id)setPage(newPage());setMessage("صفحه حذف شد.");await load()}catch(error){setMessage(error instanceof Error?error.message:"حذف صفحه انجام نشد.")}}
 async function saveRow(event:FormEvent){event.preventDefault();if(!canEdit)return;if(row.is_active&&!row.product_ids.length){setMessage("برای نمایش ردیف در صفحه اصلی، حداقل یک محصول انتخاب کنید.");return}try{await api(`/admin/content/collections${row.id?`/${row.id}`:""}`,{method:row.id?"PUT":"POST",body:JSON.stringify(row)});setRow(newRow());setProductQuery("");setMessage("مجموعه محصولات ذخیره شد.");await load()}catch(error){setMessage(error instanceof Error?error.message:"ذخیره ردیف منتخب انجام نشد.")}}
 async function removeRow(item:Collection){if(!confirm(`ردیف «${item.title}» حذف شود؟`))return;try{await api(`/admin/content/collections/${item.id}`,{method:"DELETE"});if(row.id===item.id)setRow(newRow());setMessage("ردیف منتخب حذف شد.");await load()}catch(error){setMessage(error instanceof Error?error.message:"حذف ردیف منتخب انجام نشد.")}}
 async function saveRedirect(event:FormEvent){event.preventDefault();if(!canEdit)return;try{await api("/admin/content/redirects",{method:"PUT",body:JSON.stringify(redirect)});setRedirect({source_path:"",target_path:"",status_code:301});setMessage("انتقال نشانی ذخیره شد.");await load()}catch(error){setMessage(error instanceof Error?error.message:"ذخیره انتقال انجام نشد.")}}
 async function removeRedirect(source:string){if(!confirm(`انتقال «${source}» حذف شود؟`))return;try{await api(`/admin/content/redirects?source=${encodeURIComponent(source)}`,{method:"DELETE"});setMessage("انتقال حذف شد.");await load()}catch(error){setMessage(error instanceof Error?error.message:"حذف انتقال انجام نشد.")}}
 return <section id="content" className="admin-content">
 {workspace==="pages"&&<AdminDraftRecovery id="content-page:editor" label="صفحه ثابت" value={page} baseline={pageBase} dirty={dirty} enabled={canEdit} busy={draftBusy} restore={setPage}/>}
 {workspace==="rows"&&<AdminDraftRecovery id="content-row:editor" label="مجموعه محصولات" value={row} baseline={rowBase} dirty={dirty} enabled={canEdit} busy={draftBusy} restore={setRow}/>}
 {workspace==="redirects"&&<AdminDraftRecovery id="content-redirect:editor" label="انتقال نشانی" value={redirect} baseline={null} dirty={dirty} enabled={canEdit} busy={draftBusy} restore={setRedirect}/>}

  <StorefrontNavigation active={workspace} features={features} dirty={dirty} busy={draftBusy}/>
  {message&&<p className="admin-message" role="status" aria-live="polite">{message}</p>}
  {workspace==="showcase"&&features.showcase!==false&&<p className="content-info-note">این اسلایدها فقط در قالب‌هایی دیده می‌شوند که از فهرست اسلایدها استفاده می‌کنند. برای تغییر بنر اختصاصی، «تصاویر و متن قالب» را باز کنید.</p>}
  {workspace==="showcase"&&<AdminHeroSlides initialID={startingWorkspace==="showcase"?entry:undefined}/>}
  {workspace==="pages"&&<div className="content-workspace-layout">
   <aside className="content-records"><header><div><b>صفحات ثبت‌شده</b><small>برای ویرایش یک صفحه را انتخاب کنید.</small></div>{canEdit&&<button type="button" onClick={()=>mayReset()&&setPage(newPage())}>صفحه جدید</button>}</header>{pages.length?pages.map(item=><article key={item.id} data-selected={page.id===item.id}><button type="button" onClick={()=>editPage(item)}><b>{item.title}</b><small>/{item.slug} · {item.status==="published"?"منتشرشده":"پیش‌نویس"}</small></button>{canEdit&&<button className="icon-danger" type="button" aria-label={`حذف ${item.title}`} onClick={()=>void removePage(item)}><Trash2/></button>}</article>):<div className="content-empty"><FileText/><b>هنوز صفحه‌ای ندارید</b><span>صفحه‌هایی مثل قوانین، درباره ما و راهنمای خرید را بسازید.</span></div>}</aside>
   <form onSubmit={savePage} className="content-admin-card content-editor"><fieldset className="content-permission-fields" disabled={!canEdit}><EditorHeader label={page.id?"ویرایش صفحه":"صفحه جدید"} title={page.title||"صفحه محتوایی"} editing={!!page.id} reset={()=>mayReset()&&setPage(newPage())}/><label>عنوان صفحه<input required value={page.title} onChange={e=>setPage({...page,title:e.target.value,slug:!page.id&&(!page.slug||page.slug===suggestPath(page.title))?suggestPath(e.target.value):page.slug})}/></label><label>نشانی صفحه<small>از روی عنوان ساخته می‌شود. در صورت نیاز آن را تغییر دهید.</small><div className="slug-field"><bdi dir="ltr">/pages/</bdi><input required dir="ltr" pattern="[^/?#]+" value={page.slug} onChange={e=>setPage({...page,slug:e.target.value})}/></div></label><label>متن صفحه<small>متن را اینجا بنویسید. پیش‌نمایش را پیش از انتشار بررسی کنید.</small><textarea required rows={12} value={page.body} onChange={e=>setPage({...page,body:e.target.value})}/></label><div className="content-admin-inline"><label>وضعیت<select value={page.status} onChange={e=>setPage({...page,status:e.target.value as ContentPage["status"]})}><option value="draft">پیش‌نویس</option><option value="published">منتشرشده</option></select></label><label>عنوان SEO<input value={page.seo.title} onChange={e=>setPage({...page,seo:{...page.seo,title:e.target.value}})}/></label></div><details className="content-advanced"><summary>تنظیمات پیشرفته SEO</summary><label>توضیح SEO<textarea rows={3} value={page.seo.description} onChange={e=>setPage({...page,seo:{...page.seo,description:e.target.value}})}/></label><div className="content-admin-inline"><label>نشانی canonical<input dir="ltr" value={page.seo.canonical_url} onChange={e=>setPage({...page,seo:{...page.seo,canonical_url:e.target.value}})}/></label><label>دستور robots<input dir="ltr" value={page.seo.robots} onChange={e=>setPage({...page,seo:{...page.seo,robots:e.target.value}})}/></label></div><AdminImageField label="تصویر اشتراک‌گذاری صفحه" value={page.seo.og_image_url} endpoint="/admin/content/media" disabled={!canEdit||draftBusy} onBusy={setDraftBusy} onChange={og_image_url=>setPage(current=>({...current,seo:{...current.seo,og_image_url}}))}/></details>
   {pageVersions.length>0&&<details className="content-advanced"><summary>نسخه‌های قبلی</summary>{pageVersions.map(version=><button type="button" key={version.id} disabled={!canEdit||draftBusy} onClick={()=>{if(!mayReset())return;setPage({...version.payload,id:page.id,seo:{...emptySEO,...version.payload.seo}});setMessage("نسخه قبلی در فرم باز شد.")}}>{new Date(version.created_at).toLocaleString("fa-IR",{timeZone:"Asia/Tehran"})}</button>)}</details>}
   <details className="content-advanced"><summary>پیش‌نمایش صفحه</summary><h2>{page.title}</h2><ManagedBody body={page.body}/></details><div className="content-admin-actions">{canEdit&&<><button type="button" disabled={draftBusy} onClick={()=>void pageDraft("PUT")}>ذخیره پیش‌نویس</button><button type="button" disabled={draftBusy} onClick={()=>mayReset()&&void pageDraft("GET")}>باز کردن پیش‌نویس</button></>}<button disabled={!canEdit||draftBusy}>{page.status==="published"?"انتشار صفحه":"ذخیره صفحه مخفی"}</button></div></fieldset></form>
  </div>}
  {workspace==="rows"&&<div className="content-workspace-layout">
   <aside className="content-records"><header><div><b>مجموعه‌های محصول</b><small>محصولات دلخواه را در یک مجموعه کنار هم بگذارید.</small></div>{canEdit&&<button type="button" onClick={()=>mayReset()&&setRow(newRow())}>مجموعه جدید</button>}</header><div className="content-info-note">برای نمایش موقت محصولاتی مثل «پرفروش‌ها» یا «پیشنهاد هفته» استفاده کنید. دسته‌بندی محصولات از بخش محصولات مدیریت می‌شود.</div>{rows.length?rows.map(item=><article key={item.id} data-selected={row.id===item.id}><button type="button" onClick={()=>editRow(item)}><b>{item.title}</b><small>{item.product_ids.length.toLocaleString("fa-IR")} محصول · {item.is_active?"نمایش در خانه":"مخفی"}</small></button>{canEdit&&<button className="icon-danger" type="button" aria-label={`حذف ${item.title}`} onClick={()=>void removeRow(item)}><Trash2/></button>}</article>):<div className="content-empty"><LayoutGrid/><b>هنوز ردیف منتخبی ندارید</b><span>برای شروع، عنوان مجموعه را بنویسید و محصولات را انتخاب کنید.</span></div>}</aside>
   <form onSubmit={saveRow} className="content-admin-card content-editor"><fieldset className="content-permission-fields" disabled={!canEdit}><EditorHeader label={row.id?"ویرایش مجموعه":"مجموعه جدید"} title={row.title||"مجموعه محصولات"} editing={!!row.id} reset={()=>mayReset()&&setRow(newRow())}/><label>عنوان نمایشی<input required value={row.title} onChange={e=>setRow({...row,title:e.target.value,slug:!row.id&&(!row.slug||row.slug===suggestPath(row.title))?suggestPath(e.target.value):row.slug})} placeholder="مثلاً پرفروش‌های این هفته"/></label><label>شناسه مجموعه<small>از عنوان ساخته می‌شود. برای مجموعه‌های موجود آن را ثابت نگه دارید.</small><input required dir="ltr" pattern="[^/?#]+" value={row.slug} onChange={e=>setRow({...row,slug:e.target.value})} placeholder="weekly-best"/></label><div className="content-admin-inline"><label>ترتیب نمایش<input type="number" min="0" value={row.position} onChange={e=>setRow({...row,position:Number(e.target.value)})}/></label><label className="publish-toggle"><input type="checkbox" checked={row.is_active} onChange={e=>setRow({...row,is_active:e.target.checked})}/><span><b>نمایش در صفحه اصلی</b><small>{row.is_active?"در قالب‌های پشتیبان نمایش داده می‌شود":"فعلاً مخفی می‌ماند"}</small></span></label></div><fieldset><legend>محصولات این مجموعه <small>{row.product_ids.length.toLocaleString("fa-IR")} انتخاب</small></legend>{canChooseProducts?<><label className="content-product-search"><Search/><input value={productQuery} onChange={e=>setProductQuery(e.target.value)} placeholder="نام، مدل، SKU یا بارکد"/></label><div className="content-product-options">{visibleProducts.length?visibleProducts.map(product=><label key={product.product_id} data-selected={selectedProducts.has(product.product_id)}><input type="checkbox" checked={selectedProducts.has(product.product_id)} onChange={e=>setRow({...row,product_ids:e.target.checked?[...row.product_ids,product.product_id]:row.product_ids.filter(id=>id!==product.product_id)})}/><span>{product.name}</span></label>):<p>{productStatus}</p>}</div></>:<p>انتخاب کالا به دسترسی مشاهده کاتالوگ نیاز دارد. فهرست فعلی حفظ می‌شود.</p>}</fieldset><div className="content-admin-actions">{canEdit&&<button>{row.id?"ذخیره تغییرات":"ایجاد مجموعه"}</button>}</div></fieldset></form>
  </div>}
  {workspace==="redirects"&&<div className="content-workspace-single"><div className="content-info-note">اگر نشانی یک صفحه تغییر کرده، مسیر قدیمی را به مسیر جدید هدایت کنید تا کاربران و موتورهای جست‌وجو به صفحه درست برسند.</div><form onSubmit={saveRedirect} className="content-admin-card redirect-form">{canEdit&&<><h3>انتقال نشانی جدید</h3><div className="redirect-fields"><label>از مسیر<input required dir="ltr" placeholder="/old-page" value={redirect.source_path} onChange={e=>setRedirect({...redirect,source_path:e.target.value})}/></label><label>به مسیر<input required dir="ltr" placeholder="/new-page" value={redirect.target_path} onChange={e=>setRedirect({...redirect,target_path:e.target.value})}/></label><label>نوع<select value={redirect.status_code} onChange={e=>setRedirect({...redirect,status_code:Number(e.target.value) as 301|308})}><option value="301">301 دائمی</option><option value="308">308 دائمی</option></select></label><button>ذخیره انتقال</button></div></>}<div className="redirect-list">{redirects.length?redirects.map(item=><div key={item.source_path}><bdi dir="ltr">{item.source_path} ← {item.target_path}</bdi><span>{item.status_code}</span>{canEdit&&<button type="button" className="danger" onClick={()=>void removeRedirect(item.source_path)}>حذف</button>}</div>):<div className="content-empty compact"><Undo2/><b>انتقالی ثبت نشده است</b></div>}</div></form></div>}
 </section>
}

function EditorHeader({label,title,editing,reset}:{label:string;title:string;editing:boolean;reset:()=>void}){return <header><div><small>{label}</small><h3>{title}</h3></div>{editing&&<button type="button" className="secondary" onClick={reset}>انصراف</button>}</header>}
