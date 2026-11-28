"use client";

import { photoUploadTask, type PhotoJob } from "./variant-row-photos";
import { VariantMatrix, type Axis, type MatrixRow } from "./admin-variant-matrix";
import { ProductPageHeader } from "./product-page-header";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, PlusCircle, Store, Sparkles, Star, Trash2 } from "lucide-react";
import { useDropzone } from "react-dropzone";
import { api } from "@/lib/api";
import { uploadProductImage } from "@/lib/admin-media";
import { AdminDescriptionEditor } from "./admin-description-editor";
import { AdminMoneyInput } from "./admin-money-input";
import { decodeDescriptionBlocks } from "@/lib/product-description";

type Brand = { id: string; name: string; slug?: string };
type Category = { id: string; name: string };

const persianSlugMap: Record<string, string> = { "ا":"a","آ":"a","ب":"b","پ":"p","ت":"t","ث":"s","ج":"j","چ":"ch","ح":"h","خ":"kh","د":"d","ذ":"z","ر":"r","ز":"z","ژ":"zh","س":"s","ش":"sh","ص":"s","ض":"z","ط":"t","ظ":"z","ع":"a","غ":"gh","ف":"f","ق":"gh","ک":"k","ك":"k","گ":"g","ل":"l","م":"m","ن":"n","و":"v","ه":"h","ی":"y","ي":"y","ئ":"y","ء":"","ة":"h" };
function slugify(value: string) {
  return value.trim().toLowerCase().split("").map(character => persianSlugMap[character] ?? character).join("").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").replace(/-{2,}/g, "-");
}
function sanitizeSlugInput(value: string) { return value.toLowerCase().replace(/[^a-z0-9-]/g, "").replace(/^-+/, "").replace(/-{2,}/g, "-"); }
function skuPart(value: string) { return slugify(value).replace(/-/g, "").toUpperCase().slice(0, 10); }
function hasDescription(value: string) {
  const blocks = decodeDescriptionBlocks(value);
  if (!blocks) return Boolean(value.trim());
  return blocks.some(block => block.type === "bullets" ? block.items.some(item => item.trim()) : Boolean(block.text.trim() || block.spans?.some(span => span.text.trim())));
}

