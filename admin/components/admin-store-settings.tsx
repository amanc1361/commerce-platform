"use client";

import {AdminSettingsLastChange} from "./admin-settings-last-change";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Store } from "lucide-react";
import { api } from "@/lib/api";
import { createStorefrontClient, type StoreLink, type StoreProfile } from "@/lib/storefront-client";

import { AdminHomeImages } from "./admin-home-images";
import {CustomerWallet} from "./customer-wallet";
import {useAdminPermissions} from "./admin-shell";
const storefront = createStorefrontClient(api);

const profileFields = {
  name: "نام فروشگاه", logo_url: "نشانی لوگو", favicon_url: "نشانی آیکون سایت",
  phone: "تلفن عمومی", email: "ایمیل عمومی", address: "آدرس عمومی",
  social_url: "نشانی شبکه اجتماعی", seo_title: "عنوان پیش‌فرض SEO",
  seo_description: "توضیح پیش‌فرض SEO",
};
type Profile = StoreProfile;
type Shipping = { delivery_note:string; code: string; name: string; base_price_rial: number; is_active: boolean; free_from_subtotal_rial: number | null; provinces: string[] };
const newShipping: Shipping = { delivery_note:"", code: "", name: "", base_price_rial: 0, is_active: true, free_from_subtotal_rial: null, provinces: [] };

