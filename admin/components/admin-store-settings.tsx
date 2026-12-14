"use client";

import Link from "next/link";
import {useNavigationGuard,useGuardedNavigation} from "./admin-navigation-guard";
import {StorefrontNavigation,StorefrontSettingsLinks} from "./storefront-navigation";
import {useStorefrontFeatures} from "./use-storefront-features";
import {AdminSettingsLastChange} from "./admin-settings-last-change";

import { useEffect, useState, type FormEvent } from "react";
import {ShippingSettings} from "./shipping-settings";

import { api } from "@/lib/api";
import { createStorefrontClient, type StoreLink, type StoreProfile } from "@/lib/storefront-client";

import { AdminHomeImages } from "./admin-home-images";
import {CustomerWallet} from "./customer-wallet";
import {useAdminPermissions} from "./admin-shell";
const storefront = createStorefrontClient(api);

const profileFields = {
  name: "نام فروشگاه",
  phone: "تلفن عمومی", email: "ایمیل عمومی", address: "آدرس عمومی",
  social_url: "نشانی شبکه اجتماعی", seo_title: "عنوان پیش‌فرض SEO",
  seo_description: "توضیح پیش‌فرض SEO",
};
type Profile = StoreProfile;
export function AdminStoreSettings({initialArea}:{initialArea?:string} = {}) {
  const {features}=useStorefrontFeatures();
  const [section, setSection] = useState<"profile" | "shipping" | "images">(initialArea==="images"?"images":"profile");
  const permissions = useAdminPermissions();
  const canWrite = permissions.includes("settings.write");
  const [profile, setProfile] = useState<Profile>();
  const [shippingOpened,setShippingOpened]=useState(false);
  const guard=useGuardedNavigation();
  const area=initialArea&&["images","menu","announcement"].includes(initialArea)?initialArea:"";
  const [saved,setSaved]=useState<Profile>();
  const dirty=!!profile && JSON.stringify(profile)!==JSON.stringify(saved);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  useNavigationGuard(!area&&dirty,!area&&busy);

  useEffect(() => {
    storefront.profile().then(value=>{setProfile(value);setSaved(value)}).catch(error => setStatus(error.message));
  }, [area]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !dirty || !profile || !canWrite) return;
    setBusy(true);
    setStatus("");
    try {
      const result=await api<Profile>("/admin/store-profile", { method: "PUT", body: JSON.stringify(profile) });
      setProfile(result);setSaved(result);
      setStatus(area?"تغییرات فروشگاه ذخیره شد.":"شناسنامه فروشگاه ذخیره شد.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "ذخیره انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="content-workspace-single">
    {area?<StorefrontNavigation active={area} features={features} dirty={dirty} busy={busy}/>:<div className="store-settings-bar">
      <div role="group" aria-label="بخش تنظیمات فروشگاه">
        <button type="button" aria-pressed={section === "profile"} onClick={() => setSection("profile")}>مشخصات فروشگاه</button>
        <button type="button" aria-pressed={section === "shipping"} onClick={() => {setShippingOpened(true);setSection("shipping")}}>روش‌های ارسال</button>
      </div>
      <StorefrontSettingsLinks features={features}/>
    </div>}
    {!area&&<AdminSettingsLastChange section="store"/>}
    {section!=="shipping"&&<p role="status">{status}</p>}
    {profile && section === "profile" && <form className="content-admin-card" onSubmit={saveProfile}>
      <fieldset disabled={!canWrite||busy} className="store-profile-fields">
      {!area&&<><h2>شناسنامه عمومی فروشگاه</h2>
      <div className="content-admin-inline">
        {(Object.keys(profileFields) as Array<keyof typeof profileFields>).map(key => <label key={key}>
          {profileFields[key]}
          <input required={key === "name"} maxLength={500} value={profile[key]}
            dir={key.endsWith("_url") || key === "email" || key === "phone" ? "ltr" : undefined}
            onChange={event => setProfile({ ...profile, [key]: event.target.value })}/>
        </label>)}
      </div>
      </>}
      {area==="announcement"&&<fieldset id="store-announcement"><legend>اطلاعیه بالای سایت</legend>
        <label>متن اطلاعیه<input maxLength={160} value={profile.announcement_text ?? ""} placeholder="ارسال مطمئن به سراسر ایران" onChange={event=>setProfile({...profile,announcement_text:event.target.value})}/></label>
        <label>متن لینک<input maxLength={80} value={profile.announcement_link_label ?? ""} placeholder="راهنمای انتخاب و خرید" onChange={event=>setProfile({...profile,announcement_link_label:event.target.value})}/></label>
        <label>نشانی لینک<input dir="ltr" value={profile.announcement_link_href ?? ""} placeholder="/buying-guide" onChange={event=>setProfile({...profile,announcement_link_href:event.target.value})}/></label>
      </fieldset>}
      {area==="menu"&&<div id="store-menu">
      <fieldset><legend>اطلاعات تماس پایین سایت</legend>
        <p>شماره تماس و نشانی عمومی را در <Link prefetch={false} onNavigate={guard} href="/admin/store">مشخصات فروشگاه</Link> تغییر دهید.</p>
        <details open={!!(saved?.footer_mobile||saved?.footer_landline||saved?.footer_address)}>
          <summary>شماره یا نشانی متفاوت برای پایین سایت</summary>
          <div className="content-admin-inline">
            <label>تلفن همراه<input dir="ltr" type="tel" value={profile.footer_mobile??""} onChange={event=>setProfile({...profile,footer_mobile:event.target.value})}/></label>
            <label>تلفن ثابت<input dir="ltr" type="tel" value={profile.footer_landline??""} onChange={event=>setProfile({...profile,footer_landline:event.target.value})}/></label>
            <label>نشانی<input value={profile.footer_address??""} onChange={event=>setProfile({...profile,footer_address:event.target.value})}/></label>
          </div>
          <small>برای استفاده از تلفن عمومی، هر دو شماره را خالی بگذارید. برای استفاده از نشانی عمومی، نشانی را پاک کنید.</small>
        </details>
      </fieldset>
      <StoreLinksEditor title="پیوندهای منو" links={profile.menu_links}
        onChange={menu_links => setProfile({ ...profile, menu_links })}/>
      <StoreLinksEditor title="پیوندهای پاورقی" links={profile.footer_links}
        onChange={footer_links => setProfile({ ...profile, footer_links })}/></div>}
      <button disabled={busy||!dirty}>{area==="menu"?"ذخیره منو و تماس":area==="announcement"?"ذخیره اطلاعیه":"ذخیره شناسنامه"}</button>
      </fieldset>
    </form>}
    {profile && section === "images" && <form className="content-admin-card" onSubmit={saveProfile}>
      <AdminHomeImages dirty={dirty} setMessage={setStatus} features={features} profile={profile} disabled={busy || !canWrite} onChange={patch => {setStatus("");setProfile(current => current ? { ...current, ...patch } : current)}} />

    </form>}
    {!area&&shippingOpened&&<div hidden={section!=="shipping"}><ShippingSettings canWrite={canWrite}/></div>}
    {!area&&section==="profile"&&<WalletSetting/>}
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
