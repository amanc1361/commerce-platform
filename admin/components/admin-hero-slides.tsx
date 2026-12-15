"use client";
import {AdminDraftRecovery} from "./admin-draft-recovery";

import {useNavigationGuard} from "./admin-navigation-guard";
import {EditorialImagePicker} from "./editorial-image-picker";
import {useAdminPermissions} from "./admin-shell";
import {FormEvent,useCallback,useEffect,useState} from "react";
import {ChevronDown,ChevronUp,ImagePlus,Plus,Trash2} from "lucide-react";
import {api} from "@/lib/api";
import {publicMediaUrl} from "@/lib/media-url";
import type {Category,HeroSlide} from "@/lib/types";

type AdminCategory={id:string;slug:string;name:string;image_url:string;product_count:number;parent_id:string};
const empty:HeroSlide={id:"",title:"",eyebrow:"",description:"",desktop_image_url:"",mobile_image_url:"",image_alt:"",cta_label:"",cta_href:"",is_active:true,position:0,starts_at:null,ends_at:null,category_ids:[],categories:[]};
function localDate(value:string|null){if(!value)return "";if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return value;return new Date(value).toISOString().slice(0,16)}
function isoDate(value:string){return value?new Date(value).toISOString():null}

type HeroVersion={id:number;created_at:string;payload:HeroSlide};
export function AdminHeroSlides({initialID}:{initialID?:string}={}){
 const permissions=useAdminPermissions();
 const canWrite=permissions.includes("content.write");
 const [versions,setVersions]=useState<HeroVersion[]>([]);
 const [device,setDevice]=useState<"desktop"|"mobile">("desktop");
 const [openedID,setOpenedID]=useState("");

 const[items,setItems]=useState<HeroSlide[]>([]),[categories,setCategories]=useState<AdminCategory[]>([]),[slide,setSlide]=useState<HeroSlide>({...empty}),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const original=items.find(item=>item.id===slide.id);
 const dirty=canWrite&&JSON.stringify(slide)!==JSON.stringify(original?normalize(original):empty);
 useNavigationGuard(dirty,busy);
 const mayReplace=()=>!busy&&(!dirty||window.confirm("تغییرات ذخیره‌نشدهٔ این اسلاید کنار گذاشته شود؟"));
 const load=useCallback(async()=>{try{const[nextItems,nextCategories]=await Promise.all([api<HeroSlide[]>("/admin/content/hero-slides"),permissions.includes("catalog.read")?api<AdminCategory[]>("/admin/categories"):api<Category[]>("/categories").then(items=>items.map(item=>({id:item.id,slug:item.slug,name:item.name,image_url:item.image??"",product_count:item.count,parent_id:item.parentId??""})))]);setItems(nextItems);setCategories(nextCategories)}catch(error){setMessage(error instanceof Error?error.message:"دریافت اطلاعات ویترین انجام نشد.")}},[permissions]);
 useEffect(()=>{void load()},[load]);
 useEffect(()=>{
   if(!initialID||openedID===initialID)return;
   const item=items.find(value=>value.id===initialID);
   if(item){edit(item);setOpenedID(initialID)}
 },[initialID,items,openedID]);
 useEffect(()=>{
   setVersions([]);
   if(!slide.id)return;
   const controller=new AbortController();
   api<HeroVersion[]>(`/admin/content/versions/hero/${slide.id}`,{signal:controller.signal})
     .then(items=>{if(!controller.signal.aborted)setVersions(items)})
     .catch(()=>{if(!controller.signal.aborted)setMessage("نسخه‌های قبلی دریافت نشد.")});
   return ()=>controller.abort();
 },[slide.id]);
 async function draft(action:"GET"|"PUT"){
   if(!canWrite||busy)return;
   setBusy(true);
   try{
     const saved=await api<HeroSlide|null>(`/admin/content/drafts/hero/${slide.id||"new"}`,
       action==="PUT"?{method:"PUT",body:JSON.stringify(slide)}:{});
     if(action==="GET"&&saved)edit({...saved,id:slide.id});
     setMessage(action==="PUT"?"پیش‌نویس ذخیره شد.":saved?"پیش‌نویس بارگذاری شد.":"پیش‌نویسی ثبت نشده است.");
   }catch(error){setMessage(error instanceof Error?error.message:"پیش‌نویس در دسترس نیست.")}
   finally{setBusy(false)}
 }

 function reset(){if(!mayReplace())return;setSlide({...empty});setMessage("")}
 function normalize(item:HeroSlide){return {...empty,...item,eyebrow:item.eyebrow??"",description:item.description??"",cta_label:item.cta_label??"",cta_href:item.cta_href??"",category_ids:item.category_ids||[],categories:item.categories||[],desktop_image_url:publicMediaUrl(item.desktop_image_url),mobile_image_url:publicMediaUrl(item.mobile_image_url),starts_at:item.starts_at?localDate(item.starts_at):null,ends_at:item.ends_at?localDate(item.ends_at):null}}
 function edit(item:HeroSlide){setSlide(normalize(item));setMessage("")}
 function toggleCategory(id:string){setSlide(current=>({...current,category_ids:current.category_ids.includes(id)?current.category_ids.filter(item=>item!==id):current.category_ids.length<8?[...current.category_ids,id]:current.category_ids}))}
 function moveCategory(index:number,step:number){setSlide(current=>{const next=[...current.category_ids],target=index+step;if(target<0||target>=next.length)return current;[next[index],next[target]]=[next[target],next[index]];return{...current,category_ids:next}})}
 async function upload(file:File,field:"desktop_image_url"|"mobile_image_url"){if(!canWrite||busy)return;setBusy(true);setMessage("در حال بارگذاری تصویر…");try{const data=new FormData();data.set("file",file);const result=await api<{url:string}>("/admin/content/media",{method:"POST",body:data});setSlide(current=>({...current,[field]:publicMediaUrl(result.url)}));setMessage("تصویر بارگذاری شد؛ برای ثبت نهایی دکمه ذخیره را بزنید.")}catch(error){setMessage(error instanceof Error?error.message:"بارگذاری تصویر انجام نشد.")}finally{setBusy(false)}}
 async function save(event:FormEvent){event.preventDefault();if(!canWrite||busy)return;if(!slide.desktop_image_url){setMessage("ابتدا تصویر اصلی را انتخاب کنید.");return}if(Boolean(slide.cta_label.trim())!==Boolean(slide.cta_href.trim())){setMessage("متن و نشانی دکمه باید با هم تکمیل شوند.");return}if(slide.cta_href&&!slide.cta_href.startsWith("/")){setMessage("نشانی دکمه باید یک مسیر داخلی باشد و با / شروع شود.");return}setBusy(true);try{const payload={...slide,desktop_image_url:publicMediaUrl(slide.desktop_image_url),mobile_image_url:publicMediaUrl(slide.mobile_image_url),starts_at:slide.starts_at?isoDate(slide.starts_at):null,ends_at:slide.ends_at?isoDate(slide.ends_at):null};await api(`/admin/content/hero-slides${slide.id?`/${slide.id}`:""}`,{method:slide.id?"PUT":"POST",body:JSON.stringify(payload)});setSlide({...empty});setMessage("اسلاید ذخیره شد. نمایش آن به زمان‌بندی و پشتیبانی قالب بستگی دارد.");await load()}catch(error){setMessage(error instanceof Error?error.message:"ذخیره اسلاید انجام نشد.")}finally{setBusy(false)}}
 async function remove(id:string){if(!canWrite||busy||!confirm("این اسلاید حذف شود؟"))return;try{await api(`/admin/content/hero-slides/${id}`,{method:"DELETE"});if(slide.id===id)setSlide({...empty});await load();setMessage("اسلاید حذف شد.")}catch(error){setMessage(error instanceof Error?error.message:"حذف اسلاید انجام نشد.")}}
 return <section className="hero-admin">
  <AdminDraftRecovery id="hero-slide-editor" label="اسلاید" value={slide} baseline={original?normalize(original):empty} dirty={dirty} enabled={canWrite} busy={busy} restore={setSlide}/>

  <header><h2>اسلایدهای مستقل</h2><button type="button" className="hero-new-button" disabled={!canWrite||busy} onClick={reset}><Plus aria-hidden="true"/> اسلاید جدید</button></header>
  <p className="hero-admin-message" role="status" aria-live="polite">{message}</p>
  <div className="hero-admin-layout"><form onSubmit={save} className="content-admin-card hero-admin-form">
   <fieldset className="content-permission-fields" disabled={!canWrite}>
   <div className="hero-form-title"><span>{slide.id?"ویرایش اسلاید":"ساخت اسلاید"}</span><h3>{slide.title||"اسلاید جدید"}</h3></div>
   <section className="hero-form-section"><div className="hero-step"><b>۱</b><div><strong>متن اسلاید</strong><small>عنوان و توضیحی که روی تصویر دیده می‌شود</small></div></div><label>عنوان اصلی<input required value={slide.title} onChange={event=>setSlide({...slide,title:event.target.value})}/></label><label>توضیح کوتاه<textarea rows={3} value={slide.description} onChange={event=>setSlide({...slide,description:event.target.value})}/></label><div className="content-admin-inline"><label>متن کوچک بالای عنوان <small>اختیاری</small><input value={slide.eyebrow} onChange={event=>setSlide({...slide,eyebrow:event.target.value})} placeholder="پیشنهاد ویژه"/></label><label>توضیح تصویر<input required value={slide.image_alt} onChange={event=>setSlide({...slide,image_alt:event.target.value})} placeholder="شرح کوتاه محتوای تصویر"/></label></div><div className="content-admin-inline"><label>متن دکمه <small>اختیاری</small><input value={slide.cta_label} onChange={event=>setSlide({...slide,cta_label:event.target.value})} placeholder="مشاهده پیشنهادها"/></label><label>نشانی دکمه <small>مسیر داخلی</small><input dir="ltr" value={slide.cta_href} onChange={event=>setSlide({...slide,cta_href:event.target.value})} placeholder="/shop" pattern="/.*"/></label></div><small>برای نمایش دکمه، متن و نشانی را با هم وارد کنید.</small></section>
   <section className="hero-form-section"><div className="hero-step"><b>۲</b><div><strong>تصاویر</strong><small>تصویر اصلی اجباری و تصویر موبایل اختیاری است</small></div></div><div className="hero-image-inputs"><label><span><strong>تصویر اصلی</strong><b>اجباری · ۱۶:۷</b></span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={event=>event.target.files?.[0]&&void upload(event.target.files[0],"desktop_image_url")}/>{slide.desktop_image_url?<img src={publicMediaUrl(slide.desktop_image_url)} alt="پیش‌نمایش تصویر اصلی"/>:<span className="hero-upload-placeholder"><ImagePlus/> انتخاب تصویر</span>}</label><label><span><strong>تصویر موبایل</strong><b>اختیاری · عمودی</b></span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={event=>event.target.files?.[0]&&void upload(event.target.files[0],"mobile_image_url")}/>{slide.mobile_image_url?<img src={publicMediaUrl(slide.mobile_image_url)} alt="پیش‌نمایش تصویر موبایل"/>:<span className="hero-upload-placeholder"><ImagePlus/> انتخاب تصویر</span>}</label></div></section>
   {canWrite&&<div className="content-admin-inline">
    <div><span>تصویر دسکتاپ</span><EditorialImagePicker disabled={busy} onPick={desktop_image_url=>setSlide(current=>({...current,desktop_image_url}))}/></div>
    <div><span>تصویر موبایل</span><EditorialImagePicker disabled={busy} onPick={mobile_image_url=>setSlide(current=>({...current,mobile_image_url}))}/></div>
   </div>}
   </fieldset>
   <details open><summary>پیش‌نمایش بنر</summary>
    <div className="hero-preview-controls"><button type="button" aria-pressed={device==="desktop"} onClick={()=>setDevice("desktop")}>دسکتاپ</button><button type="button" aria-pressed={device==="mobile"} onClick={()=>setDevice("mobile")}>موبایل</button></div>
    <div className="hero-editor-preview" data-device={device}>
     {(slide.desktop_image_url||slide.mobile_image_url)&&<img alt="" src={publicMediaUrl(device==="mobile"?slide.mobile_image_url||slide.desktop_image_url:slide.desktop_image_url||slide.mobile_image_url)}/>}
     <div><small>{slide.eyebrow}</small><h3>{slide.title||"عنوان بنر"}</h3><p>{slide.description}</p>{slide.cta_label&&<span>{slide.cta_label}</span>}</div>
    </div>
   </details>
   <fieldset className="content-permission-fields" disabled={!canWrite}>
   <section className="hero-form-section"><div className="hero-step"><b>۳</b><div><strong>دسته‌های متحرک</strong><small>بین ۱ تا ۸ دسته انتخاب کنید؛ ترتیب انتخاب قابل تغییر است</small></div></div><div className="hero-category-picker">{categories.map(category=><label key={category.id} data-selected={slide.category_ids.includes(category.id)}><input type="checkbox" checked={slide.category_ids.includes(category.id)} onChange={()=>toggleCategory(category.id)}/>{category.image_url?<img src={publicMediaUrl(category.image_url)} alt=""/>:<span>{category.name.slice(0,1)}</span>}<div><b>{category.name}</b><small>{(category.product_count??0).toLocaleString("fa-IR")} محصول</small></div></label>)}</div>{slide.category_ids.length>0&&<div className="hero-category-order"><strong>ترتیب نمایش کارت‌ها</strong>{slide.category_ids.map((id,index)=>{const category=categories.find(item=>item.id===id);return category&&<div key={id}><span>{(index+1).toLocaleString("fa-IR")}</span><b>{category.name}</b><button type="button" disabled={index===0} onClick={()=>moveCategory(index,-1)} aria-label={`انتقال ${category.name} به بالا`}><ChevronUp/></button><button type="button" disabled={index===slide.category_ids.length-1} onClick={()=>moveCategory(index,1)} aria-label={`انتقال ${category.name} به پایین`}><ChevronDown/></button></div>})}</div>}</section>
   <section className="hero-form-section"><div className="hero-step"><b>۴</b><div><strong>نمایش و انتشار</strong><small>پس از ذخیره وضعیت نمایش را تعیین می‌کند</small></div></div><label className="hero-publish-toggle"><input type="checkbox" checked={slide.is_active} onChange={event=>setSlide({...slide,is_active:event.target.checked})}/><span><strong>{slide.is_active?"نمایش در صفحه اصلی روشن است":"ویترین فعلاً مخفی است"}</strong><small>{slide.is_active?"پس از ذخیره برای کاربران قابل نمایش است":"ذخیره می‌شود اما نمایش داده نخواهد شد"}</small></span></label><details><summary>زمان‌بندی انتشار <small>اختیاری</small></summary><div className="hero-advanced"><div className="content-admin-inline"><label>شروع نمایش<input type="datetime-local" value={localDate(slide.starts_at)} onChange={event=>setSlide({...slide,starts_at:event.target.value})}/></label><label>پایان نمایش<input type="datetime-local" value={localDate(slide.ends_at)} onChange={event=>setSlide({...slide,ends_at:event.target.value})}/></label></div><label>اولویت کمپین<input type="number" min="0" value={slide.position} onChange={event=>setSlide({...slide,position:Number(event.target.value)})}/></label></div></details></section>
   {slide.id&&versions.length>0&&<details><summary>نسخه‌های قبلی</summary>{versions.map(version=><button key={version.id} type="button" disabled={!canWrite||busy} onClick={()=>{if(!mayReplace())return;edit({...version.payload,id:slide.id});setMessage("نسخه قبلی در فرم باز شد. برای اعمال به سایت، انتشار را بزنید.")}}>{new Date(version.created_at).toLocaleString("fa-IR",{timeZone:"Asia/Tehran"})}</button>)}</details>}
   <div className="content-admin-actions">{canWrite&&<><button type="button" className="secondary" disabled={busy} onClick={()=>void draft("PUT")}>ذخیره پیش‌نویس</button><button type="button" className="secondary" disabled={busy} onClick={()=>mayReplace()&&void draft("GET")}>باز کردن پیش‌نویس</button></>}<button disabled={!canWrite||busy||!slide.desktop_image_url||!slide.category_ids.length}>{busy?"در حال انجام…":slide.is_active?"انتشار بنر":"ذخیره بنر مخفی"}</button>{slide.id&&<button type="button" className="secondary" onClick={reset}>انصراف</button>}</div>
   </fieldset>
  </form><div className="hero-admin-list"><div className="hero-list-heading"><div><b>اسلایدهای ثبت‌شده</b><small>{items.filter(item=>item.is_active).length.toLocaleString("fa-IR")} مورد فعال</small></div></div>{items.length?items.map(item=><article key={item.id} data-active={item.is_active} data-selected={slide.id===item.id}><img src={publicMediaUrl(item.desktop_image_url)} alt={item.image_alt}/><div><small>{item.is_active?"فعال":"مخفی"} · اولویت {item.position.toLocaleString("fa-IR")}</small><h4>{item.title}</h4><p>{item.description||"بدون توضیح"}</p></div><div className="hero-list-actions"><button type="button" disabled={busy} onClick={()=>mayReplace()&&edit(item)}>{canWrite?"ویرایش":"مشاهده"}</button><button type="button" className="danger" disabled={!canWrite||busy} onClick={()=>void remove(item.id)}><Trash2/> حذف</button></div></article>):<div className="hero-admin-empty"><ImagePlus/><b>هنوز اسلایدی ندارید</b><span>از فرم کنار صفحه اولین اسلاید را بسازید.</span></div>}</div></div>
 </section>
}
