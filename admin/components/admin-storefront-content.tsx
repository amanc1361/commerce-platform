"use client";
import {sameContentListSources,validateContentList} from "@commerce/next-storefront/content-rules";
import type {FieldDefinition} from "@commerce/storefront-contract";
import {contentListCellID} from "@/lib/content-control-id";
import {ContentListEditor,type ListItemField} from "./content-list-editor";
import {AdminDraftRecovery} from "./admin-draft-recovery";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Eye, ImagePlus, LayoutTemplate, LoaderCircle, Monitor, Plus, RotateCcw, Save, Smartphone } from "lucide-react";
import {AdminStoreSettings,storeAreas,type StoreArea} from "./admin-store-settings";
import Link from "next/link";
import {useGuardedNavigation} from "./admin-navigation-guard";
import { api } from "@/lib/api";
import { publicMediaUrl } from "@/lib/media-url";
import { useAdminPermissions } from "./admin-shell";
import {useStorefrontFeatures} from "./use-storefront-features";
import {StorefrontNavigation} from "./storefront-navigation";
import { ThemeImports } from "./theme-imports";
import { StorefrontRules } from "./storefront-rules";
import { StudioContent,uploadContentImage } from "./studio-content";
import { EditorialImagePicker } from "./editorial-image-picker";

type Block={id:string;title:string;text:string;image?:string;href?:string};
type Section={id:string;type:string;hidden?:boolean;settings:Record<string,string>;blocks?:Block[]};
type Document={version:1;theme:string;theme_version?:string;seo:{title:string;description:string;noindex?:boolean};sections:Section[]};
type Template={id:string;kind:string;key:string;name:string;document:Document;revision:number;published_release_id:string|null};
type Definition={type:string;label:string;blocks:boolean;block_images?:boolean;kinds?:string[];fields:Array<{key:string;label:string;type:string;fallback?:boolean;item_fields?:ListItemField[];required?:boolean;options?:string[];min?:number;max?:number}>};
type Manifest={version:number;themes:string[];manifests:Array<{id:string;version:string;label:string;inherits?:string;sections:Definition[]}>;sections:Definition[]};
type Release={id:string;revision:number;created_at:string};
const kinds:Record<string,string>={home:"صفحه اصلی",product:"محصول",category:"دسته‌بندی",page:"صفحه اختصاصی"};
const uid=()=>crypto.randomUUID();