export function AdminCatalogCreate({ onBack, onProductCreated }: { onBack: () => void; onProductCreated: (id: string, notice: string, focus?: string) => void }) {
  const [seoTitle,setSeoTitle]=useState("");
  const [seoDescription,setSeoDescription]=useState("");
  const [dirty, setDirty] = useState(false);
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState("draft");
  const photoRef=useRef<{photos:()=>PhotoJob[]}>(null);
  const [retryPhotos,setRetryPhotos]=useState<(()=>Promise<void>) | null>(null);
  const [configureVariants, setConfigureVariants] = useState(false);
  const [axes, setAxes] = useState<Axis[]>([]);
  const dragIndex = useRef<number | null>(null);
  const [suffix, setSuffix] = useState("");
  useEffect(() => { setSuffix(Array.from(crypto.getRandomValues(new Uint8Array(6)), byte => byte.toString(16).padStart(2, "0")).join("")); }, [revision]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function discard() {
    if (!window.confirm("تغییرات این محصول کنار گذاشته شود؟")) return;
    setName(""); setModel(""); setBrandId(""); setSlug(""); setSlugEdited(false); setSku(""); setSeoTitle(""); setSeoDescription("");
    imagesRef.current.forEach(image => URL.revokeObjectURL(image.preview));
    setImages([]); setMessage(""); setFieldErrors({}); setState("draft"); setConfigureVariants(false);
    setDirty(false); setRevision(value => value + 1);
  }
  const [brands, setBrands] = useState<Brand[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [message, setMessage] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [model, setModel] = useState("");
  const [brandId, setBrandId] = useState("");
  const [sku, setSku] = useState("");
  const [images, setImages] = useState<Array<{ file: File; preview: string }>>([]);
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
  const load = useCallback(async () => {
    try {
      const [nextBrands, nextCategories] = await Promise.all([api<Brand[]>("/admin/brands"), api<Category[]>("/admin/categories")]);
      setBrands(nextBrands); setCategories(nextCategories);
    } catch (error) { setMessage(error instanceof Error ? error.message : "دریافت برندها و دسته‌ها انجام نشد."); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function createBrand(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
    try {
      await api("/admin/brands", { method: "POST", body: JSON.stringify({ name: data.get("name"), slug: data.get("slug") }) });
      form.reset(); await load(); setMessage("برند ایجاد شد؛ اکنون می‌توانید آن را انتخاب کنید.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "ایجاد برند انجام نشد."); }
  }
  async function createCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
    try {
      await api("/admin/categories", { method: "POST", body: JSON.stringify({
        name: data.get("name"), slug: data.get("slug"), parent_id: data.get("parent_id") || null,
        position: 0, description: "", image_url: "",
      }) });
      form.reset(); await load(); setMessage("دسته ایجاد شد؛ اکنون می‌توانید آن را انتخاب کنید.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "ایجاد دسته انجام نشد."); }
  }
  async function createProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
    const rows: MatrixRow[] = JSON.parse(String(data.get("variant_rows") || "[]"));
    if (configureVariants && (!rows.length || rows.some(row => !row.sku.trim() || !Number.isSafeInteger(row.price_rial) || row.price_rial <= 0 || !Number.isSafeInteger(row.on_hand) || row.on_hand < 0) || new Set(rows.map(row=>row.sku.trim())).size !== rows.length)) {
      setMessage("در جدول تنوع‌ها، ترکیب‌ها را انتخاب و برای هر ردیف کد یکتا، قیمت مثبت و موجودی معتبر وارد کنید."); return;
    }
    const rowPhotos=photoRef.current?.photos() || [];
    const first = rows[0];
    const price = first?.price_rial ?? Number(data.get("price_rial") || 0);
    const compareAt = configureVariants ? 0 : Number(data.get("compare_at_rial") || 0);
    const requestedState = String(data.get("state") || "draft");
    const categoryId = String(data.get("category_id") || "");
    const shortDescription = String(data.get("short_description") || "").trim();
    const description = String(data.get("description") || "");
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
    if (Object.keys(errors).length) { setMessage("فیلدهای مشخص‌شده را بررسی کنید."); return; }
    setBusy(true); setMessage("در حال ساخت محصول…");
    try {
      const created = await api<{ id: string; variant_id: string }>("/admin/products", { method: "POST", body: JSON.stringify({
        name: data.get("name"), slug: data.get("slug") || `product-${suffix}`, model: data.get("model"), sku: first?.sku || data.get("sku") || `DY-${suffix.toUpperCase()}`,
        variant_title: first?.title || data.get("variant_title"), brand_id: data.get("brand_id") || null,
        category_id: categoryId || null, state: "draft",
        short_description: shortDescription, description,
        price_rial: price, weight_grams: weight,
        compare_at_rial: compareAt || null,
        on_hand: first?.on_hand ?? Number(data.get("on_hand") || 0), image_url: "", image_alt: "",
      }) });
      if (first) {
        try {
          await api(`/admin/variants/${created.variant_id}`, {method:"PATCH", body:JSON.stringify({
            sku:first.sku.trim(), title:first.title, option_ids:first.option_ids, is_active:true,
            weight_grams:weight, price_rial:first.price_rial, on_hand:first.on_hand, compare_at_rial:compareAt || null,
          })});
          if (rows.length > 1) await api(`/admin/products/${created.id}/variants/matrix`, {
            method:"POST", body:JSON.stringify({rows:rows.slice(1)}),
          });
        } catch (error) {
          setDirty(false);
          onProductCreated(created.id, `پیش‌نویس ساخته شد. ثبت تنوع‌ها کامل نشد. ${error instanceof Error ? error.message : ""}`, "variant-matrix");
          return;
        }
      }
      const files = images.map(item => item.file);
      if (!files.length && rowPhotos.length) files.push(rowPhotos[0].file);
      let uploaded = 0; let notice = "محصول ساخته شد. اطلاعات تکمیلی را وارد کنید.";
      for (const [index, file] of files.entries()) {
        try {
          setMessage(`در حال بارگذاری تصویر ${index + 1} از ${files.length}…`);
          await uploadProductImage(created.id, file, index, index === 0);
          uploaded++;
        } catch (error) {
          notice = `محصول ساخته شد و ${uploaded.toLocaleString("fa-IR")} تصویر بارگذاری شد. ${error instanceof Error ? error.message : "ادامهٔ بارگذاری انجام نشد."}`;
          break;
        }
      }
      const uploadPhotos=photoUploadTask(created.id,rowPhotos);
      async function finish(){
        setBusy(true);
        try {await uploadPhotos();}
        catch(error){
          setMessage(`پیش‌نویس ذخیره شد. ${error instanceof Error?error.message:"بارگذاری عکس تنوع کامل نشد."}`);
          setRetryPhotos(()=>finish);setBusy(false);return;
        }
        try {
          if (seoTitle.trim() || seoDescription.trim()) {
            await api(`/admin/products/${created.id}/seo`, {method:"PUT", body:JSON.stringify({
              title:seoTitle.trim(), description:seoDescription.trim(), canonical_url:"", robots:"", og_image_url:"",
            })});
          }
          const service = {warranty_provider:data.get("warranty_provider"), installation:data.get("installation"), box_contents:data.get("box_contents"), warranty_months:null};
          if (service.warranty_provider || service.installation || service.box_contents) {
            await api(`/admin/products/${created.id}/service-info`, {method:"PUT", body:JSON.stringify(service)});
          }
        } catch(error) {
          setMessage(`پیش‌نویس ذخیره شد. تکمیل جزئیات انجام نشد. ${error instanceof Error ? error.message : ""}`);
          setRetryPhotos(()=>finish);setBusy(false);return;
        }
        if (requestedState === "active" && uploaded === files.length) {
          try {
            setMessage("در حال بررسی و انتشار محصول…");
            await api(`/admin/products/${created.id}`, { method: "PATCH", body: JSON.stringify({
              name: data.get("name"), slug: data.get("slug") || `product-${suffix}`, model: data.get("model"), brand_id: data.get("brand_id") || null,
              primary_category_id: categoryId, state: "active", short_description: shortDescription, description,
              category_ids: [categoryId],
            }) });
            notice = `محصول منتشر شد و ${uploaded.toLocaleString("fa-IR")} تصویر در گالری قرار گرفت.`;
          } catch (error) {
            notice = `محصول و تصاویر ذخیره شدند، اما محصول برای جلوگیری از انتشار ناقص در حالت پیش‌نویس باقی ماند. ${error instanceof Error ? error.message : "بررسی انتشار انجام نشد."}`;
          }
        } else if (requestedState === "active") {
          notice += " محصول به‌دلیل کامل‌نشدن بارگذاری تصاویر در حالت پیش‌نویس باقی ماند.";
        }
        setRetryPhotos(null);setBusy(false);form.reset(); setName(""); setSlug(""); setSlugEdited(false); setModel(""); setBrandId(""); setSku(""); setImages(current => { current.forEach(item => URL.revokeObjectURL(item.preview)); return []; }); setDirty(false); onProductCreated(created.id, notice);
      }
      await finish();
    } catch (error) { setMessage(error instanceof Error ? error.message : "ایجاد محصول انجام نشد."); }
    finally { setBusy(false); }
  }

  if(retryPhotos)return <section className="product-workbench"><h1>تکمیل ذخیرهٔ محصول</h1><p role="status">{message}</p>
    <button type="button" disabled={busy} onClick={()=>void retryPhotos()}>ادامهٔ ذخیره</button></section>;
  return <section id="catalog-create" className="product-workbench" aria-busy={busy}>
    <ProductPageHeader title="افزودن محصول" state={state} form="product-create-form" dirty={dirty} busy={busy}
      back={() => { if (!dirty || window.confirm("بدون ذخیره به محصولات برگردید؟")) onBack(); }} discard={discard}/>
    {message && <p className="product-notice" role="status">{message}</p>}
    <form key={revision} id="product-create-form" className="product-columns" onSubmit={createProduct} onChange={() => setDirty(true)}>
      <div className="product-main-column">
        <section className="product-panel">
          <label className="wide"><span className="admin-field-label">نام محصول</span><input name="name" value={name} onChange={event => { const next = event.target.value; setName(next); if (!slugEdited) setSlug(slugify(next)); }} placeholder="مثلاً جارو شارژی دایسون V15" required /></label>
          <div className="admin-create-images wide">
            <div className="admin-create-images-label"><div><b>رسانه</b></div>{images.length > 0 && <span>{images.length.toLocaleString("fa-IR")} تصویر انتخاب شده</span>}</div>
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
          <AdminDescriptionEditor onChange={() => setDirty(true)}/>

          {fieldErrors.description && <small role="alert">{fieldErrors.description}</small>}
          <label>دستهٔ اصلی<select name="category_id" defaultValue=""><option value="">انتخاب دسته</option>{categories.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select>{fieldErrors.category && <small className="admin-field-error" role="alert">{fieldErrors.category}</small>}</label>
        </section>
        <section className="product-panel"><h2>ارسال</h2><label className="stock-line">وزن محصول (گرم)<input name="weight_grams" type="number" min="0" step="1" placeholder="۰" dir="ltr"/></label></section>
        <section className="product-panel product-options"><h2>تنوع‌ها</h2>
          <label className="product-choice"><input type="checkbox" checked={configureVariants} onChange={e => setConfigureVariants(e.target.checked)}/><PlusCircle size={15}/>این محصول چند تنوع دارد</label>
          {configureVariants && <VariantMatrix photoRef={photoRef} axes={axes} variants={[]} prefix={sku || slug || suffix} busy={busy}/>}
          {configureVariants && !images.length && <small>اگر عکس عمومی انتخاب نکنید، اولین عکس تنوع به‌عنوان تصویر اصلی محصول هم استفاده می‌شود.</small>}
        </section>
        <section className="product-panel product-properties"><h2>اطلاعات تکمیلی محصول</h2>
          <label className="property-row">معرفی کوتاه<input name="short_description" placeholder="مزیت اصلی محصول در یک یا دو جمله" />{fieldErrors.summary && <small className="admin-field-error" role="alert">{fieldErrors.summary}</small>}</label>
          {[["warranty_provider","شرکت گارانتی",160],["box_contents","اقلام داخل جعبه",2000],["installation","شرایط نصب",2000]].map(([key,label,limit])=>
            <label className="property-row" key={key}>{label}<textarea name={String(key)} maxLength={Number(limit)} rows={1} placeholder="＋ افزودن"/></label>)}
        </section>
        <section className="product-panel product-search-listing"><h2>نمایش در موتورهای جست‌وجو</h2>
          <label>عنوان صفحه<input name="seo_title" maxLength={180} value={seoTitle} onChange={e=>setSeoTitle(e.target.value)} placeholder={name}/><small>{seoTitle.length.toLocaleString("fa-IR")} نویسه · پیشنهاد تا ۷۰ نویسه</small></label>
          <label>توضیحات متا<textarea name="seo_description" maxLength={400} rows={3} value={seoDescription} onChange={e=>setSeoDescription(e.target.value)}/><small>{seoDescription.length.toLocaleString("fa-IR")} نویسه · پیشنهاد تا ۱۶۰ نویسه</small></label>
          <label><span className="admin-field-label">شناسهٔ نشانی صفحه</span><div className="admin-assisted-input"><input name="slug" value={slug} onChange={event => { setSlug(sanitizeSlugInput(event.target.value)); setSlugEdited(true); }} onBlur={() => setSlug(current => current.replace(/-+$/, ""))} dir="ltr" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="dyson-v15" /><button type="button" onClick={suggestSlug} title="ساخت شناسه از نام محصول"><Sparkles/>پیشنهاد</button></div><small>نشانی محصول: <bdi dir="ltr">/product/{slug || "dyson-v15"}</bdi></small></label>
        </section>
      </div>
      <aside className="product-side-column">
        <section hidden={configureVariants} className="product-panel product-pricing"><h2>قیمت</h2><div className="price-input"><label><span className="admin-field-label">قیمت فروش</span><AdminMoneyInput name="price_rial" required={state === "active"} />{fieldErrors.price && <small className="admin-field-error" role="alert">{fieldErrors.price}</small>}</label></div><details className="panel-drawer"><summary>قیمت مقایسه‌ای</summary><label>قیمت قبل از تخفیف<AdminMoneyInput name="compare_at_rial" placeholder="اختیاری" />{fieldErrors.compare && <small className="admin-field-error" role="alert">{fieldErrors.compare}</small>}</label></details></section>
        <section hidden={configureVariants} className="product-panel product-inventory"><h2>موجودی</h2><label className="stock-line"><span className="admin-field-label">تعداد موجود</span><input name="on_hand" type="number" min="0" defaultValue="0" required /></label>
          <details className="panel-drawer"><summary>شناسهٔ کالا و عنوان تنوع</summary><label><span className="admin-field-label">شناسهٔ کالا (SKU)</span><div className="admin-assisted-input"><input name="sku" value={sku} onChange={event => setSku(event.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))} dir="ltr" pattern="[A-Z0-9]+(?:(?:-|_)[A-Z0-9]+)*" placeholder="ساخت خودکار" /><button type="button" onClick={suggestSKU} title="ساخت SKU از برند و مدل"><Sparkles/>پیشنهاد</button></div><small>فقط حروف انگلیسی بزرگ، عدد، خط تیره یا زیرخط</small></label><label>عنوان تنوع<input name="variant_title" placeholder="پیش‌فرض، یا رنگ و مدل" /></label></details>
        </section>

        <section className="product-panel"><h2>وضعیت</h2><select aria-label="وضعیت انتشار" name="state" value={state} onChange={e => setState(e.target.value)}><option value="draft">پیش‌نویس</option><option value="active">فعال</option></select></section>
        <section className="product-panel"><h2>انتشار</h2><div className="product-channel"><Store size={15}/>فروشگاه آنلاین</div></section>
        <section className="product-panel"><h2>سازمان‌دهی محصول</h2><label>برند<select name="brand_id" value={brandId} onChange={event => setBrandId(event.target.value)}><option value="">انتخاب برند</option>{brands.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><label>مدل<input name="model" value={model} onChange={event => setModel(event.target.value)} dir="ltr" placeholder="V15" /></label></section>

      </aside>
    </form>
    <details className="admin-create-support"><summary>برند یا دستهٔ جدید نیاز دارید؟</summary><div className="admin-create-grid">
      <form className="address-form" onSubmit={createBrand}><h3>برند جدید</h3><label>نام برند<input name="name" required /></label><label>شناسهٔ انگلیسی<input name="slug" dir="ltr" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" required /></label><button>ایجاد برند</button></form>
      <form className="address-form" onSubmit={createCategory}><h3>دستهٔ جدید</h3><label>نام دسته<input name="name" required /></label><label>شناسهٔ انگلیسی<input name="slug" dir="ltr" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" required /></label><label>دستهٔ والد<select name="parent_id" defaultValue=""><option value="">بدون والد</option>{categories.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><button>ایجاد دسته</button></form>
    </div></details>
  </section>;
}
