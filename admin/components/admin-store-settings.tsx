"use client";
import {AdminDraftRecovery} from "./admin-draft-recovery";

import Link from "next/link";
import {useNavigationGuard,useGuardedNavigation} from "./admin-navigation-guard";
import {StorefrontNavigation,StorefrontSettingsLinks} from "./storefront-navigation";
import {useStorefrontFeatures} from "./use-storefront-features";
import {AdminSettingsLastChange} from "./admin-settings-last-change";

import { useEffect, useRef, useState, type FormEvent } from "react";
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
export const storeAreas = {
  menu:"منوی بالای سایت",footer:"پیوندهای پایین سایت",brand:"نام و لوگوی فروشگاه",
  contact:"اطلاعات تماس",announcement:"اطلاعیه بالای سایت",seal:"اینماد",
};
export type StoreArea = keyof typeof storeAreas;
type PreviewEditor = {area:StoreArea;close:()=>void;saved:()=>void};
export function AdminStoreSettings({initialArea, editor}:{initialArea?:string;editor?:PreviewEditor} = {}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const focus=editor?.area;
  const [uploading,setUploading]=useState(false);
  useEffect(()=>{
    const node=dialog.current;
    node?.showModal();
    return ()=>node?.close();
  },[]);
  const {features}=useStorefrontFeatures();
  const [section, setSection] = useState<"profile" | "shipping" | "images">(initialArea==="shipping"?"shipping":initialArea==="images"?"images":"profile");
  const permissions = useAdminPermissions();
  const canWrite = permissions.includes("settings.write");
  const [profile, setProfile] = useState<Profile>();
  const [shippingOpened,setShippingOpened]=useState(initialArea==="shipping");
  const guard=useGuardedNavigation();
  const area=focus?(focus==="announcement"?"announcement":["menu","footer","contact"].includes(focus)?"menu":"profile"):initialArea&&["images","menu","announcement"].includes(initialArea)?initialArea:"";
  const [saved,setSaved]=useState<Profile>();
  const dirty=!!profile && JSON.stringify(profile)!==JSON.stringify(saved);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  useNavigationGuard((!!editor||!area)&&dirty,(!!editor||!area)&&(busy||uploading));
  function close(){
    if(!busy&&!uploading&&(!dirty||window.confirm("تغییرات این بخش کنار گذاشته شود؟")))editor?.close();
  }

  useEffect(() => {
    storefront.profile().then(value=>{setProfile(value);setSaved(value)}).catch(error => setStatus(error.message));
  }, [area]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || uploading || !dirty || !profile || !canWrite) return;
    if(editor&&!window.confirm("این تغییر بلافاصله در همهٔ صفحه‌های فروشگاه نمایش داده می‌شود. ذخیره شود؟"))return;
    setBusy(true);
    setStatus("");
    try {
      if(editor&&JSON.stringify(await storefront.profile())!==JSON.stringify(saved)){
        setStatus("تنظیمات فروشگاه هم‌زمان تغییر کرده است. این پنجره را ببندید و دوباره باز کنید.");
        return;
      }
      const result=await api<Profile>("/admin/store-profile", { method: "PUT", body: JSON.stringify({...profile,revision:saved?.revision??0}) });
      setProfile(result);setSaved(result);editor?.saved();
      setStatus(area?"تغییرات فروشگاه ذخیره شد.":"شناسنامه فروشگاه ذخیره شد.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "ذخیره انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  const content=<div className="content-workspace-single">
    {profile&&saved&&<AdminDraftRecovery id={`store-profile:${focus||"all"}`} label="اطلاعات فروشگاه" value={profile} baseline={saved} dirty={dirty} enabled={canWrite} busy={busy||uploading} restore={setProfile}/>}

    {editor?null:area?<StorefrontNavigation active={area} features={features} dirty={dirty} busy={busy}/>:<div className="store-settings-bar">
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
      {focus==="brand"&&<label>نام فروشگاه<input required maxLength={500} value={profile.name} onChange={event=>setProfile({...profile,name:event.target.value})}/></label>}
      {(focus==="brand"||focus==="seal")&&<AdminHomeImages focus={focus} onUploading={setUploading} dirty={dirty} setMessage={setStatus} features={features} profile={profile} disabled={busy||!canWrite}
        onChange={patch=>setProfile(current=>current?{...current,...patch}:current)}/>}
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
      {(!focus||focus==="contact")&&<fieldset><legend>اطلاعات تماس پایین سایت</legend>
        {focus?<div className="content-admin-inline">
          {(["phone","address","social_url"] as const).map(key=><label key={key}>{profileFields[key]}
            <input dir={key==="address"?"rtl":"ltr"} value={profile[key]??""} onChange={event=>setProfile({...profile,[key]:event.target.value})}/>
          </label>)}
        </div>:<p>شماره تماس و نشانی عمومی را در <Link prefetch={false} onNavigate={guard} href="/admin/store">مشخصات فروشگاه</Link> تغییر دهید.</p>}
        <details open={!!(saved?.footer_mobile||saved?.footer_landline||saved?.footer_address)}>
          <summary>شماره یا نشانی متفاوت برای پایین سایت</summary>
          <div className="content-admin-inline">
            <label>تلفن همراه<input dir="ltr" type="tel" value={profile.footer_mobile??""} onChange={event=>setProfile({...profile,footer_mobile:event.target.value})}/></label>
            <label>تلفن ثابت<input dir="ltr" type="tel" value={profile.footer_landline??""} onChange={event=>setProfile({...profile,footer_landline:event.target.value})}/></label>
            <label>نشانی<input value={profile.footer_address??""} onChange={event=>setProfile({...profile,footer_address:event.target.value})}/></label>
          </div>
          <small>برای استفاده از تلفن عمومی، هر دو شماره را خالی بگذارید. برای استفاده از نشانی عمومی، نشانی را پاک کنید.</small>
        </details>
      </fieldset>}
      {(!focus||focus==="menu")&&<StoreLinksEditor title="پیوندهای منو" links={profile.menu_links}
        onChange={menu_links => setProfile({ ...profile, menu_links })}/>}
      {(!focus||focus==="footer")&&<StoreLinksEditor title="پیوندهای پاورقی" links={profile.footer_links}
        onChange={footer_links => setProfile({ ...profile, footer_links })}/>}</div>}
      <button disabled={busy||uploading||!dirty}>{editor?"ذخیره در همهٔ صفحه‌ها":area==="menu"?"ذخیره منو و تماس":area==="announcement"?"ذخیره اطلاعیه":"ذخیره شناسنامه"}</button>
      </fieldset>
    </form>}
    {profile && section === "images" && <form className="content-admin-card" onSubmit={saveProfile}>
      <AdminHomeImages dirty={dirty} setMessage={setStatus} features={features} profile={profile} disabled={busy || !canWrite} onChange={patch => {setStatus("");setProfile(current => current ? { ...current, ...patch } : current)}} />

    </form>}
    {!area&&shippingOpened&&<div hidden={section!=="shipping"}><ShippingSettings canWrite={canWrite}/></div>}
    {!area&&section==="profile"&&<WalletSetting/>}
  </div>;
  if(!editor)return content;
  return <dialog ref={dialog} aria-labelledby="store-dialog-title" className="sf-store-dialog"
    onCancel={event=>{event.preventDefault();close()}}>
    <div className="content-admin-actions"><h2 id="store-dialog-title">{storeAreas[editor.area]}</h2>
      <button type="button" className="secondary" disabled={busy||uploading} onClick={close}>بستن</button>
    </div>
    <p>این بخش بین همهٔ صفحه‌ها مشترک است و با ذخیره، بلافاصله روی سایت تغییر می‌کند. پیش‌نویس صفحه جداگانه ذخیره می‌شود.</p>
    {!canWrite?<p>برای ویرایش این بخش به دسترسی ویرایش تنظیمات فروشگاه نیاز دارید.</p>:content}
  </dialog>;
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
