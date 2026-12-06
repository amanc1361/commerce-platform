"use client";

import Link from "next/link";
import {EditorialImagePicker} from "./editorial-image-picker";
import {useAdminPermissions} from "./admin-shell";
import {ManagedBody} from "./managed-content-body";
import {useAdminProductSearch} from "./admin-product-search";

import {FormEvent,useCallback,useEffect,useMemo,useState} from "react";
import {FileText,Images,LayoutGrid,Search,Trash2,Undo2} from "lucide-react";
import {api} from "@/lib/api";
import type {Collection,ContentPage,ContentSEO,RedirectRule} from "@/lib/types";
import {AdminHeroSlides} from "./admin-hero-slides";

type Workspace="showcase"|"pages"|"rows"|"redirects";
const emptySEO:ContentSEO={title:"",description:"",canonical_url:"",robots:"index,follow",og_image_url:""};
const newPage=():ContentPage=>({id:"",slug:"",title:"",body:"",status:"draft",seo:{...emptySEO}});
const newRow=():Collection=>({id:"",slug:"",title:"",is_active:false,position:0,product_ids:[]});

export function AdminContent({initialWorkspace,entry}:{initialWorkspace?:string;entry?:string} = {}){
 const permissions=useAdminPermissions();
 const canEdit=permissions.includes("content.write");
 const [pageVersions,setPageVersions]=useState<Array<{id:number;created_at:string;payload:ContentPage}>>([]);
 const [draftBusy,setDraftBusy]=useState(false);
 const startingWorkspace:Workspace=initialWorkspace==="pages"||initialWorkspace==="rows"||initialWorkspace==="redirects"?initialWorkspace:"showcase";
 const[workspace,setWorkspace]=useState<Workspace>(startingWorkspace),[pages,setPages]=useState<ContentPage[]>([]),[rows,setRows]=useState<Collection[]>([]),[redirects,setRedirects]=useState<RedirectRule[]>([]);
 const[page,setPage]=useState<ContentPage>(newPage),[row,setRow]=useState<Collection>(newRow),[redirect,setRedirect]=useState<RedirectRule>({source_path:"",target_path:"",status_code:301});
 const[productQuery,setProductQuery]=useState(""),[message,setMessage]=useState("");
 const load=useCallback(async()=>{try{const[p,c,r]=await Promise.all([api<ContentPage[]>("/admin/content/pages"),api<Collection[]>("/admin/content/collections"),api<RedirectRule[]>("/admin/content/redirects")]);setPages(p);setRows(c);setRedirects(r)}catch(error){setMessage(error instanceof Error?error.message:"دریافت محتوای سایت انجام نشد.")}},[]);
 useEffect(()=>{void load()},[load]);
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
 const {products:visibleProducts,status:productStatus}=useAdminProductSearch(productQuery,workspace==="rows");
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
 function editPage(item:ContentPage){setPage({...item,seo:{...emptySEO,...item.seo}});open("pages")}
 function editRow(item:Collection){setRow({...item,product_ids:[...item.product_ids]});setProductQuery("");open("rows")}
 async function savePage(event:FormEvent){event.preventDefault();if(!canEdit||draftBusy)return;setDraftBusy(true);try{await api(`/admin/content/pages${page.id?`/${page.id}`:""}`,{method:page.id?"PUT":"POST",body:JSON.stringify(page)});setPage(newPage());setMessage("صفحه ذخیره شد.");await load()}catch(error){setMessage(error instanceof Error?error.message:"ذخیره صفحه انجام نشد.")}finally{setDraftBusy(false)}}
 async function removePage(item:ContentPage){if(!confirm(`صفحه «${item.title}» حذف شود؟`))return;try{await api(`/admin/content/pages/${item.id}`,{method:"DELETE"});if(page.id===item.id)setPage(newPage());setMessage("صفحه حذف شد.");await load()}catch(error){setMessage(error instanceof Error?error.message:"حذف صفحه انجام نشد.")}}
 async function saveRow(event:FormEvent){event.preventDefault();if(row.is_active&&!row.product_ids.length){setMessage("برای نمایش ردیف در صفحه اصلی، حداقل یک محصول انتخاب کنید.");return}try{await api(`/admin/content/collections${row.id?`/${row.id}`:""}`,{method:row.id?"PUT":"POST",body:JSON.stringify(row)});setRow(newRow());setProductQuery("");setMessage("ردیف منتخب صفحه اصلی ذخیره شد.");await load()}catch(error){setMessage(error instanceof Error?error.message:"ذخیره ردیف منتخب انجام نشد.")}}
 async function removeRow(item:Collection){if(!confirm(`ردیف «${item.title}» حذف شود؟`))return;try{await api(`/admin/content/collections/${item.id}`,{method:"DELETE"});if(row.id===item.id)setRow(newRow());setMessage("ردیف منتخب حذف شد.");await load()}catch(error){setMessage(error instanceof Error?error.message:"حذف ردیف منتخب انجام نشد.")}}
 async function saveRedirect(event:FormEvent){event.preventDefault();try{await api("/admin/content/redirects",{method:"PUT",body:JSON.stringify(redirect)});setRedirect({source_path:"",target_path:"",status_code:301});setMessage("انتقال نشانی ذخیره شد.");await load()}catch(error){setMessage(error instanceof Error?error.message:"ذخیره انتقال انجام نشد.")}}
 async function removeRedirect(source:string){if(!confirm(`انتقال «${source}» حذف شود؟`))return;try{await api(`/admin/content/redirects?source=${encodeURIComponent(source)}`,{method:"DELETE"});setMessage("انتقال حذف شد.");await load()}catch(error){setMessage(error instanceof Error?error.message:"حذف انتقال انجام نشد.")}}
 const workspaces:Array<{id:Workspace;title:string;description:string;meta:string;icon:typeof Images}>=[
  {id:"showcase",title:"ویترین صفحه اصلی",description:"تصویر و پیام بزرگ ابتدای سایت",meta:"اسلایدها",icon:Images},
  {id:"rows",title:"ردیف‌های منتخب",description:"انتخاب محصولات برای مجموعه‌های فروشگاه",meta:`${rows.filter(item=>item.is_active).length.toLocaleString("fa-IR")} فعال`,icon:LayoutGrid},
  {id:"pages",title:"صفحات محتوایی",description:"راهنما، قوانین و مطالب ثابت",meta:`${pages.length.toLocaleString("fa-IR")} صفحه`,icon:FileText},
  {id:"redirects",title:"انتقال نشانی‌ها",description:"هدایت مسیرهای قدیمی به مسیر جدید",meta:`${redirects.length.toLocaleString("fa-IR")} قانون`,icon:Undo2},
 ];
 return <section id="content" className="admin-content">
  <div className="admin-section-title"><div><h2>مرکز محتوای سایت</h2><p>برای ویرایش، بخش موردنظر سایت را انتخاب کنید.</p></div><LayoutGrid aria-hidden="true"/></div>
  {message&&<p className="admin-message" role="status" aria-live="polite">{message}</p>}
  <nav className="content-center-links" aria-label="بخش‌های دیگر سایت">
    {permissions.includes("settings.read")&&<>
      <Link href="/admin/store?area=menu">منو و پایین سایت</Link>
      <Link href="/admin/store?area=announcement">اطلاعیه سراسری</Link>
      <Link href="/admin/store?area=images">تصاویر و لوگو</Link>
    </>}
    {permissions.includes("catalog.read")&&<>
      <Link href="/admin/products">صفحه محصولات</Link>
      {permissions.includes("catalog.write")&&<Link href="/admin/products?area=categories">دسته‌بندی‌ها</Link>}
    </>}
    <Link href="/" target="_blank" rel="noopener">مشاهده فروشگاه</Link>
  </nav>
  <div className="content-workspaces" role="group" aria-label="ابزارهای مدیریت محتوا">{workspaces.map(({id,title,description,meta,icon:Icon})=><button key={id} type="button" aria-pressed={workspace===id} onClick={()=>open(id)}><Icon/><span><b>{title}</b><small>{description}</small></span><em>{meta}</em></button>)}</div>
  {workspace==="showcase"&&<AdminHeroSlides initialID={startingWorkspace==="showcase"?entry:undefined}/>}
  {workspace==="pages"&&<div className="content-workspace-layout">
   <aside className="content-records"><header><div><b>صفحات ثبت‌شده</b><small>برای ویرایش یک صفحه را انتخاب کنید.</small></div><button type="button" onClick={()=>setPage(newPage())}>صفحه جدید</button></header>{pages.length?pages.map(item=><article key={item.id} data-selected={page.id===item.id}><button type="button" onClick={()=>editPage(item)}><b>{item.title}</b><small>/{item.slug} · {item.status==="published"?"منتشرشده":"پیش‌نویس"}</small></button><button className="icon-danger" type="button" aria-label={`حذف ${item.title}`} onClick={()=>void removePage(item)}><Trash2/></button></article>):<div className="content-empty"><FileText/><b>هنوز صفحه‌ای ندارید</b><span>صفحه‌هایی مثل قوانین، درباره ما و راهنمای خرید را بسازید.</span></div>}</aside>
   <form onSubmit={savePage} className="content-admin-card content-editor"><EditorHeader label={page.id?"ویرایش صفحه":"صفحه جدید"} title={page.title||"صفحه محتوایی"} editing={!!page.id} reset={()=>setPage(newPage())}/><label>عنوان صفحه<input required value={page.title} onChange={e=>setPage({...page,title:e.target.value})}/></label><label>نشانی صفحه<small>فقط بخش پایانی نشانی؛ بدون / وارد کنید.</small><div className="slug-field"><bdi dir="ltr">/pages/</bdi><input required dir="ltr" pattern="[^/?#]+" value={page.slug} onChange={e=>setPage({...page,slug:e.target.value})}/></div></label><label>متن صفحه<small>برای تیتر از ## استفاده کنید.</small><textarea required rows={12} value={page.body} onChange={e=>setPage({...page,body:e.target.value})}/></label><div className="content-admin-inline"><label>وضعیت<select value={page.status} onChange={e=>setPage({...page,status:e.target.value as ContentPage["status"]})}><option value="draft">پیش‌نویس</option><option value="published">منتشرشده</option></select></label><label>عنوان SEO<input value={page.seo.title} onChange={e=>setPage({...page,seo:{...page.seo,title:e.target.value}})}/></label></div><details className="content-advanced"><summary>تنظیمات پیشرفته SEO</summary><label>توضیح SEO<textarea rows={3} value={page.seo.description} onChange={e=>setPage({...page,seo:{...page.seo,description:e.target.value}})}/></label><div className="content-admin-inline"><label>نشانی canonical<input dir="ltr" value={page.seo.canonical_url} onChange={e=>setPage({...page,seo:{...page.seo,canonical_url:e.target.value}})}/></label><label>دستور robots<input dir="ltr" value={page.seo.robots} onChange={e=>setPage({...page,seo:{...page.seo,robots:e.target.value}})}/></label></div><label>تصویر اشتراک‌گذاری<input dir="ltr" value={page.seo.og_image_url} onChange={e=>setPage({...page,seo:{...page.seo,og_image_url:e.target.value}})}/></label></details>{canEdit&&<EditorialImagePicker disabled={draftBusy} onPick={og_image_url=>setPage(current=>({...current,seo:{...current.seo,og_image_url}}))}/>}
   {pageVersions.length>0&&<details className="content-advanced"><summary>نسخه‌های قبلی</summary>{pageVersions.map(version=><button type="button" key={version.id} disabled={!canEdit||draftBusy} onClick={()=>{setPage({...version.payload,id:page.id,seo:{...emptySEO,...version.payload.seo}});setMessage("نسخه قبلی در فرم باز شد.")}}>{new Date(version.created_at).toLocaleString("fa-IR",{timeZone:"Asia/Tehran"})}</button>)}</details>}
   <details className="content-advanced"><summary>پیش‌نمایش صفحه</summary><h2>{page.title}</h2><ManagedBody body={page.body}/></details><div className="content-admin-actions">{canEdit&&<><button type="button" disabled={draftBusy} onClick={()=>void pageDraft("PUT")}>ذخیره پیش‌نویس</button><button type="button" disabled={draftBusy} onClick={()=>void pageDraft("GET")}>باز کردن پیش‌نویس</button></>}<button disabled={!canEdit||draftBusy}>{page.status==="published"?"انتشار صفحه":"ذخیره صفحه مخفی"}</button></div></form>
  </div>}
  {workspace==="rows"&&<div className="content-workspace-layout">
   <aside className="content-records"><header><div><b>ردیف‌های صفحه اصلی</b><small>این موارد دسته‌بندی فروشگاه نیستند.</small></div><button type="button" onClick={()=>setRow(newRow())}>ردیف جدید</button></header><div className="content-info-note">برای نمایش موقت محصولاتی مثل «پرفروش‌ها» یا «پیشنهاد هفته» استفاده کنید. دسته‌بندی محصولات از بخش محصولات مدیریت می‌شود.</div>{rows.length?rows.map(item=><article key={item.id} data-selected={row.id===item.id}><button type="button" onClick={()=>editRow(item)}><b>{item.title}</b><small>{item.product_ids.length.toLocaleString("fa-IR")} محصول · {item.is_active?"نمایش در خانه":"مخفی"}</small></button><button className="icon-danger" type="button" aria-label={`حذف ${item.title}`} onClick={()=>void removeRow(item)}><Trash2/></button></article>):<div className="content-empty"><LayoutGrid/><b>هنوز ردیف منتخبی ندارید</b><span>در این حالت صفحه اصلی از محصولات پیشنهادی خودکار استفاده می‌کند.</span></div>}</aside>
   <form onSubmit={saveRow} className="content-admin-card content-editor"><EditorHeader label={row.id?"ویرایش ردیف":"ردیف جدید"} title={row.title||"ردیف منتخب صفحه اصلی"} editing={!!row.id} reset={()=>setRow(newRow())}/><label>عنوان نمایشی<input required value={row.title} onChange={e=>setRow({...row,title:e.target.value})} placeholder="مثلاً پرفروش‌های این هفته"/></label><label>شناسه داخلی<small>برای مدیریت فنی است و به معنی دسته‌بندی نیست.</small><input required dir="ltr" pattern="[^/?#]+" value={row.slug} onChange={e=>setRow({...row,slug:e.target.value})} placeholder="weekly-best"/></label><div className="content-admin-inline"><label>ترتیب نمایش<input type="number" min="0" value={row.position} onChange={e=>setRow({...row,position:Number(e.target.value)})}/></label><label className="publish-toggle"><input type="checkbox" checked={row.is_active} onChange={e=>setRow({...row,is_active:e.target.checked})}/><span><b>نمایش در صفحه اصلی</b><small>{row.is_active?"پس از ذخیره قابل مشاهده است":"فعلاً مخفی می‌ماند"}</small></span></label></div><fieldset><legend>محصولات این ردیف <small>{row.product_ids.length.toLocaleString("fa-IR")} انتخاب</small></legend><label className="content-product-search"><Search/><input value={productQuery} onChange={e=>setProductQuery(e.target.value)} placeholder="نام، مدل، SKU یا بارکد"/></label><div className="content-product-options">{visibleProducts.length?visibleProducts.map(product=><label key={product.product_id} data-selected={selectedProducts.has(product.product_id)}><input type="checkbox" checked={selectedProducts.has(product.product_id)} onChange={e=>setRow({...row,product_ids:e.target.checked?[...row.product_ids,product.product_id]:row.product_ids.filter(id=>id!==product.product_id)})}/><span>{product.name}</span></label>):<p>{productStatus}</p>}</div></fieldset><div className="content-admin-actions"><button>{row.id?"ذخیره تغییرات":"ایجاد ردیف"}</button></div></form>
  </div>}
  {workspace==="redirects"&&<div className="content-workspace-single"><div className="content-info-note">اگر نشانی یک صفحه تغییر کرده، مسیر قدیمی را به مسیر جدید هدایت کنید تا کاربران و موتورهای جست‌وجو به صفحه درست برسند.</div><form onSubmit={saveRedirect} className="content-admin-card redirect-form"><h3>انتقال نشانی جدید</h3><div className="redirect-fields"><label>از مسیر<input required dir="ltr" placeholder="/old-page" value={redirect.source_path} onChange={e=>setRedirect({...redirect,source_path:e.target.value})}/></label><label>به مسیر<input required dir="ltr" placeholder="/new-page" value={redirect.target_path} onChange={e=>setRedirect({...redirect,target_path:e.target.value})}/></label><label>نوع<select value={redirect.status_code} onChange={e=>setRedirect({...redirect,status_code:Number(e.target.value) as 301|308})}><option value="301">301 دائمی</option><option value="308">308 دائمی</option></select></label><button>ذخیره انتقال</button></div><div className="redirect-list">{redirects.length?redirects.map(item=><div key={item.source_path}><bdi dir="ltr">{item.source_path} ← {item.target_path}</bdi><span>{item.status_code}</span><button type="button" className="danger" onClick={()=>void removeRedirect(item.source_path)}>حذف</button></div>):<div className="content-empty compact"><Undo2/><b>انتقالی ثبت نشده است</b></div>}</div></form></div>}
 </section>
}

function EditorHeader({label,title,editing,reset}:{label:string;title:string;editing:boolean;reset:()=>void}){return <header><div><small>{label}</small><h3>{title}</h3></div>{editing&&<button type="button" className="secondary" onClick={reset}>انصراف</button>}</header>}
