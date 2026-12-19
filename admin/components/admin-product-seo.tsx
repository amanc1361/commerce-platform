"use client";
import {AdminImageField} from "./admin-image-field";
import {AdminDraftRecovery} from "./admin-draft-recovery";

import { FormEvent, useMemo, useState } from "react";
import { api } from "@/lib/api";
import {Check,Lightbulb,Search,Share2} from "lucide-react";

export type AdminSEO = { revision?:number; title: string; description: string; canonical_url: string; robots: string; og_image_url: string };

export function AdminProductSEO({ productId, productName, shortDescription, slug, seo, refresh, onEdit, onSaved, onBusy }: { onEdit:()=>void; onSaved:()=>void; onBusy:(value:boolean)=>void; productId: string; productName: string; shortDescription:string; slug: string; seo: AdminSEO; refresh: () => Promise<void> }) {
  const [editRevision,setEditRevision]=useState(seo.revision??0);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState(seo.title);
  const [description, setDescription] = useState(seo.description);
  const [shareImage,setShareImage] = useState(seo.og_image_url);
  const [canonical,setCanonical]=useState(seo.canonical_url||"");
  const [robots,setRobots]=useState(seo.robots||"");
  const [dirty,setDirty]=useState(false);
  const score=useMemo(()=>[title.length>=30&&title.length<=65,description.length>=80&&description.length<=170,Boolean(slug),Boolean(shareImage.trim())].filter(Boolean).length,[title,description,slug,shareImage]);
  const titleTone=title.length===0?"empty":title.length<30?"short":title.length<=65?"good":"long";
  const descriptionTone=description.length===0?"empty":description.length<80?"short":description.length<=170?"good":"long";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true); onBusy(true);
    try {
      const saved=await api<{revision:number}>(`/admin/products/${productId}/seo`, { method: "PUT", body: JSON.stringify({
        revision:editRevision,title: data.get("title"), description: data.get("description"), canonical_url: data.get("canonical_url"),
        robots: data.get("robots"), og_image_url: data.get("og_image_url"),
      }) });
      setEditRevision(saved?.revision??editRevision+1);
      await refresh(); setDirty(false); onSaved(); setMessage("اطلاعات سئوی محصول ذخیره شد.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "ذخیره اطلاعات سئو انجام نشد."); }
    finally { setBusy(false); onBusy(false); }
  }

  return <section inert={busy} id="admin-product-seo" className="admin-subsection admin-seo-editor"><AdminDraftRecovery id={`product-seo:${productId}`} label="سئوی محصول" value={{title,description,shareImage,canonical,robots}} baseline={seo} dirty={dirty} busy={busy} restore={v=>{setTitle(v.title);setDescription(v.description);setShareImage(v.shareImage);setCanonical(v.canonical);setRobots(v.robots);setDirty(true);onEdit()}}/>
    <div className="admin-section-title"><div><p>نمایش در گوگل و شبکه‌های اجتماعی</p><h3>بهینه‌سازی برای جستجو</h3><small>فقط دو فیلد اصلی را کامل کنید؛ تنظیمات فنی اختیاری‌اند.</small></div><span className="admin-seo-score" data-score={score}>{score.toLocaleString("fa-IR")} از ۴</span></div>
    <div className="admin-seo-guide"><Lightbulb/><div><b>از کجا شروع کنم؟</b><p>عنوان را روشن و طبیعی بنویسید؛ توضیح باید مزیت اصلی محصول را در یک یا دو جمله بیان کند.</p></div><button type="button" onClick={()=>{onEdit();setTitle(productName.slice(0,65));setDescription(shortDescription.slice(0,170))}}>استفاده از اطلاعات محصول</button></div>
    <form onChange={()=>{setDirty(true);onEdit()}} onSubmit={save}>
      <div className="admin-seo-workspace"><div className="admin-seo-fields"><label><span>عنوان نتیجه جستجو <b data-tone={titleTone}>{title.length.toLocaleString("fa-IR")} / ۶۵</b></span><small>نام محصول، مدل و مهم‌ترین تمایز را طبیعی بنویسید.</small><input name="title" maxLength={180} value={title} onChange={event => setTitle(event.target.value)} placeholder={productName} /></label><label><span>توضیح نتیجه جستجو <b data-tone={descriptionTone}>{description.length.toLocaleString("fa-IR")} / ۱۷۰</b></span><small>به کاربر بگویید این محصول چیست و چرا ارزش بررسی دارد.</small><textarea name="description" rows={4} maxLength={400} value={description} onChange={event => setDescription(event.target.value)} placeholder="مزیت اصلی، کاربرد و ویژگی متمایز محصول…" /></label><div className="admin-seo-checklist"><span data-ready={titleTone==="good"}><Check/> عنوان بین ۳۰ تا ۶۵ نویسه</span><span data-ready={descriptionTone==="good"}><Check/> توضیح بین ۸۰ تا ۱۷۰ نویسه</span><span data-ready={Boolean(slug)}><Check/> نشانی محصول معتبر</span></div></div><div className="admin-seo-preview-wrap"><div><Search/><span>پیش‌نمایش در جستجو</span></div><div className="admin-seo-preview" aria-label="پیش‌نمایش نتیجه جستجو"><small dir="ltr">/product/{slug}</small><strong>{title || productName}</strong><p>{description || shortDescription || "توضیح محصول در نتیجهٔ جستجو اینجا دیده می‌شود."}</p></div><small>ظاهر نهایی ممکن است توسط موتور جستجو کمی تغییر کند.</small></div></div>
      <details className="admin-seo-technical"><summary><Share2/> اشتراک‌گذاری و تنظیمات فنی <small>اختیاری</small></summary><div className="admin-seo-advanced">
        <label>نشانی canonical<small>فقط وقتی همین محتوا در نشانی دیگری هم وجود دارد.</small><input name="canonical_url" dir="ltr" value={canonical} onChange={event=>setCanonical(event.target.value)} placeholder="خالی بگذارید تا خودکار تنظیم شود" /></label>
        <label>نمایه‌سازی محصول<select name="robots" value={robots} onChange={event=>setRobots(event.target.value)}>
          <option value="">پیش‌فرض فروشگاه</option><option value="index,follow">اجازهٔ نمایش در جست‌وجو</option>
          <option value="noindex,follow">حذف از نتایج جست‌وجو و نقشهٔ سایت</option>
          {seo.robots && !["index,follow","noindex,follow"].includes(seo.robots) && <option value={seo.robots}>{seo.robots}</option>}
        </select></label>
        <input type="hidden" name="og_image_url" value={shareImage}/><AdminImageField label="تصویر اشتراک‌گذاری" hint="در صورت انتخاب‌نکردن، تصویر اصلی محصول استفاده می‌شود." value={shareImage} endpoint="/admin/media" disabled={busy} onBusy={value=>{setBusy(value);onBusy(value)}} onChange={url=>{setShareImage(url);setDirty(true);onEdit()}}/>
      </div></details>
      <div className="admin-seo-submit"><span>{score===4?"سئوی این محصول آماده است.":"موارد پیشنهادی را کامل کنید؛ ذخیره در هر مرحله ممکن است."}</span><button disabled={busy}>{busy ? "در حال ذخیره…" : "ذخیره تنظیمات سئو"}</button></div>
    </form>
    <p role="status" aria-live="polite">{message}</p>
  </section>;
}
