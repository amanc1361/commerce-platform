"use client";
import {ProductReference,type ProductReferenceItem} from "./product-reference";

import { type PhotoJob } from "./variant-row-photos";
import {useProductFormBackup} from "./use-product-form-backup";
import type {LocalForm} from "@/lib/product-form-drafts";
import { VariantMatrix, type MatrixDraft, type Axis, type MatrixRow } from "./admin-variant-matrix";
import { ProductPageHeader } from "./product-page-header";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Sparkles, Star, Trash2 } from "lucide-react";
import { useDropzone } from "react-dropzone";
import { api, APIError } from "@/lib/api";
import {useNavigationGuard} from "./admin-navigation-guard";
import {completeProduct,rememberProduct,removePending,resumeProduct,withProductLock,type PendingProduct} from "@/lib/product-recovery";
import { AdminDescriptionEditor } from "./admin-description-editor";
import {slugify} from "@/lib/catalog-slug";
import {CategoryProductFields} from "./category-product-fields";
import { CatalogAmount } from "./catalog-number";
import { decodeDescriptionBlocks } from "@/lib/product-description";

type Brand = { id: string; name: string; slug?: string };
type Category = { id: string; name: string; parent_id?:string };

function sanitizeSlugInput(value: string) { return value.toLowerCase().replace(/[^a-z0-9-]/g, "").replace(/^-+/, "").replace(/-{2,}/g, "-"); }
function skuPart(value: string) { return slugify(value).replace(/-/g, "").toUpperCase().slice(0, 10); }
function hasDescription(value: string) {
  const blocks = decodeDescriptionBlocks(value);
  if (!blocks) return Boolean(value.trim());
  return blocks.some(block => block.type === "bullets" ? block.items.some(item => item.trim()) : Boolean(block.text.trim() || block.spans?.some(span => span.text.trim())));
}

