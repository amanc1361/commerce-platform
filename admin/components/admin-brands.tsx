"use client";
import {completeAdminDraft} from "@/lib/admin-draft-events";
import {AdminDraftRecovery} from "./admin-draft-recovery";
import {EditorialImagePicker} from "./editorial-image-picker";

import {type FormEvent,useCallback,useEffect,useMemo,useState} from "react";
import {BadgeCheck,Building2,ImagePlus,Save,Search,Upload,X} from "lucide-react";
import {slugify} from "@/lib/catalog-slug";
import {useMayLeave,useNavigationGuard} from "./admin-navigation-guard";
import {api} from "@/lib/api";
import {publicMediaUrl} from "@/lib/media-url";

type Brand={revision?:number;id:string;slug:string;name:string;description:string;logo_url:string};

export function AdminBrands(){
 const[items,setItems]=useState<Brand[]>([]),[selectedId,setSelectedId]=useState(""),[query,setQuery]=useState(""),[message,setMessage]=useState("");
 const mayLeave=useMayLeave();
 const [draft,setDraft]=useState(false);
 const [newBrand,setNewBrand]=useState({name:"",slug:""});
 function trackDraft(event:FormEvent<HTMLFormElement>){
   const data=new FormData(event.currentTarget);
   setDraft(["name","slug","parent_id"].some(field=>Boolean(data.get(field))));
 }
 const load=useCallback(async(preferred?:string)=>{try{const result=await api<Brand[]>("/admin/brands");setItems(result);setSelectedId(current=>preferred||current&&result.some(item=>item.id===current)?preferred||current:result[0]?.id||"")}catch(error){setMessage(error instanceof Error?error.message:"دریافت برندها انجام نشد.")}},[]);
 useEffect(()=>{void load()},[load]);
 const visible=useMemo(()=>{const term=query.trim().toLocaleLowerCase("fa");return term?items.filter(item=>`${item.name} ${item.slug}`.toLocaleLowerCase("fa").includes(term)):items},[items,query]);
 const [creating,setCreating]=useState(false);
 const token=useNavigationGuard(draft,creating);
 async function create(event:FormEvent<HTMLFormElement>){
   event.preventDefault();
   if(creating)return;
   const form=event.currentTarget,data=new FormData(form);
   const name=String(data.get("name")||"").trim();
   if(!name||!mayLeave(token))return;
   setCreating(true);
   try{
     const slug=data.get("slug")||slugify(name)||`brand-${crypto.randomUUID()}`;
     const created=await api<{id:string}>("/admin/brands",{method:"POST",body:JSON.stringify({name,slug})});
     await completeAdminDraft("brand:new");setDraft(false);setNewBrand({name:"",slug:""});form.reset();form.closest("details")?.removeAttribute("open");
     setQuery("");await load(created.id);setMessage("برند ساخته شد. اکنون لوگو و معرفی آن را اضافه کنید.");
   }catch(error){setMessage(error instanceof Error?error.message:"برند ایجاد نشد.");}
   finally{setCreating(false);}
 }
 const selected=items.find(item=>item.id===selectedId);
 async function save(item:Brand,changes:Pick<Brand,"name"|"description"|"logo_url">){try{await api(`/admin/brands/${item.id}`,{method:"PATCH",body:JSON.stringify({...changes,revision:item.revision??0})});setMessage(`تغییرات برند «${changes.name}» ذخیره شد.`);await load(item.id)}catch(error){setMessage(error instanceof Error?error.message:"ویرایش برند انجام نشد.")}}
 return <section id="brands" className="admin-brands"><header><div><p>هویت تولیدکنندگان</p><h2>مدیریت برندها</h2><span>نام، معرفی و لوگویی را که مشتری در فروشگاه می‌بیند مدیریت کنید.</span></div><div className="brand-admin-count"><Building2/><span><b>{items.length.toLocaleString("fa-IR")}</b> برند ثبت‌شده</span></div></header>
 <AdminDraftRecovery id="brand:new" label="برند جدید" value={newBrand} baseline={null} dirty={draft} busy={creating} restore={v=>{setNewBrand(v);setDraft(true);document.getElementById("brand-create")?.setAttribute("open","")}}/><details id="brand-create" className="content-admin-card"><summary>افزودن برند</summary>
   <form onChange={trackDraft} onSubmit={create} className="content-admin-inline">
     <label>نام برند<input required name="name" value={newBrand.name} onChange={e=>setNewBrand(v=>({...v,name:e.target.value}))}/></label>
     <label>نشانی اختصاصی (اختیاری)<input name="slug" value={newBrand.slug} onChange={e=>setNewBrand(v=>({...v,slug:e.target.value}))} dir="ltr" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="ساخت خودکار"/></label>
     <button disabled={creating} className="admin-primary">ثبت برند</button>
   </form>
 </details>
 <p className="brand-admin-message" role="status">{message}</p><div className="brand-manager"><aside><label className="brand-search"><Search/><input value={query} onChange={event=>setQuery(event.target.value)} placeholder="جست‌وجوی نام یا شناسه برند…"/></label><div className="brand-list">{visible.map(item=><button type="button" key={item.id} aria-pressed={item.id===selectedId} onClick={()=>item.id!==selectedId&&mayLeave(token)&&setSelectedId(item.id)}><BrandLogo item={item}/><span><b>{item.name}</b><small dir="ltr">/{item.slug}</small></span></button>)}{!visible.length&&<div className="brand-list-empty"><Search/><p>برندی با این عبارت پیدا نشد.</p></div>}</div></aside><main>{selected?<BrandEditor key={selected.id} item={selected} save={save} report={setMessage}/>:<div className="brand-no-selection"><Building2/><h3>یک برند انتخاب کنید</h3><p>اطلاعات و لوگوی برند انتخاب‌شده در این قسمت نمایش داده می‌شود.</p></div>}</main></div></section>
}

