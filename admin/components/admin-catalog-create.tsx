"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { uploadProductImage } from "@/lib/admin-media";

type Brand = { id: string; name: string };
type Category = { id: string; name: string };

export function AdminCatalogCreate({ onProductCreated }: { onProductCreated: (id: string, notice: string) => void }) {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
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
    setBusy(true); setMessage("در حال ساخت محصول…");
    try {
      const created = await api<{ id: string }>("/admin/products", { method: "POST", body: JSON.stringify({
        name: data.get("name"), slug: data.get("slug"), model: data.get("model"), sku: data.get("sku"),
        variant_title: data.get("variant_title"), brand_id: data.get("brand_id") || null,
        category_id: data.get("category_id") || null, state: data.get("state"),
        short_description: data.get("short_description"), description: data.get("description"),
        price_rial: Number(data.get("price_rial") || 0),
        compare_at_rial: data.get("compare_at_rial") ? Number(data.get("compare_at_rial")) : null,
        on_hand: Number(data.get("on_hand") || 0), image_url: data.get("image_url"), image_alt: data.get("image_alt"),
      }) });
      const files = data.getAll("images").filter((item): item is File => item instanceof File && item.size > 0);
      let uploaded = 0; let notice = "محصول ساخته شد. اطلاعات تکمیلی را وارد کنید.";
      for (const [index, file] of files.entries()) {
        try {
          setMessage(`در حال بارگذاری تصویر ${index + 1} از ${files.length}…`);
          await uploadProductImage(created.id, file, index + (data.get("image_url") ? 1 : 0), index === 0 && !data.get("image_url"));
          uploaded++;
        } catch (error) {
          notice = `محصول ساخته شد و ${uploaded.toLocaleString("fa-IR")} تصویر بارگذاری شد. ${error instanceof Error ? error.message : "ادامهٔ بارگذاری انجام نشد."}`;
          break;
        }
      }
      form.reset(); onProductCreated(created.id, notice);
    } catch (error) { setMessage(error instanceof Error ? error.message : "ایجاد محصول انجام نشد."); }
    finally { setBusy(false); }
  }

  return <section id="catalog-create" aria-busy={busy}>
    <header className="admin-create-header"><span>ثبت دستی محصول</span><h2>محصول جدید</h2><p>اطلاعات اصلی را ثبت کنید؛ سپس تصاویر، ویژگی‌ها و تنوع‌ها را در صفحهٔ ویرایش کامل کنید.</p></header>
    <p role="status" aria-live="polite" className="admin-message">{message}</p>
    <form className="admin-create-product" onSubmit={createProduct}>
      <section className="admin-create-step"><div className="admin-create-step-title"><span>۱</span><div><h3>هویت محصول</h3><p>اطلاعاتی که مشتری برای شناخت محصول می‌بیند.</p></div></div>
        <div className="admin-create-fields">
          <label className="wide">نام محصول <em>ضروری</em><input name="name" placeholder="مثلاً جاروبرقی دایسون مدل V15" required autoFocus /></label>
          <label>شناسهٔ نشانی صفحه <em>ضروری</em><input name="slug" dir="ltr" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="dyson-v15" required /><small>حروف انگلیسی کوچک، عدد و خط تیره</small></label>
          <label>مدل<input name="model" dir="ltr" placeholder="V15" /></label>
          <label>برند<select name="brand_id" defaultValue=""><option value="">انتخاب برند</option>{brands.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
          <label>دستهٔ اصلی<select name="category_id" defaultValue=""><option value="">انتخاب دسته</option>{categories.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
        </div>
      </section>
      <section className="admin-create-step"><div className="admin-create-step-title"><span>۲</span><div><h3>فروش و موجودی</h3><p>برای محصول ساده یک تنوع اولیه ساخته می‌شود.</p></div></div>
        <div className="admin-create-fields">
          <label>شناسهٔ کالا (SKU) <em>ضروری</em><input name="sku" dir="ltr" placeholder="DY-V15-001" required /></label>
          <label>عنوان تنوع<input name="variant_title" placeholder="پیش‌فرض، یا رنگ و مدل" /></label>
          <label>قیمت فروش، ریال <em>ضروری</em><input name="price_rial" type="number" min="0" placeholder="۰" required /></label>
          <label>قیمت قبل از تخفیف، ریال<input name="compare_at_rial" type="number" min="0" placeholder="اختیاری" /></label>
          <label>تعداد موجود <em>ضروری</em><input name="on_hand" type="number" min="0" defaultValue="0" required /></label>
          <label>وضعیت<select name="state" defaultValue="draft"><option value="draft">پیش‌نویس</option><option value="active">فعال و قابل نمایش</option></select></label>
        </div>
      </section>
      <section className="admin-create-step"><div className="admin-create-step-title"><span>۳</span><div><h3>تصویر و معرفی</h3><p>این بخش را می‌توانید پس از ثبت هم تکمیل کنید.</p></div></div>
        <div className="admin-create-fields">
          <label className="admin-create-images">عکس‌های محصول<input name="images" type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple /><small>چند عکس را هم‌زمان انتخاب کنید. اولین عکس، تصویر اصلی می‌شود.</small></label>
          <details className="admin-create-url wide"><summary>عکس اصلی را با نشانی فایل وارد می‌کنم</summary><div><label>نشانی عکس<input name="image_url" dir="ltr" placeholder="https://..." /></label><label>توضیح عکس<input name="image_alt" placeholder="توضیح کوتاه تصویر" /></label></div></details>
          <label className="wide">معرفی کوتاه<input name="short_description" placeholder="مزیت اصلی محصول در یک یا دو جمله" /></label>
          <label className="wide">توضیحات اولیه<textarea name="description" rows={4} placeholder="بخش‌بندی و پیش‌نمایش در صفحهٔ ویرایش در دسترس است." /></label>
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