export function AdminCatalogCreate({ initial,reset,onBack, onProductCreated,onNewCategory }: {initial?:LocalForm;reset:()=>void;onNewCategory:(item:ProductReferenceItem)=>void; onBack: () => void; onProductCreated: (id: string, notice: string, focus?: string) => void }) {
  const saved=initial?.values;
  const [kind,setKind]=useState<"physical"|"digital"|"service">(saved?.kind??"physical");
  const [fields,setFields]=useState<Record<string,string>>(saved?.fields??{});
  const [description,setDescription]=useState(saved?.description??"");
  const [matrix,setMatrix]=useState<MatrixDraft|undefined>(saved?.matrix);
  const [seoTitle,setSeoTitle]=useState(saved?.seoTitle??"");
  const [seoDescription,setSeoDescription]=useState(saved?.seoDescription??"");
  const [dirty, setDirty] = useState(Boolean(initial));
  const [state, setState] = useState("draft");
  const photoRef=useRef<{photos:()=>PhotoJob[]}>(null);
  const [unfinished,setUnfinished]=useState<{task:PendingProduct;resume:()=>Promise<void>} | null>(null);
  const [configureVariants, setConfigureVariants] = useState(saved?.configureVariants??false);
  const [variantPrice,setVariantPrice]=useState<number|undefined>(saved?.variantPrice);
  const [matrixPending,setMatrixPending]=useState(false);
  const [creatingOption,setCreatingOption]=useState(false);
  const [axes, setAxes] = useState<Axis[]>([]);
  const dragIndex = useRef<number | null>(null);
  const [suffix]=useState(()=>initial?.summary.id??Array.from(crypto.getRandomValues(new Uint8Array(6)), byte=>byte.toString(16).padStart(2,"0")).join(""));
  async function discard(){
    if(!window.confirm("فرم و عکس‌های ثبت‌نشده از این مرورگر حذف شوند؟"))return;
    setBusy(true);
    try{await backup.clear();reset()}
    catch{setMessage("حذف نسخهٔ محلی انجام نشد. فهرست را دوباره بررسی کنید.");setBusy(false)}
  }
  const [brands, setBrands] = useState<Brand[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [message, setMessage] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useNavigationGuard(dirty,busy||creatingOption);
  const [name, setName] = useState(saved?.name??"");
  const [slug, setSlug] = useState(saved?.slug??"");
  const [slugEdited, setSlugEdited] = useState(saved?.slugEdited??false);
  const [model, setModel] = useState(saved?.model??"");
  const [draftFields,setDraftFields]=useState<Record<string,Record<string,string>>>(saved?.draftFields??{});
  const [category,setCategory]=useState(saved?.category??"");
  const [brandId, setBrandId] = useState(saved?.brandId??"");
  const [sku, setSku] = useState(saved?.sku??"");
  const [images, setImages] = useState<Array<{ file: File; preview: string }>>([]);
  useEffect(()=>{
    if(!saved)return;
    const restored=saved.gallery.map(file=>({file,preview:URL.createObjectURL(file)}));
    setImages(restored);
    return ()=>restored.forEach(item=>URL.revokeObjectURL(item.preview));
  },[saved]);
  const values=useMemo(()=>({
    kind,name,slug,slugEdited,sku,model,brandId,category,draftFields,seoTitle,seoDescription,description,
    fields,gallery:images.map(item=>item.file),configureVariants,variantPrice,matrix,
  }),[kind,name,slug,slugEdited,sku,model,brandId,category,draftFields,seoTitle,seoDescription,description,fields,images,configureVariants,variantPrice,matrix]);
  const backup=useProductFormBackup(initial?.summary,suffix,values,dirty&&!busy&&!unfinished);
  const imagesRef = useRef(images);
  imagesRef.current = images;
  useEffect(() => () => imagesRef.current.forEach(item => URL.revokeObjectURL(item.preview)), []);
  const addImages = useCallback((files: File[]) => {
    if (files.length) setDirty(true);
    setImages(current => {
      const existing = new Set(current.map(item => `${item.file.name}:${item.file.size}:${item.file.lastModified}`));
      const additions = files
        .filter(file => !existing.has(`${file.name}:${file.size}:${file.lastModified}`))
        .slice(0, Math.max(0, 10 - current.length))
        .map(file => ({ file, preview: URL.createObjectURL(file) }));
      return [...current, ...additions];
    });
    setMessage(files.some(file => file.size > 8 * 1024 * 1024) ? "تصاویر بزرگ‌تر از ۸ مگابایت انتخاب نشده‌اند." : "");
  }, []);
  const imageDropzone = useDropzone({
    accept: { "image/jpeg": [".jpg", ".jpeg"], "image/png": [".png"], "image/webp": [".webp"], "image/gif": [".gif"] },
    maxSize: 8 * 1024 * 1024,
    maxFiles: Math.max(1, 10 - images.length),
    disabled: busy || images.length >= 10,
    onDropAccepted: addImages,
    onDropRejected: rejections => setMessage(rejections.some(item => item.errors.some(error => error.code === "file-too-large")) ? "حجم هر تصویر باید حداکثر ۸ مگابایت باشد." : "فقط تصویر JPG، PNG، WebP یا GIF قابل انتخاب است."),
  });
  useEffect(() => {
    if (!configureVariants) return;
    const controller = new AbortController();
    api<(Axis & {is_variant_axis:boolean})[]>("/admin/attributes", {signal:controller.signal})
      .then(items => setAxes(items.filter(item => item.is_variant_axis)))
      .catch(() => { if (!controller.signal.aborted) setMessage("دریافت گزینه‌های تنوع انجام نشد."); });
    return () => controller.abort();
  }, [configureVariants]);
  function suggestSlug() {
    const next = slugify(name);
    if (!next) { setMessage("برای ساخت شناسه صفحه، ابتدا نام محصول را وارد کنید."); return; }
    setSlug(next); setSlugEdited(true); setMessage("");
  }
  function suggestSKU() {
    const brand = brands.find(item => item.id === brandId);
    const parts = [skuPart(brand?.slug || brand?.name || "DY"), skuPart(model || name)].filter(Boolean);
    if (!parts.length) { setMessage("برای ساخت SKU، ابتدا برند، مدل یا نام محصول را وارد کنید."); return; }
    setSku(`${parts.join("-")}-001`); setMessage("");
  }
  const [referenceState,setReferenceState]=useState<"loading"|"ready"|"failed">("loading");
  const load = useCallback(async (signal?:AbortSignal) => {
    setReferenceState("loading");
    try {
      const [nextBrands, nextCategories] = await Promise.all([api<Brand[]>("/admin/brands",{signal}), api<Category[]>("/admin/categories",{signal})]);
      if(signal?.aborted)return;
      setBrands(nextBrands); setCategories(nextCategories);setReferenceState("ready");
    } catch { if(!signal?.aborted)setReferenceState("failed"); }
  }, []);
  useEffect(() => {
    const controller=new AbortController();
    void load(controller.signal);
    return ()=>controller.abort();
  }, [load]);

  function focusIssue(key:string){
    const form=document.getElementById("product-create-form");
    if(!form)return;
    const selectors:Record<string,string>={
      price:configureVariants?'.variant-draft input:not([type="hidden"])':'[data-money-name="price_rial"]',
      compare:'[data-money-name="compare_at_rial"]',category:'[name="category_id"]',
      summary:'[name="short_description"]',description:'[contenteditable="true"]',
      images:'.admin-create-image-drop'
    };
    const control=form.querySelector<HTMLElement>(selectors[key]);
    if(!control)return;
    let parent=control.parentElement;
    while(parent){if(parent instanceof HTMLDetailsElement)parent.open=true;parent=parent.parentElement}
    control.scrollIntoView({block:"center",behavior:"instant"});
    control.focus({preventScroll:true});
  }
  async function createProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(busy||creatingOption)return;
    const form = event.currentTarget;
    const data = new FormData(form);
    if(configureVariants && data.has("common_pending")){
      const common=form.querySelector<HTMLElement>(".catalog-common input:not([type=hidden])");
      common?.focus();
      common?.scrollIntoView({block:"center"});
      return;
    }
    if (data.has("category_pending") && state==="active") {
      setMessage("برای انتشار، ابتدا ویژگی‌های دسته باید دریافت شوند."); return;
    }
    const rows: MatrixRow[] = configureVariants ? JSON.parse(String(data.get("variant_rows") || "[]")) : [];
    if (configureVariants && (!rows.length || rows.some(row => !row.sku.trim() || !Number.isSafeInteger(row.price_rial) || row.price_rial <= 0 || !Number.isSafeInteger(row.on_hand) || row.on_hand < 0) || new Set(rows.map(row=>row.sku.trim())).size !== rows.length)) {
      setMessage("در جدول تنوع‌ها، ترکیب‌ها را انتخاب و برای هر ردیف کد یکتا، قیمت مثبت و موجودی معتبر وارد کنید."); return;
    }
    const rowPhotos=configureVariants ? photoRef.current?.photos() || [] : [];
    const first = rows[0];
    const price = first?.price_rial ?? Number(data.get("price_rial") || 0);
    const compareAt = configureVariants ? 0 : Number(data.get("compare_at_rial") || 0);
    const requestedState = String(data.get("state") || "draft");
    const categoryId = String(data.get("category_id") || "");
    const shortDescription = String(data.get("short_description") || "").trim();
    const weight = Number(data.get("weight_grams") || 0) || null;
    const errors: Record<string, string> = {};
    if (requestedState === "active" && price <= 0) errors.price = "قیمت فروش باید بیشتر از صفر باشد.";
    if (compareAt > 0 && compareAt <= price) errors.compare = "قیمت قبل از تخفیف باید از قیمت فروش بیشتر باشد.";
    if (requestedState === "active") {
      if (!categoryId) errors.category = "دسته اصلی را برای انتشار انتخاب کنید.";
      if (!shortDescription) errors.summary = "معرفی کوتاه را برای انتشار بنویسید.";
      if (!hasDescription(description)) errors.description = "توضیحات را برای انتشار بنویسید.";
      if (!images.length && !rowPhotos.length) errors.images = "برای انتشار حداقل یک تصویر انتخاب کنید.";
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      setMessage("");
      requestAnimationFrame(()=>document.getElementById("product-create-errors")?.focus());
      return;
    }
    if(!configureVariants && matrixPending && !window.confirm("با ثبت محصول ساده، مدل‌ها و عکس‌های جدول تنوع ذخیره نمی‌شوند. محصول ساده ثبت شود؟"))return;
    if(!backup.confirmSubmission())return;
    let sent=false;
    setBusy(true); setMessage("در حال ساخت محصول…");
    try {
      await backup.begin();
      sent=true;
      const created = await api<{ id: string; replayed?:boolean }>("/admin/products", { method: "POST", headers:{"Idempotency-Key":"product-"+suffix}, body: JSON.stringify({
        kind,revision:0,name: data.get("name"), slug: data.get("slug") || `product-${suffix}`, model: data.get("model"),
        brand_id: data.get("brand_id") || null, category_id: categoryId || null, state: "draft",
        ...(data.has("category_values") ? {attributes:JSON.parse(String(data.get("category_values")))} : {}),
        short_description: shortDescription, description, weight_grams: weight,
        ...(first ? {variants:rows} : {
          sku:data.get("sku") || `DY-${suffix.toUpperCase()}`,variant_title:data.get("variant_title"),
          price_rial:price,compare_at_rial:compareAt || null,on_hand:Number(data.get("on_hand") || 0),
        }),
      }) });
      sent=false;
      const files = images.map(item => item.file);
      if (!files.length && rowPhotos.length) files.push(rowPhotos[0].file);
      let notice = created.replayed?"محصول قبلاً ثبت شده بود. پیش‌نویس را بررسی کنید.":"محصول ساخته شد. اطلاعات تکمیلی را وارد کنید.";
      const service = {warranty_provider:String(data.get("warranty_provider")||""),installation:String(data.get("installation")||""),box_contents:String(data.get("box_contents")||""),warranty_months:null};
      const task:PendingProduct={
        id:created.id, name, owner:"", expires:Date.now()+24*60*60*1000,
        galleryDone:0,photosDone:0,
        seo:seoTitle.trim()||seoDescription.trim()?{title:seoTitle,description:seoDescription,canonical_url:"",robots:"",og_image_url:""}:null,
        service:Object.values(service).some(Boolean)?service:null,
      };
      const attachments={gallery:files,photos:rowPhotos};
      let started=false;
      async function finish(){
        setBusy(true);
        try {
          await withProductLock(task.id,async()=>{
            if(started&&task.owner){
              await resumeProduct(task,setMessage);
              return;
            }
            if(!started){
              if(created.replayed){
                const current=await api<import("./admin-catalog-manager").Product>("/admin/products/"+task.id,{cache:"no-store"});
                if(current.id!==task.id||current.state!=="draft"||current.name.trim()!==name.trim()||
                  current.media.length||Object.entries(current.seo).some(([key,value])=>key!=="revision"&&Boolean(value))||Object.values(current.service_info??{}).some(Boolean)){
                  throw new Error("محصول قبلاً ثبت و ویرایش شده است. برای جلوگیری از بازنویسی، آن را دستی بررسی کنید.");
                }
              }
              await rememberProduct(task,attachments);
              await backup.clear().catch(()=>{});

              started=true;
            }
            await completeProduct(task,attachments,setMessage);
          });
        } catch(error) {
          setMessage(`پیش‌نویس ذخیره شد. ${error instanceof Error?error.message:"تکمیل جزئیات انجام نشد."}`);
          setUnfinished({task,resume:finish});setBusy(false);return;
        }
        if (requestedState === "active"&&!created.replayed) {
          try {
            setMessage("در حال بررسی و انتشار محصول…");
            await api(`/admin/products/${created.id}`, { method: "PATCH", body: JSON.stringify({
              revision:0,name: data.get("name"), slug: data.get("slug") || `product-${suffix}`, model: data.get("model"), brand_id: data.get("brand_id") || null,
              primary_category_id: categoryId, state: "active", short_description: shortDescription, description,
              category_ids: [categoryId],
            }) });
            notice = `محصول منتشر شد و ${task.galleryDone.toLocaleString("fa-IR")} تصویر در گالری قرار گرفت.`;
          } catch (error) {
            notice = `محصول و تصاویر ذخیره شدند، اما محصول برای جلوگیری از انتشار ناقص در حالت پیش‌نویس باقی ماند. ${error instanceof Error ? error.message : "بررسی انتشار انجام نشد."}`;
          }
        }
        setUnfinished(null);setBusy(false);form.reset(); setName(""); setSlug(""); setSlugEdited(false); setModel(""); setBrandId(""); setCategory(""); setSku(""); setImages(current => { current.forEach(item => URL.revokeObjectURL(item.preview)); return []; }); setDirty(false); onProductCreated(created.id, notice);
      }
      await finish();
    } catch (error) {
      const unknown=sent&&(!(error instanceof APIError)||error.status>=500);
      backup.retry(unknown);
      setMessage(unknown?"نتیجهٔ ثبت مشخص نیست. پیش از تلاش دوباره، فهرست محصولات را بررسی کنید.":error instanceof Error?error.message:"ایجاد محصول انجام نشد.");
    }
    finally { setBusy(false); }
  }

  if(unfinished)return <section className="product-workbench">
    <div className="product-panel">
      <h1>تکمیل ذخیرهٔ محصول</h1>
      <p role="status">{message}</p>
      <p>{unfinished.task.owner?"تا ۲۴ ساعت از شروع ذخیره، در همین مرورگر از فهرست محصولات هم می‌توانید ادامه دهید.":"بازیابی محلی در دسترس نیست. برای ادامه این صفحه را باز نگه دارید."}</p>
      <p>با ادامه، ثبت از مرحلهٔ ناموفق پیگیری می‌شود. برای تکمیل دستی می‌توانید پیش‌نویس را باز کنید.</p>
      <div className="admin-row-actions">
        <button type="button" className="admin-primary" disabled={busy} onClick={()=>void unfinished.resume()}>ادامهٔ ذخیره</button>
        <button type="button" className="secondary" disabled={busy} onClick={async()=>{
          if(!window.confirm("اطلاعات ثبت‌نشدهٔ فرم کنار گذاشته شود و پیش‌نویس باز شود؟"))return;
          setBusy(true);
          try{await withProductLock(unfinished.task.id,async()=>{await removePending(unfinished.task);await backup.clear()})}
          catch{setMessage("حذف نسخهٔ محلی انجام نشد.");return}
          finally{setBusy(false)}
          setDirty(false);onProductCreated(unfinished.task.id,"پیش‌نویس برای تکمیل دستی باز شد.");
        }}>باز کردن پیش‌نویس</button>
      </div>
    </div>
  </section>;
  return <section id="catalog-create" className="product-workbench" aria-busy={busy}>
    <ProductPageHeader title="افزودن محصول" state={state} form="product-create-form" dirty={dirty} busy={busy||creatingOption}
      back={async()=>{if(await backup.leave())onBack()}} discard={discard}/>
    {Object.keys(fieldErrors).length>0&&<section id="product-create-errors" tabIndex={-1} role="region" aria-label="موارد نیازمند تکمیل" className="product-notice product-issues">
      <strong>برای ادامه، این موارد را تکمیل کنید</strong>
      <ul>{Object.entries(fieldErrors).map(([key,message])=><li key={key}><button type="button" onClick={()=>focusIssue(key)}>{message}</button></li>)}</ul>
    </section>}
    {message && <p className="product-notice" role="status">{message}</p>}
    {referenceState==="failed"&&<p role="alert" className="product-notice">دریافت برندها و دسته‌ها انجام نشد. <button type="button" onClick={()=>void load()}>تلاش دوباره</button></p>}
    {backup.notice&&<small className="product-notice">{backup.notice}</small>}
    {initial&&<small>فرم بازیابی شد. وضعیت انتشار برای بازبینی روی پیش‌نویس قرار گرفت.</small>}
    <form inert={busy} id="product-create-form" className="product-columns" onSubmit={createProduct} onChange={event=>{
      setDirty(true);
      const input=event.target;
      if(!(input instanceof HTMLInputElement||input instanceof HTMLTextAreaElement))return;
      const key=input.dataset.moneyName||input.name;
      if(["on_hand","variant_title","short_description","weight_grams","warranty_provider","box_contents","installation","price_rial","compare_at_rial"].includes(key)){
        const value=input.value;
        setFields(old=>({...old,[key]:value}));
      }
    }}>
      <div className="product-main-column">
        <section className="product-panel">
          <label className="wide">نوع محصول<select value={kind} onChange={event=>{setKind(event.target.value as typeof kind);setDirty(true)}}><option value="physical">کالای فیزیکی</option><option value="digital">فایل دانلودی</option><option value="service">خدمات</option></select><small>{kind==="digital"?"پس از ساخت پیش‌نویس، فایل خصوصی و مهلت دانلود را در بخش نوع محصول تنظیم کنید. موجودی، تعداد مجوز قابل فروش است.":kind==="service"?"پس از ساخت، مدت و نحوه انجام خدمت را تنظیم کنید. موجودی، ظرفیت قابل فروش خدمت است.":"کالای قابل ارسال با روش‌های ارسال فروشگاه."}</small></label><label className="wide"><span className="admin-field-label">نام محصول</span><input name="name" value={name} onChange={event => { const next = event.target.value; setName(next); if (!slugEdited) setSlug(slugify(next)); }} placeholder="مثلاً کفش ورزشی مدل آریا" required /></label>
          <div className="admin-create-images wide">
            <div className="admin-create-images-label"><div><b>تصاویر محصول</b></div>{images.length > 0 && <span>{images.length.toLocaleString("fa-IR")} تصویر انتخاب شده</span>}</div>
            <div {...imageDropzone.getRootProps()} className="admin-create-image-drop" data-dragging={imageDropzone.isDragActive} data-disabled={busy || images.length >= 10}>
              <input {...imageDropzone.getInputProps()} aria-label="انتخاب تصاویر محصول"/>
              <strong>{imageDropzone.isDragActive ? "تصاویر را رها کنید" : "بارگذاری تصویر"}</strong>
              <small>کشیدن و رها کردن یا انتخاب فایل · حداکثر ۸ مگابایت</small>
            </div>
            {fieldErrors.images && <small className="admin-field-error" role="alert">{fieldErrors.images}</small>}
            {images.length > 0 && <div className="admin-create-image-list">{images.map((item, index) => <article draggable={!busy} onDragStart={() => { dragIndex.current = index; }} onDragEnd={() => { dragIndex.current = null; }} onDragOver={event => event.preventDefault()} onDrop={event => {
                event.preventDefault();
                const from = dragIndex.current; dragIndex.current = null;
                if (from === null || from === index) return;
                setImages(current => { const next = [...current]; const [item] = next.splice(from, 1); next.splice(index, 0, item); return next; });
              }} key={`${item.file.name}-${item.file.lastModified}`}>
              <img draggable={false} src={item.preview} alt={`پیش‌نمایش ${item.file.name}`}/>
              {index === 0 && <span className="admin-create-primary"><Star/> تصویر اصلی</span>}
              <div><b title={item.file.name}>{item.file.name}</b><small>{(item.file.size / 1024 / 1024).toLocaleString("fa-IR", { maximumFractionDigits: 1 })} مگابایت</small></div>
              <div className="admin-create-image-actions">
                {index !== 0 && <button type="button" className="primary" aria-label={`انتخاب ${item.file.name} به عنوان عکس اصلی`} title="انتخاب به‌عنوان عکس اصلی" onClick={() => setImages(current => { const next = [...current]; const [selected] = next.splice(index, 1); return selected ? [selected, ...next] : current; })}><Star/></button>}
                <button type="button" disabled={index === 0} aria-label="انتقال تصویر به قبل" title="انتقال به قبل" onClick={() => setImages(current => { const next = [...current]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; })}><ChevronRight/></button>
                <button type="button" disabled={index === images.length - 1} aria-label="انتقال تصویر به بعد" title="انتقال به بعد" onClick={() => setImages(current => { const next = [...current]; [next[index], next[index + 1]] = [next[index + 1], next[index]]; return next; })}><ChevronLeft/></button>
                <button type="button" className="danger" aria-label={`حذف ${item.file.name}`} title="حذف تصویر" onClick={() => setImages(current => { const target = current[index]; if (target) URL.revokeObjectURL(target.preview); return current.filter((_, itemIndex) => itemIndex !== index); })}><Trash2/></button>
              </div>
            </article>)}</div>}
            {images.length > 1 && <small className="admin-create-image-hint"><Star/> برای تغییر عکس اصلی، دکمه ستاره روی تصویر دلخواه را انتخاب کنید.</small>}
          </div>
          <AdminDescriptionEditor initial={saved?.description} onChange={value=>{setDescription(value);setDirty(true)}}/>

          {fieldErrors.description && <small role="alert">{fieldErrors.description}</small>}
          <div className="reference-field wide">
          <label>دستهٔ اصلی<select name="category_id" value={category} onChange={e=>setCategory(e.target.value)}><option value="">انتخاب دسته</option>{categories.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select>{fieldErrors.category && <small className="admin-field-error" role="alert">{fieldErrors.category}</small>}</label>
          <ProductReference kind="category" items={categories} disabled={busy||referenceState!=="ready"} onSelect={(id,created)=>{
            if(created){setCategories(old=>[...old,created]);onNewCategory(created);}
            setCategory(id);setDirty(true);
          }}/>
        </div>
        </section>

        {category && <CategoryProductFields entries={draftFields[category]||{}} update={(id,raw)=>setDraftFields(old=>({...old,[category]:{...old[category],[id]:raw}}))} key={category} category={category} publish={state==="active"}/>}
        <section className="product-panel product-options"><h2>قیمت و موجودی</h2>
          <label className="product-choice"><input type="checkbox" checked={configureVariants} disabled={busy||creatingOption} onChange={event=>{
            const input=event.currentTarget;
            if(input.checked && input.form){
              const data=new FormData(input.form);
              setVariantPrice(Number(data.get("price_rial")||0));
            }
            setConfigureVariants(input.checked);
          }}/>این محصول چند رنگ، سایز یا مدل دارد</label>
          {!configureVariants && matrixPending && <small role="status">جدول مدل‌ها و عکس‌ها تا زمان ثبت در این فرم باقی می‌ماند. برای ثبت آن‌ها گزینهٔ چندمدلی را فعال کنید.</small>}
          {variantPrice!==undefined && <fieldset className="variant-draft" hidden={!configureVariants} disabled={!configureVariants}>
            {variantPrice>0 && <small>قیمت فروش قبلی برای مدل‌های جدید پیشنهاد می‌شود. موجودی هر مدل را در جدول تعیین کنید.</small>}
            <VariantMatrix initialDraft={saved?.matrix} onDraft={setMatrix} photoRef={photoRef} axes={axes} variants={[]} prefix={sku || slug || suffix}
              initialPrice={variantPrice} busy={busy} onCreating={setCreatingOption} onPending={setMatrixPending}/>
          </fieldset>}
          {configureVariants && !images.length && <small>اگر عکس عمومی انتخاب نکنید، اولین عکس تنوع به‌عنوان تصویر اصلی محصول هم استفاده می‌شود.</small>}
        <fieldset disabled={configureVariants} hidden={configureVariants} className="product-panel product-pricing"><div className="price-input"><label><span className="admin-field-label">قیمت فروش</span><CatalogAmount initialText={saved?.fields.price_rial} name="price_rial" label="قیمت فروش" />{fieldErrors.price && <small className="admin-field-error" role="alert">{fieldErrors.price}</small>}</label></div><details className="panel-drawer"><summary>قیمت قبل از تخفیف</summary><label>قیمت قبل از تخفیف<CatalogAmount initialText={saved?.fields.compare_at_rial} name="compare_at_rial" label="قیمت قبل از تخفیف" />{fieldErrors.compare && <small className="admin-field-error" role="alert">{fieldErrors.compare}</small>}</label></details></fieldset>
        <fieldset disabled={configureVariants} hidden={configureVariants} className="product-panel product-inventory"><label className="stock-line"><span className="admin-field-label">تعداد موجود</span><input name="on_hand" type="number" min="0" defaultValue={saved?.fields.on_hand??"0"} required /></label>
          <details className="panel-drawer"><summary>شناسهٔ کالا و عنوان تنوع</summary><label><span className="admin-field-label">شناسهٔ کالا (SKU)</span><div className="admin-assisted-input"><input name="sku" value={sku} onChange={event => setSku(event.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))} dir="ltr" pattern="[A-Z0-9]+(?:(?:-|_)[A-Z0-9]+)*" placeholder="ساخت خودکار" /><button type="button" onClick={suggestSKU} title="ساخت SKU از برند و مدل"><Sparkles/>پیشنهاد</button></div><small>فقط حروف انگلیسی بزرگ، عدد، خط تیره یا زیرخط</small></label><label>عنوان تنوع<input defaultValue={saved?.fields.variant_title} name="variant_title" placeholder="پیش‌فرض، یا رنگ و مدل" /></label></details>
        </fieldset>
        </section>

        <section className="product-panel product-properties">
          <label className="property-row">معرفی کوتاه<input defaultValue={saved?.fields.short_description} name="short_description" placeholder="مزیت اصلی محصول در یک یا دو جمله" />{fieldErrors.summary && <small className="admin-field-error" role="alert">{fieldErrors.summary}</small>}</label>
          <details className="panel-drawer"><summary>وزن، گارانتی و نصب</summary><label className="stock-line">وزن محصول (گرم)<input defaultValue={saved?.fields.weight_grams} name="weight_grams" type="number" min="0" step="1" placeholder="۰" dir="ltr"/></label>
          {[["warranty_provider","شرکت گارانتی",160],["box_contents","اقلام داخل جعبه",2000],["installation","شرایط نصب",2000]].map(([key,label,limit])=>
            <label className="property-row" key={key}>{label}<textarea defaultValue={saved?.fields[String(key)]} name={String(key)} maxLength={Number(limit)} rows={1} placeholder="＋ افزودن"/></label>)}
          </details>
        </section>
        <section className="product-panel product-search-listing"><details className="panel-drawer"><summary>نشانی صفحه و سئو</summary>
          <label>عنوان صفحه<input name="seo_title" maxLength={180} value={seoTitle} onChange={e=>setSeoTitle(e.target.value)} placeholder={name}/><small>{seoTitle.length.toLocaleString("fa-IR")} نویسه · پیشنهاد تا ۷۰ نویسه</small></label>
          <label>توضیحات متا<textarea name="seo_description" maxLength={400} rows={3} value={seoDescription} onChange={e=>setSeoDescription(e.target.value)}/><small>{seoDescription.length.toLocaleString("fa-IR")} نویسه · پیشنهاد تا ۱۶۰ نویسه</small></label>
          <label><span className="admin-field-label">شناسهٔ نشانی صفحه</span><div className="admin-assisted-input"><input name="slug" value={slug} onChange={event => { setSlug(sanitizeSlugInput(event.target.value)); setSlugEdited(true); }} onBlur={() => setSlug(current => current.replace(/-+$/, ""))} dir="ltr" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="dyson-v15" /><button type="button" onClick={suggestSlug} title="ساخت شناسه از نام محصول"><Sparkles/>پیشنهاد</button></div><small>نشانی محصول: <bdi dir="ltr">/product/{slug || `product-${suffix}`}</bdi></small></label></details>
        </section>
      </div>
      <aside className="product-side-column">
        <section className="product-panel"><h2>وضعیت انتشار</h2><select aria-label="وضعیت انتشار" name="state" value={state} onChange={e => setState(e.target.value)}><option value="draft">پیش‌نویس</option><option value="active">انتشار در فروشگاه</option></select><small>{state === "draft" ? "مشتریان پیش‌نویس را نمی‌بینند. محصول ساده با نام ذخیره می‌شود؛ برای محصول چندمدلی جدول قیمت و موجودی را هم تکمیل کنید." : "برای انتشار، دسته، قیمت، تصویر، معرفی کوتاه و توضیحات را تکمیل کنید."}</small></section>

        <section className="product-panel"><h2>سازمان‌دهی محصول</h2><div className="reference-field">
          <label>برند<select name="brand_id" value={brandId} onChange={event => setBrandId(event.target.value)}><option value="">انتخاب برند</option>{brands.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
          <ProductReference kind="brand" items={brands} disabled={busy||referenceState!=="ready"} onSelect={(id,created)=>{
            if(created){setBrands(old=>[...old,created]);}
            setBrandId(id);setDirty(true);
          }}/>
        </div><label>مدل<input name="model" value={model} onChange={event => setModel(event.target.value)} dir="ltr" placeholder="اختیاری" /></label></section>

      </aside>
    </form>
  </section>;
}
