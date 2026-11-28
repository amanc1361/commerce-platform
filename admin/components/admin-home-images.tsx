"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { defaultEnamad, defaultHomeImages, homeCategoryImage } from "@/lib/home-images";
import { getCategoryLifestyleImage } from "@/lib/category-art";
import { publicMediaUrl } from "@/lib/media-url";
import { isPeriwinkleMist } from "@/lib/palettes";
import { selectHeroCategories, selectStorefrontCategories } from "@/lib/storefront";
import type { StoreProfile } from "@/lib/storefront-client";
import type { Category, HeroSlide } from "@/lib/types";

const fields = {
  gallery_image_url: "پس‌زمینهٔ گالری پیش‌فرض",
  guide_image_url: "تصویر راهنمای خرید بالای فوتر",
  logo_url: "لوگوی مشترک هدر و فوتر",
} as const;

export function AdminHomeImages({ profile, onChange, disabled }: {
  profile: StoreProfile;
  onChange: (patch: Partial<StoreProfile>) => void;
  disabled: boolean;
}) {
  const [view, setView] = useState<{ categories: Category[]; slides: HeroSlide[]; blue: boolean }>();
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let current = true;
    Promise.all([
      api<Category[]>("/categories"), api<HeroSlide[]>("/hero-slides"), api<string[]>("/storefront-palette"),
    ]).then(([categories, slides, palette]) => {
      if (current) setView({ categories: categories || [], slides: (slides || []).filter(slide => slide.categories?.length), blue: isPeriwinkleMist(palette || []) });
    }).catch(() => { if (current) setMessage("دریافت پیش‌نمایش صفحهٔ اصلی انجام نشد."); });
    return () => { current = false; };
  }, []);

  async function upload(key: keyof typeof fields, file: File) {
    setUploading(true);
    setMessage("");
    try {
      const body = new FormData();
      body.set("file", file);
      const result = await api<{ url: string }>("/admin/store-profile/media", { method: "POST", body });
      onChange({ [key]: publicMediaUrl(result.url) });
      setMessage("تصویر بارگذاری شد. برای نمایش در سایت، تغییرات را ذخیره کنید.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "بارگذاری تصویر انجام نشد.");
    } finally {
      setUploading(false);
    }
  }

  const defaults = defaultHomeImages(view?.blue ?? false);
  const topCategories = selectStorefrontCategories(view?.categories || []);
  const fallbackHeroes = new Set(selectHeroCategories(view?.categories || []).map(category => category.id));
  const enamad = new URLSearchParams({ id: profile.enamad_id || defaultEnamad.id, Code: profile.enamad_code || defaultEnamad.code });

  return <>
    <h2>تصاویر صفحهٔ اصلی</h2>
    <p role="status">{message}</p>
    <fieldset className="content-admin-inline home-images-grid" disabled={disabled || uploading}>
      {(Object.keys(fields) as Array<keyof typeof fields>).map(key => <div key={key} className="home-image-card">
        <img src={publicMediaUrl(profile[key] || defaults[key])} alt="" />
        <label>{fields[key]}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(key, file);
        }}/></label>
        <small>{profile[key] ? "تصویر تنظیم‌شده در پنل" : "تصویر پیش‌فرض قالب"}</small>
        {profile[key] && <button type="button" className="secondary" onClick={() => onChange({ [key]: "" })}>بازگشت به تصویر پیش‌فرض</button>}
      </div>)}
    </fieldset>
    <h3>اینماد فوتر</h3>
    <fieldset className="content-admin-inline" disabled={disabled || uploading}>
      <label>شناسهٔ رسمی اینماد<input dir="ltr" inputMode="numeric" value={profile.enamad_id || ""} placeholder={defaultEnamad.id}
        onChange={event => onChange({ enamad_id: event.target.value })}/></label>
      <label>کد رسمی اینماد<input dir="ltr" autoComplete="off" value={profile.enamad_code || ""} placeholder="پیش‌فرض فروشگاه"
        onChange={event => onChange({ enamad_code: event.target.value })}/></label>
    </fieldset>
    <a href={`https://trustseal.enamad.ir/?${enamad}`} target="_blank" rel="noopener noreferrer">پیش‌نمایش لینک استعلام اینماد</a>
    <button disabled={disabled || uploading}>ذخیره تصاویر و اینماد</button>
    <h3>ویترین و اسلایدهای فعال</h3>
    <Link href="/admin/content">ویرایش ویترین در مدیریت محتوا</Link>
    {view && (view.slides.length === 0 ? <p>گالری پیش‌فرض اکنون در صفحهٔ اصلی نمایش داده می‌شود.</p> :
      <div className="content-admin-inline home-images-grid">{view.slides.map(slide => <article key={slide.id} className="home-image-card">
        <strong>{slide.title}</strong>
        <img src={publicMediaUrl(slide.desktop_image_url)} alt="تصویر دسکتاپ" />
        {slide.mobile_image_url && <img src={publicMediaUrl(slide.mobile_image_url)} alt="تصویر موبایل" />}
        <ul>{slide.categories.map(category => {
          const fallback = view.categories.find(item => item.id === category.id);
          const source = category.image_url ? "تصویر ثبت‌شده برای دسته" : fallback ? homeCategoryImage(fallback).source : "بدون تصویر";
          return <li key={category.id}>{category.name} · {source}</li>;
        })}</ul>
        <small>{slide.mobile_image_url ? "تصویر اختصاصی دسکتاپ و موبایل" : "تصویر دسکتاپ در موبایل هم استفاده می‌شود."}</small>
      </article>)}</div>)}
    <h3>تصاویر دسته‌های صفحهٔ اصلی</h3>
    <div className="content-admin-inline home-images-grid">{topCategories.map(category => {
      const { image, source } = homeCategoryImage(category);
      const galleryImage = !view?.slides.length && fallbackHeroes.has(category.id) ? getCategoryLifestyleImage(image) : undefined;
      return <article key={category.id} className="home-image-card">
        {image && <img src={publicMediaUrl(image)} alt="" />}
        {galleryImage && <img src={galleryImage} alt="تصویر نمایش گالری" />}
        <strong>{category.name}</strong><small>{source}{galleryImage ? " · گالری از تصویر محیطی قالب استفاده می‌کند" : ""}</small>
        <Link href={`/admin/products?category=${encodeURIComponent(category.id)}`}>باز کردن دسته</Link>
      </article>;
    })}</div>
  </>;
}
