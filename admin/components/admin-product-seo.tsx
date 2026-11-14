"use client";

import { FormEvent, useState } from "react";
import { api } from "@/lib/api";

export type AdminSEO = { title: string; description: string; canonical_url: string; robots: string; og_image_url: string };

export function AdminProductSEO({ productId, productName, slug, seo, refresh }: { productId: string; productName: string; slug: string; seo: AdminSEO; refresh: () => Promise<void> }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState(seo.title);
  const [description, setDescription] = useState(seo.description);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await api(`/admin/products/${productId}/seo`, { method: "PUT", body: JSON.stringify({
        title: data.get("title"), description: data.get("description"), canonical_url: data.get("canonical_url"),
        robots: data.get("robots"), og_image_url: data.get("og_image_url"),
      }) });
      await refresh(); setMessage("اطلاعات سئوی محصول ذخیره شد.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "ذخیره اطلاعات سئو انجام نشد."); }
    finally { setBusy(false); }
  }

  return <section id="admin-product-seo" className="admin-subsection admin-seo-editor">
    <div className="admin-section-title"><div><p>نمایش در جستجو</p><h3>عنوان و توضیح سئو</h3></div></div>
    <p>اگر این بخش خالی بماند، نام و معرفی خود محصول استفاده می‌شود.</p>
    <form onSubmit={save}>
      <label>عنوان صفحه<input name="title" maxLength={180} value={title} onChange={event => setTitle(event.target.value)} placeholder={productName} /></label>
      <label>توضیح نتیجهٔ جستجو<textarea name="description" rows={3} maxLength={400} value={description} onChange={event => setDescription(event.target.value)} placeholder="خلاصه‌ای روشن از محصول و مزیت آن" /></label>
      <div className="admin-seo-preview" aria-label="پیش‌نمایش نتیجه جستجو"><small dir="ltr">/product/{slug}</small><strong>{title || productName}</strong><p>{description || "توضیح محصول در نتیجهٔ جستجو اینجا دیده می‌شود."}</p></div>
      <details><summary>تنظیمات پیشرفته</summary><div className="admin-seo-advanced">
        <label>نشانی canonical<input name="canonical_url" dir="ltr" defaultValue={seo.canonical_url} placeholder="اختیاری" /></label>
        <input type="hidden" name="robots" value={seo.robots || ""} />
        <label>نشانی تصویر اشتراک‌گذاری<input name="og_image_url" dir="ltr" defaultValue={seo.og_image_url} placeholder="https://..." /></label>
      </div></details>
      <button disabled={busy}>{busy ? "در حال ذخیره…" : "ذخیره اطلاعات سئو"}</button>
    </form>
    <p role="status" aria-live="polite">{message}</p>
  </section>;
}