export function AdminStorefrontContent({storefrontOrigin}:{storefrontOrigin?:string}){
 const {features,refreshFeatures}=useStorefrontFeatures();
 const permissions=useAdminPermissions(),canWrite=permissions.includes("content.write"),canRegister=permissions.includes("settings.write");
 const [templates,setTemplates]=useState<Template[]>([]);
 const [schema,setSchema]=useState<{key:string;data?:Manifest;error?:string}>();
 const [retry,setRetry]=useState(0);
 const [query,setQuery]=useState("");
 const [template,setTemplate]=useState<Template>(),[selected,setSelected]=useState("");
 const [dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const [preview,setPreview]=useState(""),[device,setDevice]=useState("desktop"),[pane,setPane]=useState("settings");
 const [resource,setResource]=useState(""),[releases,setReleases]=useState<Release[]>([]);
 const [publishing,setPublishing]=useState(false);
 const [loading,setLoading]=useState(true),[loadError,setLoadError]=useState("");
 const [previewLoading,setPreviewLoading]=useState(false);
 const frame=useRef<HTMLIFrameElement>(null);
 const viewport=useRef<HTMLDivElement>(null);
 const [actualSize,setActualSize]=useState(false);
 const [bounds,setBounds]=useState({width:0,height:0});
 const screenWidth=device==="desktop"?1280:390;
 const scale=actualSize?1:Math.min(1,(bounds.width||screenWidth)/screenWidth);
 useEffect(()=>{
   const element=viewport.current;
   if(!element||!preview)return;
   const observer=new ResizeObserver(([entry])=>{
     const {width,height}=entry.contentRect;
     if(width&&height)setBounds({width,height});
   });
   observer.observe(element);
   return ()=>observer.disconnect();
 },[preview]);
 useEffect(()=>{
   viewport.current?.scrollTo(0,0);
 },[actualSize,device,preview]);
 const current=template?.document.sections.find(s=>s.id===selected);
 const schemaKey=template?new URLSearchParams({theme:template.document.theme,version:template.document.theme_version||"1.0.0"}).toString():"";
 const manifest=schema?.key===schemaKey?schema.data:undefined;
 const definition=manifest?.sections.find(s=>s.type===current?.type);
 const productMain=template?.kind==="product"&&definition?.type==="product-main"&&!definition.fields.length;
 const previewOrigin=(()=>{try{return new URL(storefrontOrigin||"").origin}catch{return ""}})();

 const refresh=useCallback(async()=>{
  setLoading(true);setBusy(true);setLoadError("");
  try{const items=await api<Template[]>("/admin/storefront/templates");
   if(!Array.isArray(items))throw new Error("اطلاعات قالب کامل دریافت نشد. دوباره تلاش کنید.");
   setTemplates(items);setRetry(n=>n+1);setTemplate(old=>items.find(t=>t.id===old?.id)||items.find(t=>t.kind==="home")||items[0]);setPreview("");}
  catch(e){setLoadError(e instanceof Error?e.message:"دریافت صفحات انجام نشد. دوباره تلاش کنید.")}finally{setLoading(false);setBusy(false)}
 },[]);
 useEffect(()=>{void refresh()},[refresh]);
 useEffect(()=>{if(!template)return;let active=true;setSelected(template.document.sections[0]?.id||"");setReleases([]);api<Release[]>(`/admin/storefront/templates/${template.id}/releases`).then(items=>{if(active)setReleases(items)}).catch(()=>{if(active)setMessage("دریافت نسخه‌های منتشرشده انجام نشد.")});return()=>{active=false}},[template?.id]);
 useEffect(()=>{if(template&&!template.document.sections.some(s=>s.id===selected))setSelected(template.document.sections[0]?.id||"")},[template,selected]);
 useEffect(()=>{
   if(!schemaKey)return;
   const controller=new AbortController();
   setSchema(undefined);
   api<Manifest>("/admin/storefront/manifest?"+schemaKey,{signal:controller.signal}).then(data=>{
     if(!Array.isArray(data?.sections))throw new Error("فهرست بخش‌های قالب دریافت نشد.");
     if(!controller.signal.aborted)setSchema({key:schemaKey,data});
   }).catch(()=>{
     if(!controller.signal.aborted)setSchema({key:schemaKey,error:"اطلاعات ویرایش این قالب در دسترس نیست."});
   });
   return ()=>controller.abort();
 },[schemaKey,retry]);
 useEffect(()=>setQuery(""),[template?.id]);
 const [storeArea,setStoreArea]=useState<StoreArea>();
 const [previewItem,setPreviewItem]=useState<{url:string;id:string}>();
 const [target,setTarget]=useState<{section:string;field:string;blockId?:string;rowId?:string;itemField?:string}|null>(null);
 useEffect(()=>{
   function listener(event:MessageEvent){
     if(!previewOrigin || !frame.current || event.origin!==previewOrigin ||
        event.source!==frame.current.contentWindow || busy) return;
     if(event.data?.type==="commerce:select-store"){
       const area=event.data.area;
       if(!busy&&typeof area==="string"&&Object.hasOwn(storeAreas,area))setStoreArea(area as StoreArea);
       return;
     }
     if(event.data?.type!=="commerce:select-section")return;
     const section=template?.document.sections.find(s=>s.id===event.data.id);
     if(!section||section.hidden)return;
     const id=event.data.resourceId;
     setPreviewItem(preview&&typeof id==="string"&&/^[a-zA-Z0-9_-]{1,128}$/.test(id)?{url:preview,id}:undefined);
     setQuery("");setSelected(section.id);
     setPane("settings");
     const {blockId,blockField}=event.data;
     if(typeof blockId==="string" && section.blocks?.some(b=>b.id===blockId) && (blockField==="title"||blockField==="text"||blockField==="image"||blockField==="href")){
       setTarget({section:section.id,blockId,field:blockField});
       return;
     }
     const fieldKey=event.data.field;
     const fields=manifest?.sections.find(definition=>definition.type===section.type)?.fields??[];
     const list=fields.find(field=>field.key===fieldKey&&field.type==='list');
     const {rowId,itemField}=event.data;
     if(list&&typeof rowId==='string'&&typeof itemField==='string'&&list.item_fields?.some(field=>field.key===itemField)){
       try{
         const rows=JSON.parse(section.settings[list.key]||'[]');
         if(Array.isArray(rows)&&rows.some(row=>row&&row.id===rowId)){
           setTarget({section:section.id,field:list.key,rowId,itemField});return;
         }
       }catch{ /* Keep the list selectable so invalid content can be reported. */ }
     }
     const known=typeof fieldKey==='string'&&(fields.some(field=>field.key===fieldKey)||section.type==='product-main'&&['image','name'].includes(fieldKey));
     setTarget(known?{section:section.id,field:fieldKey}:null);
   }
   window.addEventListener("message",listener);
   return ()=>window.removeEventListener("message",listener);
 },[previewOrigin,template,preview,busy,manifest]);
 useEffect(()=>{
   if(!target || !current || target.section!==current.id)return;
   if(target.blockId){
     const control=document.getElementById(blockControlId(current.id,target.blockId,target.field));
     control?.scrollIntoView({block:"center"});
     control?.focus({preventScroll:true});
     return;
   }
   if(!definition?.fields.some(f=>f.key===target.field)&&!(productMain&&["image","name"].includes(target.field)))return;
   const listID=current.id+"-"+target.field;
   const controlId=target.rowId&&target.itemField?contentListCellID(listID,target.rowId,target.itemField):listID;
   const control=document.getElementById(controlId)??document.getElementById(current.id+"-"+target.field);
   for(let ancestor=control?.parentElement;ancestor;ancestor=ancestor.parentElement)if(ancestor instanceof HTMLDetailsElement)ancestor.open=true;
   control?.closest(".sf-builder-field")?.scrollIntoView({block:"center"});
   control?.focus({preventScroll:true});
 },[target,current?.id,definition,productMain]);


 function changeDocument(update:(document:Document)=>Document){if(!canWrite||busy)return;setTemplate(t=>t?{...t,document:update(t.document)}:t);setDirty(true);setPublishing(false);}
 function changeSection(update:(section:Section)=>Section){changeDocument(d=>({...d,sections:d.sections.map(s=>s.id===selected?update(s):s)}))}
 function field(key:string,value:string){
  const schema=definition?.fields.find(field=>field.key===key);
  if(!schema||!current)return;
  if(schema.type==='list'){
   if(!sameContentListSources(current.settings[key]??'',value)){setMessage('اتصال اطلاعات زندهٔ این فهرست قابل تغییر نیست؛ عکس و متن موارد مستقل را ویرایش کنید.');return}
  }else if(current.settings[key]?.includes('{{'))return;
  changeSection(section=>({...section,settings:{...section.settings,[key]:value}}));
 }
 function validateLists(){
  if(!template||!manifest)return false;
  for(const section of template.document.sections){
   const schema=manifest.sections.find(definition=>definition.type===section.type);
   for(const field of schema?.fields??[]){
    if(field.type!=='list'||field.fallback&&!field.required&&!Object.hasOwn(section.settings,field.key))continue;
    try{validateContentList(section.settings[field.key]??'',template.kind,field as FieldDefinition)}
    catch{
     setSelected(section.id);setPane('settings');setTarget({section:section.id,field:field.key});
     setMessage(`فهرست «${field.label}» در بخش «${schema?.label??section.type}» کامل نیست. تعداد موارد، عکس‌ها، لینک‌ها و فیلدهای الزامی را بررسی کنید.`);return false;
    }
   }
  }
  return true;
 }
 async function uploadImage(file:File|undefined,key:string,blockId?:string){
  if(!file||!current||busy||!canWrite||(!blockId&&current.settings[key]?.includes("{{")))return;
  const sectionID=current.id;setBusy(true);setMessage("");
  try{const url=await uploadContentImage(file);setTemplate(t=>t?{...t,document:{...t.document,sections:t.document.sections.map(s=>s.id!==sectionID?s:blockId?{...s,blocks:s.blocks?.map(b=>b.id===blockId?{...b,image:url}:b)}:{...s,settings:{...s.settings,[key]:url}})}}:t);setDirty(true);setPublishing(false);setMessage("تصویر بارگذاری شد؛ برای نمایش نتیجه پیش‌نویس را ذخیره کنید.")}catch(e){setMessage(e instanceof Error?e.message:"بارگذاری تصویر انجام نشد.")}finally{setBusy(false)}
 }
 async function showPreview(t:Template){
  if(!previewOrigin){setMessage("نشانی فروشگاه برای پیش‌نمایش تنظیم نشده است.");return}
  const signed=await api<{token:string}>(`/admin/storefront/templates/${t.id}/preview`,{method:"POST"});
  setPreviewLoading(true);setPreview(`${previewOrigin}/preview/${t.id}?${new URLSearchParams({token:signed.token,view:String(Date.now()),...(resource?{resource}:{})})}`);setPane("preview");
 }
 async function reloadDraft(){if(!template||busy)return;setBusy(true);try{const fresh=await api<Template>(`/admin/storefront/templates/${template.id}`);setTemplate(fresh);setDirty(false);setPublishing(false);setPreview("");setMessage("نسخه ذخیره‌شده باز شد؛ تغییرات ذخیره‌نشده کنار گذاشته شدند.")}catch(e){setMessage(e instanceof Error?e.message:"دریافت قالب انجام نشد.")}finally{setBusy(false)}}
 async function save(){if(!template||!canWrite||busy||!validateLists())return;
  for(const section of template.document.sections){
    if(!manifest?.sections.find(d=>d.type===section.type)?.block_images)continue;
    const missing=section.blocks?.find(b=>!b.image);
    if(missing){
      setSelected(section.id);setPane("settings");setTarget({section:section.id,blockId:missing.id,field:"image"});
      setMessage("برای هر اسلاید تصویر انتخاب کنید یا اسلاید خالی را حذف کنید.");return;
    }
  }
  setBusy(true);setMessage("");try{const saved=await api<Template>(`/admin/storefront/templates/${template.id}/content`,{method:"PUT",body:JSON.stringify({revision:template.revision,document:template.document})});setTemplate(saved);setTemplates(items=>items.map(t=>t.id===saved.id?saved:t));setDirty(false);setMessage("پیش‌نویس ذخیره شد؛ نسخه منتشرشده تغییر نکرد.");if(previewOrigin){try{await showPreview(saved)}catch{setMessage("پیش‌نویس ذخیره شد؛ دریافت پیش‌نمایش انجام نشد.")}}}catch(e){setMessage(e instanceof Error?e.message:"ذخیره انجام نشد.")}finally{setBusy(false)}}
 async function publish(){if(!template||dirty||busy||!canWrite||!validateLists())return;setBusy(true);setMessage("");try{await api(`/admin/storefront/templates/${template.id}/publish`,{method:"POST",body:JSON.stringify({revision:template.revision})});const saved=await api<Template>(`/admin/storefront/templates/${template.id}`);setTemplate(saved);setTemplates(items=>items.map(t=>t.id===saved.id?saved:t));setReleases(await api<Release[]>(`/admin/storefront/templates/${template.id}/releases`));setPublishing(false);setMessage("محتوای ذخیره‌شده منتشر شد.")}catch(e){setMessage(e instanceof Error?e.message:"انتشار انجام نشد.")}finally{setBusy(false)}}
 async function restore(release:Release){if(!template||busy||!canWrite)return;setBusy(true);try{const saved=await api<Template>(`/admin/storefront/templates/${template.id}/restore`,{method:"POST",body:JSON.stringify({revision:template.revision,release_id:release.id})});setTemplate(saved);setTemplates(items=>items.map(t=>t.id===saved.id?saved:t));setDirty(false);setMessage("نسخه قبلی در پیش‌نویس باز شد. برای نمایش عمومی آن را منتشر کنید.");await showPreview(saved)}catch(e){setMessage(e instanceof Error?e.message:"بازگرداندن انجام نشد.")}finally{setBusy(false)}}
 async function assign(event:React.FormEvent<HTMLFormElement>){event.preventDefault();if(!template)return;const data=new FormData(event.currentTarget);setBusy(true);try{await api("/admin/storefront/assignments",{method:"PUT",body:JSON.stringify({kind:template.kind,resource_key:data.get("resource_key"),template_id:template.id})});setMessage("قالب به صفحه انتخاب‌شده اختصاص داده شد.")}catch(e){setMessage(e instanceof Error?e.message:"اختصاص قالب انجام نشد.")}finally{setBusy(false)}}

 return <section className="sf-builder">
  {template&&<AdminDraftRecovery id={`theme-content:${template.id}`} label="محتوای قالب" value={template} baseline={templates.find(t=>t.id===template.id)} dirty={dirty} enabled={canWrite} busy={busy} restore={v=>{setTemplate(v);setDirty(true);setPreview("");setPublishing(false)}}/>}

  {template&&storeArea&&<AdminStoreSettings editor={{area:storeArea,close:()=>setStoreArea(undefined),saved:()=>{
    setStoreArea(undefined);setBusy(true);setMessage("تنظیمات مشترک فروشگاه ذخیره شد.");
    void showPreview(template).catch(()=>setMessage("تنظیمات ذخیره شد. پیش‌نمایش را دوباره باز کنید.")).finally(()=>setBusy(false));
  }}}/>}
  <StorefrontNavigation active="theme" features={features} dirty={dirty} busy={busy}/><div className="sf-content-intro"><span><LayoutTemplate size={25}/></span><div><h2>محتوای قالب فروشگاه</h2><p>صفحه را انتخاب کنید و «پیش‌نمایش» را بزنید. روی تصویر یا متن موردنظر کلیک کنید، تغییرات را در پیش‌نویس ذخیره کنید و پس از بررسی، «انتشار» را بزنید.</p></div></div>
 {loading&&<div className="sf-content-loading" role="status"><LoaderCircle size={20} className="sf-spin"/>در حال دریافت صفحات فروشگاه…</div>}
 {loadError&&<div className="sf-notice" data-kind="error" role="alert"><AlertCircle size={19}/><p>{loadError}</p><button className="sf-secondary" type="button" onClick={()=>void refresh()}>تلاش دوباره</button></div>}
 {!loading&&!loadError&&!templates.length&&!canRegister&&<div className="sf-content-empty"><span><LayoutTemplate size={30}/></span><div><h3>هنوز صفحه‌ای برای ویرایش وجود ندارد</h3><p>از مدیر فروشگاه بخواهید صفحات قالب را فعال کند. اگر فروشگاه از اسلایدهای مستقل استفاده می‌کند، آن‌ها را از نوار بالا ویرایش کنید.</p></div></div>}
  {template&&<><div className="sf-builder-toolbar"><label>صفحه<select aria-label="صفحه" value={template?.id||""} disabled={busy||dirty} onChange={event=>{const t=templates.find(t=>t.id===event.target.value);setTemplate(t);setPreview("");setResource("");setMessage("");setPublishing(false)}}>{templates.map(t=><option key={t.id} value={t.id}>{t.name} · {t.kind==="page"?"/pages/"+t.key:kinds[t.kind]+(t.key==="default"?"":" · "+t.key)}</option>)}</select></label><span className="sf-builder-status" data-dirty={dirty}>{dirty?"تغییرات ذخیره‌نشده":template?.published_release_id?"دارای نسخه منتشرشده":"پیش‌نویس"}</span><button className="secondary" disabled={busy||dirty||!template} onClick={()=>{if(!template)return;setBusy(true);showPreview(template).catch(e=>setMessage(e.message)).finally(()=>setBusy(false))}}><Eye size={16}/>پیش‌نمایش</button>{canWrite&&<>{dirty&&<button type="button" className="secondary" disabled={busy} onClick={()=>void reloadDraft()}>کنارگذاشتن تغییرات</button>}<button className="inventory-primary" disabled={!manifest||!dirty||busy} onClick={()=>void save()}><Save size={16}/>{busy?"در حال انجام…":"ذخیره پیش‌نویس"}</button><button className="secondary" disabled={!manifest||busy||dirty||!template} onClick={()=>setPublishing(true)}>انتشار</button></>}</div>
  {schema?.key===schemaKey&&schema.error&&<div role="alert" className="sf-notice">{schema.error}<button type="button" onClick={()=>setRetry(n=>n+1)}>تلاش دوباره</button></div>}
  {message&&<p role="status" className="sf-builder-feedback">{message}</p>}
  {publishing&&<div className="sf-builder-confirm"><p>محتوای ذخیره‌شده این صفحه برای مشتریان منتشر شود؟</p><button className="inventory-primary" disabled={busy} onClick={()=>void publish()}><Check size={16}/>تأیید انتشار</button><button className="secondary" disabled={busy} onClick={()=>setPublishing(false)}>انصراف</button></div>}
  <div className="sf-builder-pane-tabs" role="group" aria-label="نمای ویرایشگر">{[["sections","بخش‌ها"],["preview","پیش‌نمایش"],["settings","تنظیمات"]].map(([key,label])=><button key={key} type="button" aria-pressed={pane===key} onClick={()=>setPane(key)}>{label}</button>)}</div>
  <div className="sf-builder-grid" data-pane={pane}>
   <div className="sf-builder-tree sf-builder-pane" data-panel="sections"><div className="sf-builder-pane-title"><b>بخش‌های محتوا</b><small>{template.document.sections.length.toLocaleString("fa-IR")} بخش</small></div>{manifest?<SectionList origin={previewOrigin} sections={template.document.sections} definitions={manifest.sections} selected={selected} query={query} search={setQuery}
     choose={id=>{setSelected(id);setTarget(null);setPane("settings")}}/>:!schema?.error&&<p>در حال دریافت بخش‌ها…</p>}<details className="sf-builder-history"><summary>نسخه‌های منتشرشده محتوا</summary>{releases.map(release=><div key={release.id}><time>{new Date(release.created_at).toLocaleString("fa-IR")}</time>{canWrite&&<button type="button" className="secondary" disabled={busy||dirty} onClick={()=>void restore(release)}><RotateCcw size={14}/>بازگرداندن</button>}</div>)}{!releases.length&&<p>هنوز نسخه‌ای منتشر نشده است.</p>}</details></div>
   <div className="sf-builder-preview sf-builder-pane" data-panel="preview"><div className="sf-builder-preview-toolbar"><div role="group" aria-label="اندازه پیش‌نمایش"><button type="button" aria-label="پیش‌نمایش دسکتاپ" aria-pressed={device==="desktop"} onClick={()=>{setDevice("desktop");setActualSize(false)}}><Monitor size={17}/></button><button type="button" aria-label="پیش‌نمایش موبایل" aria-pressed={device==="mobile"} onClick={()=>{setDevice("mobile");setActualSize(false)}}><Smartphone size={17}/></button>
     {preview&&<button type="button" className="sf-preview-scale" aria-pressed={actualSize}
       aria-label={actualSize?"جا دادن پیش‌نمایش در قاب":"نمایش در اندازه واقعی"}
       onClick={()=>setActualSize(value=>!value)}>{actualSize?"جا دادن در قاب":"اندازهٔ واقعی"}</button>}
   </div>{template&&["product","category"].includes(template.kind)&&<input aria-label="شناسه نمونه پیش‌نمایش" placeholder="نشانی کوتاه محصول یا دسته نمونه" value={resource} onChange={e=>setResource(e.target.value)}/>}</div><div className="sf-builder-canvas" data-device={device}>{preview?<>{previewLoading&&<div className="sf-preview-loading" role="status"><LoaderCircle className="sf-spin" size={22}/>در حال دریافت پیش‌نمایش…</div>}<div ref={viewport} className="sf-preview-viewport" data-actual={actualSize}>
       <div style={{width:screenWidth*scale,height:"100%",marginInline:"auto",position:"relative"}}>
         <iframe key={device} ref={frame} style={{width:screenWidth,height:Math.ceil((bounds.height||420)/scale),transform:"scale("+scale+")"}} title="پیش‌نمایش واقعی فروشگاه" src={preview} onLoad={()=>setPreviewLoading(false)} referrerPolicy="no-referrer"/>
       </div>
     </div></>:<div className="sf-builder-preview-empty"><LayoutTemplate size={40}/><h3>پیش‌نمایش واقعی صفحه</h3><p>{dirty?"برای مشاهده نتیجه، پیش‌نویس را ذخیره کنید.":"پیش‌نمایش را باز کنید و روی تصویر یا متن قابل ویرایش بزنید."}</p><small>پیش‌نمایش، محتوای ذخیره‌شده را نشان می‌دهد؛ انتشار یک مرحله جداست.</small></div>}</div></div>
   <div className="sf-builder-properties sf-builder-pane" data-panel="settings"><div className="sf-builder-pane-title"><b>{definition?.label||"محتوای صفحه"}</b></div>{manifest&&current&&!definition&&<p role="alert">این بخش در نسخه فعلی قالب تعریف نشده است. محتوای قبلی محفوظ است.</p>}
    <fieldset disabled={!manifest||!canWrite||busy}>
    {current&&<>
     {canWrite&&definition&&<StudioContent key={template.id+":"+current.id} lock={setBusy}
       target={{theme:template.document.theme,version:template.document.theme_version||"1.0.0",kind:template.kind,pageKey:template.key,
         id:current.id,type:current.type,settings:current.settings,fields:definition.fields}}
       onApply={changes=>{
         changeSection(section=>{const settings={...section.settings};for(const [key,value]of Object.entries(changes)){if(value===null)delete settings[key];else settings[key]=value}return {...section,settings}});
         setMessage("موارد انتخابی وارد فرم شدند. پس از بررسی، پیش‌نویس را ذخیره کنید.");
       }}/>}
     {productMain&&<BoundField id={current.id+"-"+(target?.section===current.id&&target.field==="image"?"image":"name")}
       label="اطلاعات و عکس محصول" kind="product" itemId={previewItem?.url===preview?previewItem.id:undefined}
       value={target?.section===current.id&&target.field==="image"?"{{product.image}}":"{{product.name}}"}/>}
     {definition?.fields.map(f=>{
       const id=`${current.id}-${f.key}`;
       const value=current.settings[f.key]||"";
       if(f.type!=="list"&&value.includes("{{"))return <BoundField key={id} id={id} label={f.label} value={value}
         kind={template.kind} itemId={previewItem?.url===preview?previewItem.id:undefined}/>;
       return <div className="sf-builder-field" key={id}>
         <label htmlFor={id}>{f.label}</label>{f.fallback&&!f.required&&Object.hasOwn(current.settings,f.key)&&!value.includes("{{")&&<button type="button" className="secondary" onClick={()=>{if(confirm("مقدار ویرایش‌شده کنار گذاشته و مقدار اصلی طراحی استفاده شود؟"))changeSection(section=>{const settings={...section.settings};delete settings[f.key];return {...section,settings}})}}>استفاده از مقدار اصلی طراحی</button>}{f.fallback&&!Object.hasOwn(current.settings,f.key)&&<small>از مقدار اصلی طراحی استفاده می‌شود. ثبت مقدار خالی با استفاده از مقدار اصلی متفاوت است.</small>}
         {f.type==="list"?<ContentListEditor key={`${template.id}:${current.id}:${f.key}`} presentation={current.type==="landing-slider"&&f.key==="slides"?"slides":undefined} id={id} definition={f} value={value} mediaURL={url=>themeMedia(url,previewOrigin)} onChange={raw=>field(f.key,raw)} onBusy={setBusy}/>:f.type==="image" ? <div className="sf-builder-image-actions">
           <ContentImage url={themeMedia(current.settings[f.key]||"",previewOrigin)}/>
           <label className="sf-builder-upload">
             {current.settings[f.key]?"تغییر تصویر":"بارگذاری تصویر"}
             <input id={id} type="file" aria-label={`بارگذاری تصویر ${f.label}`} accept="image/png,image/jpeg,image/webp,image/gif"
               onChange={event=>{const file=event.target.files?.[0];event.target.value="";void uploadImage(file,f.key)}}/>
           </label>
           <EditorialImagePicker disabled={busy||!canWrite} onPick={url=>field(f.key,publicMediaUrl(url))}/>
           {current.settings[f.key]&&<button type="button" disabled={busy||!canWrite} onClick={()=>field(f.key,"")}>حذف تصویر</button>}
         </div> : <>{f.type==="select"?<select id={`${current.id}-${f.key}`} aria-label={f.label} value={current.settings[f.key]||""} onChange={e=>field(f.key,e.target.value)}><option value="">انتخاب کنید</option>{f.options?.map(option=><option key={option} value={option}>{option}</option>)}</select>:f.type==="checkbox"?<input id={`${current.id}-${f.key}`} aria-label={f.label} type="checkbox" checked={current.settings[f.key]==="true"} onChange={e=>field(f.key,String(e.target.checked))}/>:f.type==="textarea"?<textarea id={`${current.id}-${f.key}`} aria-label={f.label} value={current.settings[f.key]||""} rows={5} onChange={e=>field(f.key,e.target.value)}/>:<input id={`${current.id}-${f.key}`} aria-label={f.label} dir={f.type==="url"?"ltr":undefined} type={f.type==="number"?"number":"text"} required={f.required} min={f.min} max={f.max} value={current.settings[f.key]||""} onChange={e=>field(f.key,e.target.value)}/>}</>}
       </div>;
     })}
     {definition?.blocks&&<RepeatedItems section={current} slides={!!definition.block_images} origin={previewOrigin} upload={(file,id)=>void uploadImage(file,"image",id)} onChange={blocks=>changeSection(s=>({...s,blocks}))}/>}
    </>}
    <details className="sf-builder-page-settings"><summary>سئوی صفحه</summary><label>عنوان سئو<input value={template?.document.seo.title||""} onChange={e=>changeDocument(d=>({...d,seo:{...d.seo,title:e.target.value}}))}/></label><label>توضیح سئو<textarea rows={3} value={template?.document.seo.description||""} onChange={e=>changeDocument(d=>({...d,seo:{...d.seo,description:e.target.value}}))}/></label><label className="sf-builder-checkbox"><input type="checkbox" checked={!!template?.document.seo.noindex} onChange={e=>changeDocument(d=>({...d,seo:{...d.seo,noindex:e.target.checked}}))}/>نمایش ندادن صفحه در نتایج جست‌وجو</label></details>
   </fieldset>{template?.kind==="product"&&<StorefrontRules templates={templates} canWrite={canWrite} onMessage={setMessage}/>} {template&&["product","category"].includes(template.kind)&&<details className="sf-builder-assignment"><summary>اختصاص این قالب</summary><form onSubmit={assign}><label>نشانی کوتاه {kinds[template.kind]}<input name="resource_key" required placeholder="مثلاً cotton-shirt"/></label><button className="secondary" disabled={busy||!canWrite||!template.published_release_id}>اختصاص قالب</button><small>ابتدا قالب را منتشر کنید. شناسه همان بخش پایانی نشانی صفحه است.</small></form></details>}</div>
  </div></>}

 {canRegister&&<ThemeImports canActivate={canWrite&&!dirty&&!busy} disabledReason={dirty?"پیش از تغییر قالب، تغییرات محتوای صفحه را ذخیره یا کنار بگذارید.":!canWrite?"حساب شما دسترسی انتشار محتوا ندارد. برای آماده‌سازی یا فعال‌سازی قالب، از مدیر دارای این دسترسی کمک بگیرید.":undefined} onChanged={()=>{refreshFeatures();if(dirty)setMessage("وضعیت قالب فروشگاه تغییر کرد؛ تغییرات ذخیره‌نشده شما حفظ شده است.");else void refresh()}}/>}
 </section>;
}


function themeMedia(value:string,origin:string){
 const src=publicMediaUrl(value);
 if(!origin||!/^\/(?![\/\\])/.test(src)||src.startsWith("/media/"))return src;
 return origin+src;
}

function ContentImage({url}:{url:string}){
 const [failed,setFailed]=useState(false);
 useEffect(()=>setFailed(false),[url]);
 return <div className="sf-content-image-preview">{url&&!failed?<img src={url} alt="تصویر انتخاب‌شده برای این بخش" onError={()=>setFailed(true)}/>:<><ImagePlus size={23}/><span>{failed?"تصویر نمایش داده نشد؛ فایل دیگری بارگذاری یا از کتابخانه انتخاب کنید.":"هنوز تصویری انتخاب نشده است."}</span></>}</div>;
}

function SectionList({origin,sections,definitions,selected,query,search,choose}:{
 origin:string;sections:Section[];definitions:Definition[];selected:string;query:string;
 search:(value:string)=>void;choose:(id:string)=>void;
}){
 const rows=sections.map((section,index)=>{
   const definition=definitions.find(d=>d.type===section.type);
   const fields=definition?.fields.filter(f=>!section.settings[f.key]?.includes("{{"))||[];
   const image=fields.find(f=>f.type==="image"&&section.settings[f.key]);
   const title=fields.find(f=>f.key==="title"&&section.settings[f.key])||fields.find(f=>f.type==="text"&&section.settings[f.key]);
   const label=definition?.label||"بخش ناشناخته";
   const name=title?section.settings[title.key]:"";
   const number=(index+1).toLocaleString("fa-IR");
   const keywords=[label,name,number,...(definition?.fields.map(f=>f.label)||[])].join(" ").toLowerCase();
   return {section,label,name,number,keywords,src:themeMedia(image?section.settings[image.key]:section.blocks?.[0]?.image||"",origin)};
 }).filter(row=>row.keywords.includes(query.trim().toLowerCase()));
 return <div className="sf-builder-section-list">
   {sections.length>3&&<input className="sf-section-search" type="search" aria-label="جست‌وجوی بخش‌ها" placeholder="جست‌وجوی عنوان یا بخش" value={query} onChange={e=>search(e.target.value)}/>}
   {!rows.length&&<p>{query?"بخشی پیدا نشد.":"این صفحه بخش قابل ویرایش ندارد."}</p>}
   {rows.map(({section,label,name,number,src})=><div key={section.id} className="sf-builder-section-row" data-selected={section.id===selected}>
     <button className="sf-builder-select" type="button" aria-pressed={section.id===selected} onClick={()=>choose(section.id)}>
       {src?<img key={src} width={44} height={36} alt="" src={src} loading="lazy" onError={e=>e.currentTarget.hidden=true}/>:<LayoutTemplate size={16}/>}
       <span><b>{number} · {label}</b>{section.hidden&&" (پنهان)"}{name&&<small>{name}</small>}</span>
     </button>
   </div>)}
 </div>
}

const bindingLabels:Record<string,string>={
  "product.priceToman":"قیمت محصول به تومان", "store.logo_url":"نشان فروشگاه",
  "product.name":"نام محصول", "product.image":"تصویر اصلی محصول",
  "product.description":"توضیحات محصول", "product.shortDescription":"معرفی کوتاه محصول",
  "product.brand":"برند محصول", "category.name":"نام دسته", "category.description":"توضیحات دسته",
  "store.name":"نام فروشگاه", "store.seo_description":"توضیح پیش‌فرض سئو",
};

function BoundField({id,label,value,kind,itemId}:{
  id:string;label:string;value:string;kind:string;itemId?:string;
}){
  const guard=useGuardedNavigation();
  const permissions=useAdminPermissions();
  const binding=value.match(/^\{\{([a-z]+\.[a-zA-Z_]+)\}\}$/)?.[1]||"";
  const source=bindingLabels[binding];
  const group=binding.split(".")[0];
  const selected=kind===group?itemId:undefined;
  const canEdit=group==="store"
    ? permissions.includes("settings.read")&&permissions.includes("settings.write")
    : permissions.includes("catalog.read")&&permissions.includes("catalog.write");
  let href="/admin/store",action="ویرایش شناسنامه فروشگاه";
  if(binding==="store.logo_url"){
    href="/admin/store?area=images";
    action="ویرایش لوگوی فروشگاه";
  }else if(group==="product"){
    href=selected?`/admin/products?entry=${selected}${binding==="product.image"?"&area=media":""}`:"/admin/products";
    action=selected?(binding==="product.image"?"ویرایش عکس‌های همین محصول":"ویرایش همین محصول"):"انتخاب محصول از فهرست";
  }else if(group==="category"){
    href="/admin/products?area=categories"+(selected?"&category="+selected:"");
    action=selected?"ویرایش همین دسته":"انتخاب دسته از فهرست";
  }
  return <div id={id} tabIndex={-1} className="sf-builder-field sf-bound-field">
    <strong>{label}</strong>
    <span>{source?"از "+source+" خوانده می‌شود.":"منبع این فیلد در قالب مشخص نشده است."}</span>
    {source&&(canEdit?<Link href={href} prefetch={false} onNavigate={guard}>{action}</Link>:<small>برای تغییر این مورد دسترسی ویرایش ندارید.</small>)}
  </div>;
}

function blockControlId(section:string,item:string,field:string){
 return `block:${section}:${item}:${field}`;
}

function RepeatedItems({section,onChange,slides,origin,upload}:{section:Section;slides:boolean;origin:string;upload:(file:File|undefined,id:string)=>void;onChange:(items:Block[])=>void}){
 const items=section.blocks??[];
 const faq=section.type==="faq";
 const move=(index:number,delta:number)=>{
  const next=items.slice();
  const [item]=next.splice(index,1);
  next.splice(index+delta,0,item);
  onChange(next);
 };
 const insert=(index:number,copy?:Block)=>{
  if(items.length>=30)return;
  const next=items.slice();
  next.splice(index,0,{title:"",text:"",...copy,id:uid()});
  onChange(next);
 };
 return <div className="sf-builder-blocks">
  <small>{items.length.toLocaleString("fa-IR")} از ۳۰ مورد</small>
  {items.map((item,index)=>{
   const n=(index+1).toLocaleString("fa-IR");
   const update=(patch:Partial<Omit<Block,"id">>)=>onChange(items.map(row=>row.id===item.id?{...row,...patch}:row));
   return <div key={item.id} role="group" aria-label={(slides?"اسلاید ":"مورد ")+n}>
    {slides&&<>
      <b>اسلاید {n}</b>
      <div className="sf-builder-image-actions">
       {item.image&&<ContentImage url={themeMedia(item.image,origin)}/>}
       <label className="sf-builder-upload">{item.image?"تغییر تصویر":"بارگذاری تصویر"}
        <input id={blockControlId(section.id,item.id,"image")} type="file" aria-label={"تصویر اسلاید "+n}
          accept="image/png,image/jpeg,image/webp,image/gif" onChange={event=>{
           const file=event.target.files?.[0];event.target.value="";upload(file,item.id);
          }}/>
       </label>
       <EditorialImagePicker onPick={url=>update({image:publicMediaUrl(url)})}/>
      </div>
      <label>لینک اسلاید {n} (اختیاری)<input id={blockControlId(section.id,item.id,"href")} dir="ltr"
       placeholder="/products" value={item.href||""} onChange={event=>update({href:event.target.value})}/></label>
    </>}
    <label>{faq?"پرسش":"عنوان"} {n}<input id={blockControlId(section.id,item.id,"title")} maxLength={300} value={item.title} onChange={event=>update({title:event.target.value})}/></label>
    <label>{faq?"پاسخ":"متن"} {n}<textarea id={blockControlId(section.id,item.id,"text")} maxLength={4000} rows={3} value={item.text} onChange={event=>update({text:event.target.value})}/></label>
    <div className="sf-item-actions">
     <button type="button" className="secondary" disabled={!index} onClick={()=>move(index,-1)}>بالاتر</button>
     <button type="button" className="secondary" disabled={index===items.length-1} onClick={()=>move(index,1)}>پایین‌تر</button>
     <button type="button" className="secondary" disabled={items.length>=30} onClick={()=>insert(index+1,item)}>تکثیر</button>
     <button type="button" className="secondary" onClick={()=>{
       if((!item.title&&!item.text&&!item.image&&!item.href)||window.confirm("مورد "+n+" از این بخش حذف شود؟"))onChange(items.filter(row=>row.id!==item.id));
     }}>حذف مورد</button>
    </div>
   </div>
  })}
  <button type="button" className="secondary" disabled={items.length>=30} onClick={()=>insert(items.length)}><Plus size={14}/>{slides?"افزودن اسلاید":faq?"افزودن پرسش":"افزودن مورد"}</button>
 </div>;
}