export function AdminStoreSettings({initialArea}:{initialArea?:string} = {}) {
  const [section, setSection] = useState<"profile" | "shipping" | "images">(initialArea==="images"?"images":"profile");
  const canWrite = useAdminPermissions().includes("settings.write");
  const [profile, setProfile] = useState<Profile>();
  const [methods, setMethods] = useState<Shipping[]>();
  useEffect(()=>{
    if(profile && (initialArea==="menu" || initialArea==="announcement")) document.getElementById(`store-${initialArea}`)?.scrollIntoView({block:"start"});
  },[initialArea,Boolean(profile)]);
  const [method, setMethod] = useState(newShipping);
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    storefront.profile().then(setProfile).catch(error => setStatus(error.message));
    api<Shipping[]>("/admin/shipping-methods").then(setMethods).catch(error => setStatus(error.message));
  }, []);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !profile || !canWrite) return;
    setBusy(true);
    setStatus("");
    try {
      setProfile(await api<Profile>("/admin/store-profile", { method: "PUT", body: JSON.stringify(profile) }));
      setStatus("شناسنامه فروشگاه ذخیره شد.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "ذخیره انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  async function saveShipping(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !methods) return;
    setBusy(true);
    setStatus("");
    try {
      const saved = await api<Shipping>("/admin/shipping-methods", {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify({ ...method, provinces: method.provinces.map(value => value.trim()).filter(Boolean) }),
      });
      setMethods(current => [...(current ?? []).filter(item => item.code !== saved.code), saved]);
      setMethod(newShipping);
      setEditing(false);
      setStatus("روش ارسال ذخیره شد.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "ذخیره انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="content-workspace-single"><WalletSetting/><AdminSettingsLastChange section="store"/>
    <div className="admin-section-title"><div><h2>تنظیمات فروشگاه</h2><p>شناسنامه عمومی، پیوندهای قالب و روش‌های ارسال را از یک فضای یکپارچه مدیریت کنید.</p></div><Store aria-hidden="true"/></div>
    <div className="store-settings-bar">
      <div role="group" aria-label="بخش تنظیمات فروشگاه">
        <button type="button" aria-pressed={section === "profile"} onClick={() => setSection("profile")}>شناسنامه و پیوندها</button>
        <button type="button" aria-pressed={section === "images"} onClick={() => setSection("images")}>تصاویر صفحهٔ اصلی</button>
        <button type="button" aria-pressed={section === "shipping"} onClick={() => setSection("shipping")}>روش‌های ارسال</button>
      </div>
      <nav aria-label="تنظیمات مرتبط"><Link href="/admin/theme-content">محتوای قالب</Link><Link href="/admin/settings">پرداخت و پیامک</Link></nav>
    </div>
    <p role="status">{status}</p>
    {profile && section === "profile" && <form className="content-admin-card" onSubmit={saveProfile}>
      <h2>شناسنامه عمومی فروشگاه</h2>
      <div className="content-admin-inline">
        {(Object.keys(profileFields) as Array<keyof typeof profileFields>).map(key => <label key={key}>
          {profileFields[key]}
          <input required={key === "name"} maxLength={500} value={profile[key]}
            dir={key.endsWith("_url") || key === "email" || key === "phone" ? "ltr" : undefined}
            onChange={event => setProfile({ ...profile, [key]: event.target.value })}/>
        </label>)}
      </div>
      <fieldset id="store-announcement"><legend>اطلاعیه بالای سایت</legend>
        <label>متن اطلاعیه<input maxLength={160} value={profile.announcement_text ?? ""} placeholder="ارسال مطمئن به سراسر ایران" onChange={event=>setProfile({...profile,announcement_text:event.target.value})}/></label>
        <label>متن لینک<input maxLength={80} value={profile.announcement_link_label ?? ""} placeholder="راهنمای انتخاب و خرید" onChange={event=>setProfile({...profile,announcement_link_label:event.target.value})}/></label>
        <label>نشانی لینک<input dir="ltr" value={profile.announcement_link_href ?? ""} placeholder="/buying-guide" onChange={event=>setProfile({...profile,announcement_link_href:event.target.value})}/></label>
      </fieldset>
      <div id="store-menu">
      <fieldset><legend>اطلاعات تماس پایین سایت</legend>
        <label>تلفن همراه<input dir="ltr" type="tel" value={profile.footer_mobile??""} placeholder="+989122635350" onChange={event=>setProfile({...profile,footer_mobile:event.target.value})}/></label>
        <label>تلفن ثابت<input dir="ltr" type="tel" value={profile.footer_landline??""} placeholder="+984442343221" onChange={event=>setProfile({...profile,footer_landline:event.target.value})}/></label>
        <label>نشانی<input value={profile.footer_address??""} placeholder="آذربایجان غربی - خیابان شورا روبروی مجتمع تجاری نور" onChange={event=>setProfile({...profile,footer_address:event.target.value})}/></label>
      </fieldset>
      <StoreLinksEditor title="پیوندهای منو" links={profile.menu_links}
        onChange={menu_links => setProfile({ ...profile, menu_links })}/>
      <StoreLinksEditor title="پیوندهای پاورقی" links={profile.footer_links}
        onChange={footer_links => setProfile({ ...profile, footer_links })}/></div>
      <button disabled={busy}>ذخیره شناسنامه</button>
    </form>}
    {profile && section === "images" && <form className="content-admin-card" onSubmit={saveProfile}>
      <AdminHomeImages profile={profile} disabled={busy || !canWrite} onChange={patch => setProfile(current => current ? { ...current, ...patch } : current)} />

    </form>}
    {methods && section === "shipping" && <form className="content-admin-card" onSubmit={saveShipping}>
      <h2>روش‌های ارسال</h2>
      <div className="content-admin-list">
        {methods.map(item => <button type="button" key={item.code} disabled={busy}
          onClick={() => { setMethod(item); setEditing(true); }}>
          <span>{item.name}</span><small>{item.is_active ? "فعال" : "غیرفعال"}</small>
        </button>)}
      </div>
      <h3>{editing ? "ویرایش روش ارسال" : "روش ارسال جدید"}</h3>
      <div className="content-admin-inline">
        <label>شناسه انگلیسی<input required dir="ltr" readOnly={editing} maxLength={40}
          value={method.code} onChange={event => setMethod({ ...method, code: event.target.value })}/></label>
        <label>نام روش<input required maxLength={120} value={method.name}
          onChange={event => setMethod({ ...method, name: event.target.value })}/></label>
        <label>هزینه ثابت (ریال)<input required type="number" min={0} max={Number.MAX_SAFE_INTEGER}
          value={Number.isNaN(method.base_price_rial) ? "" : method.base_price_rial}
          onChange={event => setMethod({ ...method, base_price_rial: event.target.valueAsNumber })}/></label>
        <label>حداقل خرید برای ارسال رایگان (ریال)
          <input type="number" min={1} max={Number.MAX_SAFE_INTEGER}
            value={method.free_from_subtotal_rial ?? ""}
            onChange={event => setMethod({ ...method, free_from_subtotal_rial: event.target.value === "" ? null : event.target.valueAsNumber })}/>
          <small>مبلغ کالاها قبل از تخفیف ملاک است. برای اعمال همیشگی هزینه ثابت، خالی بگذارید.</small>
        </label>
        <label className="check-label"><input type="checkbox" checked={method.is_active}
          onChange={event => setMethod({ ...method, is_active: event.target.checked })}/> فعال در تسویه‌حساب</label>
        <label>بازهٔ تحویل و شرایط ارسال<input value={method.delivery_note||""} maxLength={150} placeholder="مثلاً ۲ تا ۴ روز کاری، تحویل در ورودی ساختمان" onChange={event=>setMethod({...method,delivery_note:event.target.value})}/></label>
        <label>استان‌های تحت پوشش
          <textarea rows={3} value={method.provinces.join("\n")}
            onChange={event => setMethod({ ...method, provinces: event.target.value.split("\n") })}/>
          <small>هر استان در یک خط. برای پوشش سراسر کشور خالی بگذارید.</small>
        </label>
      </div>
      <div className="content-admin-actions">
        <button disabled={busy}>ذخیره روش ارسال</button>
        {editing && <button type="button" className="secondary" disabled={busy}
          onClick={() => { setMethod(newShipping); setEditing(false); }}>انصراف</button>}
      </div>
    </form>}
  </div>;
}

function StoreLinksEditor({ title, links, onChange }: {
  title: string;
  links: StoreLink[] | null | undefined;
  onChange: (value: StoreLink[] | null) => void;
}) {
  const rows = links ?? [];
  function update(index: number, field: keyof StoreLink, value: string) {
    onChange(rows.map((row, position) => position === index ? { ...row, [field]: value } : row));
  }
  return <fieldset className="content-admin-card">
    <legend>{title}</legend>
    <small>{links == null ? "پیوندهای پیش‌فرض قالب فعال‌اند." : "پیوندها به ترتیب زیر نمایش داده می‌شوند."}</small>
    {rows.map((row, index) => <div key={index} className="content-admin-inline">
      <label>عنوان<input required maxLength={80} value={row.label}
        onChange={event => update(index, "label", event.target.value)}/></label>
      <label>نشانی<input required dir="ltr" maxLength={500} placeholder="/shop" value={row.href}
        onChange={event => update(index, "href", event.target.value)}/></label>
      <button type="button" className="secondary"
        onClick={() => onChange(rows.filter((_, position) => position !== index))}>حذف پیوند</button>
    </div>)}
    <div className="content-admin-actions">
      <button type="button" disabled={rows.length >= 15}
        onClick={() => onChange([...rows, { label: "", href: "" }])}>افزودن پیوند</button>
      {links != null && <button type="button" className="secondary" onClick={() => onChange(null)}>بازگشت به پیش‌فرض قالب</button>}
    </div>
  </fieldset>;
}

function WalletSetting(){return useAdminPermissions().includes("wallet.write")?<CustomerWallet settings/>:null}
