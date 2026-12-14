"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {useGuardedNavigation,useNavigationGuard} from "./admin-navigation-guard";
import type {StorefrontFeatures} from "./use-storefront-features";
import {useAdminPermissions} from "./admin-shell";
import { api } from "@/lib/api";
import { homeCategoryImage } from "@/lib/home-images";
import { getCategoryLifestyleImage } from "@/lib/category-art";
import { publicMediaUrl } from "@/lib/media-url";
import { selectHeroCategories, selectStorefrontCategories } from "@/lib/storefront";
import type { StoreProfile } from "@/lib/storefront-client";
import type { Category, HeroSlide } from "@/lib/types";

const fields = {
  gallery_image_url: "پس‌زمینهٔ گالری پیش‌فرض",
  guide_image_url: "تصویر راهنمای خرید بالای فوتر",
  favicon_url: "آیکون زبانه مرورگر",
  logo_url: "لوگوی مشترک هدر و فوتر",
} as const;

export function AdminHomeImages({ focus, onUploading, profile, onChange, disabled, features,dirty,setMessage }: {
  focus?: "brand" | "seal";
  onUploading?:(busy:boolean)=>void;
  features: StorefrontFeatures;
  dirty:boolean;
  setMessage:(message:string)=>void;
  profile: StoreProfile;
  onChange: (patch: Partial<StoreProfile>) => void;
  disabled: boolean;
}) {
  const permissions=useAdminPermissions();
  const [view, setView] = useState<{ categories: Category[]; slides: HeroSlide[]; }>();
  const [showGallery,setShowGallery]=useState(false);
  const [uploading, setUploading] = useState(false);
  const guard=useGuardedNavigation();
  useNavigationGuard(false,uploading);
  useEffect(() => {
    if (!showGallery || view || features.gallery===false) return;
    let current = true;
    Promise.all([
      api<Category[]>("/categories"), features.showcase===false?[]:api<HeroSlide[]>("/hero-slides").catch(()=>[]),
    ]).then(([categories, slides]) => {
      if (current) setView({ categories: categories || [], slides: (slides || []).filter(slide => slide.categories?.length) });
    }).catch(() => { if (current) setMessage("دریافت پیش‌نمایش صفحهٔ اصلی انجام نشد."); });
    return () => { current = false; };
  }, [showGallery,view,features.showcase,features.gallery,setMessage]);

  async function upload(key: keyof typeof fields, file: File) {
    setUploading(true);onUploading?.(true);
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
      setUploading(false);onUploading?.(false);
    }
  }

  const topCategories = selectStorefrontCategories(view?.categories || []);
  const fallbackHeroes = new Set(selectHeroCategories(view?.categories || []).map(category => category.id));
  const enamad = profile.enamad_id?.trim() && profile.enamad_code?.trim() && new URLSearchParams({id:profile.enamad_id.trim(),Code:profile.enamad_code.trim()});

  function imageFields(keys: (keyof typeof fields)[]) {
    return <fieldset className="content-admin-inline home-images-grid" disabled={disabled || uploading}>
      {keys.map(key => <div key={key} className="home-image-card">
        {profile[key] && <img src={publicMediaUrl(profile[key])} alt="" />}
        <strong>{fields[key]}</strong>
        <label className="store-image-upload">{profile[key]?"تغییر تصویر":"انتخاب تصویر"}<input aria-label={fields[key]} type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(key, file);
        }}/></label>
        <small>{profile[key] ? "تصویر تنظیم‌شده در پنل" : "هنوز تصویری انتخاب نشده است"}</small>
        {profile[key] && <button type="button" className="secondary" onClick={() => onChange({ [key]: "" })}>حذف تصویر</button>}
      </div>)}
    </fieldset>;
  }

  const sealFields=<>
    <h3>اینماد پایین سایت</h3>
    <fieldset className="content-admin-inline" disabled={disabled || uploading}>
      <label>شناسهٔ رسمی اینماد<input dir="ltr" inputMode="numeric" value={profile.enamad_id || ""} placeholder="شناسه دریافتی از اینماد"
        onChange={event => onChange({ enamad_id: event.target.value })}/></label>
      <label>کد رسمی اینماد<input dir="ltr" autoComplete="off" value={profile.enamad_code || ""} placeholder="کد دریافتی از اینماد"
        onChange={event => onChange({ enamad_code: event.target.value })}/></label>
    </fieldset>
    {enamad?<a href={`https://trustseal.enamad.ir/?${enamad}`} target="_blank" rel="noopener noreferrer">پیش‌نمایش لینک استعلام اینماد</a>:<small>برای نمایش لینک استعلام، شناسه و کد اینماد را وارد کنید.</small>}

  </>;
  if(focus==="brand")return imageFields(["logo_url"]);
  if(focus==="seal")return sealFields;
  return <>
    <h2>لوگو و اینماد</h2>
    {permissions.includes("content.read")&&<p>برای تغییر بنر یا نوشتهٔ روی تصویر، <Link prefetch={false} onNavigate={guard} href="/admin/theme-content">تصاویر و متن قالب</Link> را باز کنید.</p>}
    {imageFields(["logo_url","favicon_url"])}
    <details><summary>ثبت نشانی تصویر به‌صورت دستی</summary>
      {(["logo_url","favicon_url"] as const).map(key=><label key={key}>نشانی {fields[key]}
        <input dir="ltr" maxLength={500} disabled={disabled||uploading} value={profile[key]||""} onChange={event=>onChange({[key]:event.target.value})}/>
      </label>)}
    </details>
    {sealFields}
    <details onToggle={event=>setShowGallery(event.currentTarget.open)}><summary>{features.gallery===false?"تصاویر گالری و راهنما در قالب‌های دیگر":"تصاویر گالری و راهنمای خرید در قالب‌های سازگار"}</summary>
    <p>{features.gallery===false?"قالب فعلی از این تصاویر استفاده نمی‌کند. برای تغییر بنر، ویرایش فروشگاه را باز کنید.":"این گزینه‌ها مربوط به قالب‌هایی هستند که گالری و راهنمای خرید را از تنظیمات فروشگاه می‌خوانند."}</p>
    {imageFields(["gallery_image_url","guide_image_url"])}
    {features.gallery!==false&&<>
    {features.showcase!==false&&<>
    <h3>اسلایدهای ثبت‌شده</h3>
    {view && (view.slides.length === 0 ? <p>اسلایدی برای پیش‌نمایش پیدا نشد.</p> :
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
    </>}
    <h3>تصاویر دسته‌های صفحهٔ اصلی</h3>
    <div className="content-admin-inline home-images-grid">{topCategories.map(category => {
      const { image, source } = homeCategoryImage(category);
      const galleryImage = !view?.slides.length && fallbackHeroes.has(category.id) ? getCategoryLifestyleImage(image) : undefined;
      return <article key={category.id} className="home-image-card">
        {image && <img src={publicMediaUrl(image)} alt="" />}
        {galleryImage && <img src={galleryImage} alt="تصویر نمایش گالری" />}
        <strong>{category.name}</strong><small>{source}{galleryImage ? " · گالری از تصویر محیطی قالب استفاده می‌کند" : ""}</small>
        {permissions.includes("catalog.read")&&permissions.includes("catalog.write")&&<Link prefetch={false} onNavigate={guard} href={`/admin/products?area=categories&category=${encodeURIComponent(category.id)}`}>ویرایش تصویر دستهٔ {category.name}</Link>}
      </article>;
    })}</div>
    </>}
    </details>
    <button disabled={disabled || uploading || !dirty}>ذخیره تصاویر و اینماد</button>
  </>;
}