function BrandLogo({item}:{item:Brand}){return item.logo_url?<img src={publicMediaUrl(item.logo_url)} alt={`لوگوی ${item.name}`}/>:<span className="brand-monogram" aria-hidden="true">{item.name.slice(0,1)}</span>}

function BrandEditor({item,save,report}:{item:Brand;save:(item:Brand,changes:Pick<Brand,"name"|"description"|"logo_url">)=>Promise<void>;report:(value:string)=>void}){
 const[name,setName]=useState(item.name),[description,setDescription]=useState(item.description),[logo,setLogo]=useState(item.logo_url),[uploading,setUploading]=useState(false),[saving,setSaving]=useState(false);
 useNavigationGuard(name.trim()!==item.name.trim()||(description??"").trim()!==(item.description??"").trim()||logo!==item.logo_url,uploading||saving);
 async function upload(file:File){setUploading(true);report(`در حال بارگذاری لوگوی «${name}»…`);try{const body=new FormData();body.set("file",file);const result=await api<{url:string}>("/admin/media",{method:"POST",body});setLogo(result.url);report("لوگو بارگذاری شد؛ برای ثبت نهایی دکمه ذخیره را بزنید.")}catch(error){report(error instanceof Error?error.message:"بارگذاری لوگو انجام نشد.")}finally{setUploading(false)}}
 async function submit(){setSaving(true);await save(item,{name:name.trim(),description:description.trim(),logo_url:logo});setSaving(false)}
 return <article className="brand-editor"><AdminDraftRecovery id={`brand:${item.id}`} label="برند" value={{name,description,logo}} baseline={item} dirty={name!==item.name||description!==item.description||logo!==item.logo_url} busy={uploading||saving} restore={v=>{setName(v.name);setDescription(v.description);setLogo(v.logo)}}/><header><div><small>در حال ویرایش برند</small><h3>{item.name}</h3><bdi dir="ltr">/{item.slug}</bdi></div><span><BadgeCheck/> شناسه ثابت برند</span></header><div className="brand-editor-body"><section className="brand-logo-panel"><div className="brand-logo-preview">{logo?<img src={publicMediaUrl(logo)} alt={`پیش‌نمایش لوگوی ${name}`}/>:<span><ImagePlus/><b>لوگویی ثبت نشده است</b><small>یک فایل واضح با زمینه شفاف یا سفید انتخاب کنید.</small></span>}</div><EditorialImagePicker disabled={uploading||saving} onPick={url=>{setLogo(url);report("لوگو انتخاب شد؛ برای ثبت نهایی ذخیره کنید.")}}/><div className="brand-logo-actions"><label><Upload/>{uploading?"در حال بارگذاری…":logo?"تعویض لوگو":"انتخاب لوگو"}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={event=>event.target.files?.[0]&&void upload(event.target.files[0])}/></label>{logo&&<button type="button" onClick={()=>{setLogo("");report("لوگو حذف شد؛ برای ثبت نهایی دکمه ذخیره را بزنید.")}}><X/> حذف لوگو</button>}</div><p><b>لوگوی برند چیست؟</b> تصویری است که کنار نام برند و در صفحات فروشگاه نمایش داده می‌شود؛ نیازی به واردکردن نشانی فایل ندارید.</p></section><section className="brand-fields"><label><span>نام نمایشی برند</span><small>همان نامی که مشتری در فروشگاه می‌بیند.</small><input value={name} onChange={event=>setName(event.target.value)} placeholder="مثلاً دایسون"/></label><label><span>معرفی کوتاه</span><small>توضیحی مختصر درباره برند، کشور یا حوزه محصولات آن.</small><textarea rows={6} value={description} onChange={event=>setDescription(event.target.value)} placeholder="معرفی کوتاه و مفید برند…"/></label><div className="brand-slug-note"><BadgeCheck/><span><b>نشانی پایدار برند</b><bdi dir="ltr">/brand/{item.slug}</bdi></span><small>برای جلوگیری از خراب‌شدن لینک‌های فروشگاه، این شناسه از این بخش تغییر نمی‌کند.</small></div><button className="brand-save" type="button" disabled={uploading||saving||!name.trim()} onClick={()=>void submit()}><Save/>{saving?"در حال ذخیره…":"ذخیره تغییرات برند"}</button></section></div></article>
}
