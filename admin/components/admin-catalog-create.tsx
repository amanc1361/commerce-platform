"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ImagePlus, Sparkles, Star, Trash2, UploadCloud } from "lucide-react";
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

export function AdminCatalogCreate({ onBack, onProductCreated }: { onBack: () => void; onProductCreated: (id: string, notice: string) => void }) {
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
    const price = Number(data.get("price_rial") || 0);
    const compareAt = Number(data.get("compare_at_rial") || 0);
    const requestedState = String(data.get("state") || "draft");
    const categoryId = String(data.get("category_id") || "");
    const shortDescription = String(data.get("short_description") || "").trim();
    const description = String(data.get("description") || "");
    const errors: Record<string, string> = {};
    if (price <= 0) errors.price = "قیمت فروش باید بیشتر از صفر باشد.";
    if (compareAt > 0 && compareAt <= price) errors.compare = "قیمت قبل از تخفیف باید از قیمت فروش بیشتر باشد.";
    if (requestedState === "active") {
      if (!categoryId) errors.category = "دسته اصلی را برای انتشار انتخاب کنید.";
      if (!shortDescription) errors.summary = "معرفی کوتاه را برای انتشار بنویسید.";
      if (!hasDescription(description)) errors.description = "توضیحات را برای انتشار بنویسید.";
      if (!images.length) errors.images = "برای انتشار حداقل یک تصویر انتخاب کنید.";
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length) { setMessage("فیلدهای مشخص‌شده را بررسی کنید."); return; }
    setBusy(true); setMessage("در حال ساخت محصول…");
    try {
      const created = await api<{ id: string }>("/admin/products", { method: "POST", body: JSON.stringify({
        name: data.get("name"), slug: data.get("slug"), model: data.get("model"), sku: data.get("sku"),
        variant_title: data.get("variant_title"), brand_id: data.get("brand_id") || null,
        category_id: categoryId || null, state: "draft",
        short_description: shortDescription, description,
        price_rial: price,
        compare_at_rial: compareAt || null,
        on_hand: Number(data.get("on_hand") || 0), image_url: "", image_alt: "",
      }) });
      const files = images.map(item => item.file);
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
      if (requestedState === "active" && uploaded === files.length) {
        try {
          setMessage("در حال بررسی و انتشار محصول…");
          await api(`/admin/products/${created.id}`, { method: "PATCH", body: JSON.stringify({
            name: data.get("name"), slug: data.get("slug"), model: data.get("model"), brand_id: data.get("brand_id") || null,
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
      form.reset(); setName(""); setSlug(""); setSlugEdited(false); setModel(""); setBrandId(""); setSku(""); setImages(current => { current.forEach(item => URL.revokeObjectURL(item.preview)); return []; }); onProductCreated(created.id, notice);
    } catch (error) { setMessage(error instanceof Error ? error.message : "ایجاد محصول انجام نشد."); }
    finally { setBusy(false); }
  }

  return <section id="catalog-create" aria-busy={busy}>
    <div className="admin-route-heading"><h1>محصول جدید</h1><button type="button" className="admin-back-action" onClick={onBack} disabled={busy}>بازگشت به فهرست</button></div>
    <p role="status" aria-live="polite" className="admin-message">{message}</p>
    <form className="admin-create-product" onSubmit={createProduct}>
      <section className="admin-create-step"><div className="admin-create-step-title"><div><h3>هویت محصول</h3></div></div>
        <div className="admin-create-fields">
          <label className="wide"><span className="admin-field-label">نام محصول <em>ضروری</em></span><input name="name" value={name} onChange={event => { const next = event.target.value; setName(next); if (!slugEdited) setSlug(slugify(next)); }} placeholder="مثلاً جاروبرقی دایسون مدل V15" required autoFocus /></label>
          <label><span className="admin-field-label">شناسهٔ نشانی صفحه <em>ضروری</em></span><div className="admin-assisted-input"><input name="slug" value={slug} onChange={event => { setSlug(sanitizeSlugInput(event.target.value)); setSlugEdited(true); }} onBlur={() => setSlug(current => current.replace(/-+$/, ""))} dir="ltr" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="dyson-v15" required /><button type="button" onClick={suggestSlug} title="ساخت شناسه از نام محصول"><Sparkles/>پیشنهاد</button></div><small>نشانی محصول: <bdi dir="ltr">/product/{slug || "dyson-v15"}</bdi></small></label>
          <label>مدل<input name="model" value={model} onChange={event => setModel(event.target.value)} dir="ltr" placeholder="V15" /></label>
          <label>برند<select name="brand_id" value={brandId} onChange={event => setBrandId(event.target.value)}><option value="">انتخاب برند</option>{brands.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
          <label>دستهٔ اصلی<select name="category_id" defaultValue=""><option value="">انتخاب دسته</option>{categories.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select>{fieldErrors.category && <small className="admin-field-error" role="alert">{fieldErrors.category}</small>}</label>
        </div>
      </section>
      <section className="admin-create-step"><div className="admin-create-step-title"><span>۲</span><div><h3>فروش و موجودی</h3><p>برای محصول ساده یک تنوع اولیه ساخته می‌شود.</p></div></div>
        <div className="admin-create-fields">
          <label><span className="admin-field-label">شناسهٔ کالا (SKU) <em>ضروری</em></span><div className="admin-assisted-input"><input name="sku" value={sku} onChange={event => setSku(event.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))} dir="ltr" pattern="[A-Z0-9]+(?:(?:-|_)[A-Z0-9]+)*" placeholder="DY-V15-001" required /><button type="button" onClick={suggestSKU} title="ساخت SKU از برند و مدل"><Sparkles/>پیشنهاد</button></div><small>فقط حروف انگلیسی بزرگ، عدد، خط تیره یا زیرخط</small></label>
          <label>عنوان تنوع<input name="variant_title" placeholder="پیش‌فرض، یا رنگ و مدل" /></label>
          <label><span className="admin-field-label">قیمت فروش <em>ضروری</em></span><AdminMoneyInput name="price_rial" required />{fieldErrors.price && <small className="admin-field-error" role="alert">{fieldErrors.price}</small>}</label>
          <label>قیمت قبل از تخفیف<AdminMoneyInput name="compare_at_rial" placeholder="اختیاری" />{fieldErrors.compare && <small className="admin-field-error" role="alert">{fieldErrors.compare}</small>}</label>
          <label><span className="admin-field-label">تعداد موجود <em>ضروری</em></span><input name="on_hand" type="number" min="0" defaultValue="0" required /></label>
          <label>وضعیت انتشار<select name="state" defaultValue="draft"><option value="draft">ذخیره به‌صورت پیش‌نویس</option><option value="active">انتشار پس از تکمیل و بارگذاری تصاویر</option></select><small>برای انتشار، دسته، معرفی، توضیحات، قیمت و تصویر اصلی بررسی می‌شوند.</small></label>
        </div>
      </section>
      <section className="admin-create-step"><div className="admin-create-step-title"><span>۳</span><div><h3>تصویر و معرفی</h3><p>این بخش را می‌توانید پس از ثبت هم تکمیل کنید.</p></div></div>
        <div className="admin-create-fields">
          <div className="admin-create-images wide">
            <div className="admin-create-images-label"><div><b>عکس‌های محصول</b><small>حداکثر ۱۰ تصویر و ۸ مگابایت برای هر فایل</small></div>{images.length > 0 && <span>{images.length.toLocaleString("fa-IR")} تصویر انتخاب شده</span>}</div>
            <div {...imageDropzone.getRootProps()} className="admin-create-image-drop" data-dragging={imageDropzone.isDragActive} data-disabled={busy || images.length >= 10}>
              <input {...imageDropzone.getInputProps()} aria-label="انتخاب تصاویر محصول"/>
              {imageDropzone.isDragActive ? <UploadCloud/> : <ImagePlus/>}
              <strong>{imageDropzone.isDragActive ? "تصاویر را همین‌جا رها کنید" : images.length ? "تصاویر بیشتری اضافه کنید" : "تصاویر را بکشید و اینجا رها کنید"}</strong>
              <span>یا برای انتخاب چند فایل کلیک کنید</span>
            </div>
            {fieldErrors.images && <small className="admin-field-error" role="alert">{fieldErrors.images}</small>}
            {images.length > 0 && <div className="admin-create-image-list">{images.map((item, index) => <article key={`${item.file.name}-${item.file.lastModified}`}>
              <img src={item.preview} alt={`پیش‌نمایش ${item.file.name}`}/>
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
          <label className="wide">معرفی کوتاه<input name="short_description" placeholder="مزیت اصلی محصول در یک یا دو جمله" />{fieldErrors.summary && <small className="admin-field-error" role="alert">{fieldErrors.summary}</small>}</label>
          <AdminDescriptionEditor />{fieldErrors.description && <p className="admin-field-error wide" role="alert">{fieldErrors.description}</p>}
        </div>
      </section>
      <div className="admin-create-submit"><p>محصول را می‌توانید به‌صورت پیش‌نویس ذخیره و بعداً کامل کنید.</p><button disabled={busy}>{busy ? "در حال ذخیره…" : "ثبت محصول و ادامهٔ تکمیل"}</button></div>
    </form>
    <details className="admin-create-support"><summary>برند یا دستهٔ جدید نیاز دارید؟</summary><div className="admin-create-grid">
      <form className="address-form" onSubmit={createBrand}><h3>برند جدید</h3><label>نام برند<input name="name" required /></label><label>شناسهٔ انگلیسی<input name="slug" dir="ltr" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" required /></label><button>ایجاد برند</button></form>
      <form className="address-form" onSubmit={createCategory}><h3>دستهٔ جدید</h3><label>نام دسته<input name="name" required /></label><label>شناسهٔ انگلیسی<input name="slug" dir="ltr" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" required /></label><label>دستهٔ والد<select name="parent_id" defaultValue=""><option value="">بدون والد</option>{categories.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><button>ایجاد دسته</button></form>
    </div></details>
  </section>;
}
