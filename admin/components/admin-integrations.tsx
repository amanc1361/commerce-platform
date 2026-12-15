"use client";

import Link from "next/link";
import {serviceAreas} from "@/lib/admin-navigation";
import {useGuardedNavigation,useNavigationGuard} from "./admin-navigation-guard";
import {AdminSettingsLastChange} from "./admin-settings-last-change";

import { useAdminPermissions } from "./admin-shell";
import { ExternalCatalogKey } from "./external-catalog-key";
import { BasalamWorkspace } from "./basalam-workspace";

import { FormEvent, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { CheckCircle2, CreditCard, KeyRound, Link2, MessageSquareText, RefreshCw, Store } from "lucide-react";

type Integration = { kind: "sms" | "payment" | "torob" | "basalam"; provider: string; enabled: boolean; config: Record<string, string>; secret_configured: boolean };
type BasalamStatus = { enabled:boolean; connected:boolean; reconnect_needed:boolean; vendor_id?:number; vendor_title?:string; vendor_identifier?:string; token_expires_at?:string; webhook_ready:boolean; webhook_registered:boolean; pending_jobs:number; failed_jobs:number; imported_parcels:number };

const empty: Record<Integration["kind"], Integration> = {
  sms: { kind: "sms", provider: "kavenegar", enabled: false, config: { template: "dysonkala-login", parameter: "Code" }, secret_configured: false },
  payment: { kind: "payment", provider: "zibal", enabled: false, config: {}, secret_configured: false },
  torob: { kind: "torob", provider: "torob", enabled: false, config: { product_api_enabled: "false", webhook_enabled: "false", shop_api_enabled: "false", order_tracking_enabled: "false", store_url: "", domain: "" }, secret_configured: false },
  basalam: { kind: "basalam", provider: "basalam", enabled: false, config: { client_id:"", redirect_uri:"", webhook_url:"", media_origin:"", scopes:"vendor.profile.read vendor.product.read vendor.product.write vendor.parcel.read vendor.parcel.write order-processing", product_sync_enabled:"true", order_sync_enabled:"true", webhook_enabled:"true", price_divisor:"1", preparation_days:"2", package_weight_grams:"500" }, secret_configured:false },
};

export function AdminIntegrations({initialArea}:{initialArea?:string}={}) {
  const active=initialArea&&Object.hasOwn(serviceAreas,initialArea)?initialArea:"payment";
  const guard=useGuardedNavigation();
  const [dirty,setDirty]=useState(false);
  const [loaded,setLoaded]=useState(false);
  const [loadError,setLoadError]=useState(false);
  const [retry,setRetry]=useState(0);
  const canWrite = useAdminPermissions().includes("settings.write")&&loaded;
  const [settings, setSettings] = useState(empty);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<Integration["kind"]>();
  const [basalamStatus,setBasalamStatus]=useState<BasalamStatus>();

  useNavigationGuard(dirty,!!busy);
  function loadBasalamStatus(){return api<BasalamStatus>("/admin/integrations/basalam/status").then(setBasalamStatus).catch(()=>setBasalamStatus(undefined));}
  useEffect(()=>{
    if(active==="mapping")return;
    const controller=new AbortController();
    setLoaded(false);setLoadError(false);setMessage("");
    void api<Integration[]>("/admin/settings/integrations",{signal:controller.signal}).then(items=>{
      if(controller.signal.aborted)return;
      setSettings(current=>({...current,...Object.fromEntries(items.map(item=>[item.kind,item]))}));
      setLoaded(true);
    }).catch(()=>{if(!controller.signal.aborted){setLoadError(true);setMessage("دریافت تنظیمات انجام نشد.")}});
    return ()=>controller.abort();
  },[active,retry]);
  useEffect(()=>{
    if(active!=="basalam")return;
    void loadBasalamStatus();
    const receive=(event:MessageEvent)=>{if(event.data?.source==="dysonkala-basalam-oauth"){void loadBasalamStatus();setMessage(event.data.ok?"اتصال باسلام با موفقیت برقرار شد.":"اتصال باسلام تکمیل نشد.")}};window.addEventListener("message",receive);return()=>window.removeEventListener("message",receive); }, [active]);

  function update(kind: Integration["kind"], patch: Partial<Integration>) { setSettings(current => ({ ...current, [kind]: { ...current[kind], ...patch } })); }
  function config(kind: Integration["kind"], key: string, value: string) { update(kind, { config: { ...settings[kind].config, [key]: value } }); }
  async function save(event: FormEvent<HTMLFormElement>, kind: Integration["kind"]) {
    event.preventDefault(); if (!canWrite||busy) return; setBusy(kind); setMessage(""); const element = event.currentTarget;
    const form = new FormData(element);
    const webhookToken = String(form.get("webhook_token") || "").trim();
    const shopAPIToken = String(form.get("shop_api_token") || "").trim();
    const clientSecret=String(form.get("client_secret")||"").trim();
    const secret = kind === "torob"
      ? (webhookToken || shopAPIToken ? JSON.stringify({ webhook_token: webhookToken, shop_api_token: shopAPIToken }) : "")
      : kind === "basalam" ? (clientSecret?JSON.stringify({client_secret:clientSecret}):"")
      : String(form.get("secret") || "").trim();
    try {
      const result = await api<Integration>(`/admin/settings/integrations/${kind}`, { method: "PUT", body: JSON.stringify({ provider: kind === "payment" ? String(form.get("provider")) : settings[kind].provider, enabled: settings[kind].enabled, config: settings[kind].config, secret }) });
      update(kind, result); setDirty(false); element.reset(); setMessage(kind === "sms" ? "تنظیمات ارسال رمز یک‌بارمصرف ذخیره شد." : kind === "payment" ? "تنظیمات درگاه پرداخت ذخیره شد." : kind === "torob" ? "تنظیمات اتصال ترب ذخیره شد." : "تنظیمات اتصال باسلام ذخیره شد."); if(kind==="basalam")void loadBasalamStatus();
    } catch (error) { setMessage(error instanceof Error ? error.message : "ذخیره تنظیمات انجام نشد."); } finally { setBusy(undefined); }
  }

  async function basalamAction(action:"connect"|"sync"|"webhook") { if(!canWrite)return; const popup=action==="connect"?window.open("about:blank","basalam-oauth","popup,width=720,height=760"):null;setBusy("basalam");setMessage("");try{if(action==="connect"){const result=await api<{authorization_url:string}>("/admin/integrations/basalam/oauth/start",{method:"POST"});if(popup)popup.location.href=result.authorization_url;else location.href=result.authorization_url;setMessage("پس از تأیید دسترسی در باسلام، وضعیت اتصال را به‌روزرسانی کنید.");}else if(action==="sync"){const result=await api<{queued:number}>("/admin/integrations/basalam/sync",{method:"POST",body:"{}"});setMessage(`${result.queued.toLocaleString("fa-IR")} محصول در صف همگام‌سازی باسلام قرار گرفت.`);}else{await api("/admin/integrations/basalam/webhook/register",{method:"POST"});setMessage("Webhook باسلام ثبت شد.");}await loadBasalamStatus();}catch(error){popup?.close();setMessage(error instanceof Error?error.message:"انجام عملیات باسلام ممکن نشد.");}finally{setBusy(undefined)}}

  const sms = settings.sms, payment = settings.payment, torob = settings.torob, basalam=settings.basalam;
  return <section className="admin-integrations"><AdminSettingsLastChange section="services"/>
    <nav className="work-tabs" aria-label="تنظیمات سرویس‌ها">
      {Object.entries(serviceAreas).map(([key,title])=><Link key={key} href={"/admin/settings?area="+key}
        aria-current={key===active?"page":undefined} prefetch={false} onNavigate={guard}>{title}</Link>)}
    </nav>
    {active!=="mapping"&&<p className="work-tip"><KeyRound size={16}/>برای حفظ کلید فعلی، فیلد کلید جدید را خالی بگذارید.</p>}
    <p className="admin-message" role={loadError?"alert":"status"}>{message}{loadError&&<button type="button" onClick={()=>setRetry(n=>n+1)}>تلاش دوباره</button>}</p>
    {!loaded&&active!=="mapping"&&!message&&<p role="status">دریافت تنظیمات…</p>}
    {loaded&&<div className="integration-grid">
      {active==="sms"&&<form onChange={()=>setDirty(true)} onSubmit={event => void save(event, "sms")} className="integration-card"><fieldset className="service-fields" disabled={!!busy}>
        <header><span><MessageSquareText /></span><div><p>ورود کاربران</p><h3>پیامک ورود کاربران</h3></div><label className="integration-switch"><input disabled={!canWrite} type="checkbox" checked={sms.enabled} onChange={event => update("sms", { enabled: event.target.checked })} /><i /><b>{sms.enabled ? "فعال" : "غیرفعال"}</b></label></header>
        <div className="integration-status"><span data-ready={sms.secret_configured}><CheckCircle2 />{sms.secret_configured ? "کلید سرویس ثبت شده" : "کلید سرویس ثبت نشده"}</span><small>رمز ورود ۶ رقمی از الگوی انتخابی ارسال می‌شود.</small></div>
        <label>ارائه‌دهنده<select disabled={!canWrite} value={sms.provider} onChange={event => update("sms", { provider: event.target.value })}><option value="kavenegar">کاوه‌نگار</option><option value="smsir">SMS.ir</option></select></label>
        {sms.provider === "kavenegar" ? <label>نام الگوی Verify Lookup<input readOnly={!canWrite} dir="ltr" value={sms.config.template || ""} onChange={event => config("sms", "template", event.target.value)} placeholder="dysonkala-login" /></label> : <><label>شناسه قالب<input readOnly={!canWrite} inputMode="numeric" dir="ltr" value={sms.config.template_id || ""} onChange={event => config("sms", "template_id", event.target.value)} placeholder="123456" /></label><label>نام پارامتر کد<input readOnly={!canWrite} dir="ltr" value={sms.config.parameter || "Code"} onChange={event => config("sms", "parameter", event.target.value)} placeholder="Code" /></label></>}
        <label>قالب اختیاری پیامک موجودی<small>{sms.provider==="smsir"?"شناسه قالب با پارامتر SKU":"نام قالب اطلاع از موجودی با پارامتر token برای کد کالا"}</small><input dir="ltr" readOnly={!canWrite} value={sms.config["stock_template_"+sms.provider]||""} onChange={e=>config("sms","stock_template_"+sms.provider,e.target.value.trim())}/></label>
        <label>کلید API جدید<small>{sms.secret_configured ? "فقط برای تعویض کلید وارد کنید." : "کلید API پنل پیامکی را وارد کنید."}</small><input disabled={!canWrite} name="secret" type="password" dir="ltr" autoComplete="new-password" placeholder={sms.secret_configured ? "••••••••••••••••" : "API key"} /></label>
        <footer><p>قبل از فعال‌سازی، قالب سرویس باید تأیید و نام پارامتر آن دقیق باشد.</p><button disabled={!canWrite || busy === "sms"}>{busy === "sms" ? "در حال ذخیره…" : "ذخیره تنظیمات پیامک"}</button></footer>
      </fieldset></form>}
      {active==="payment"&&<form onChange={()=>setDirty(true)} onSubmit={event => void save(event, "payment")} className="integration-card"><fieldset className="service-fields" disabled={!!busy}>
        <header><span><CreditCard /></span><div><p>تسویه سفارش</p><h3>درگاه پرداخت آنلاین</h3></div><label className="integration-switch"><input disabled={!canWrite} type="checkbox" checked={payment.enabled} onChange={event => update("payment", { enabled: event.target.checked })} /><i /><b>{payment.enabled ? "فعال" : "غیرفعال"}</b></label></header>
        <div className="integration-status"><span data-ready={payment.secret_configured}><CheckCircle2 />{payment.secret_configured ? "شناسه درگاه ثبت شده" : "شناسه درگاه ثبت نشده"}</span><small>مبلغ سفارش با واحد ریال برای درگاه ارسال می‌شود.</small></div>
        <label>درگاه<select name="provider" disabled={!canWrite} value="zibal"><option value="zibal">زیبال</option></select></label>
        <label>Merchant جدید<small>{payment.secret_configured ? "برای حفظ Merchant فعلی این فیلد را خالی بگذارید." : "Merchant دریافتی از پنل زیبال را وارد کنید."}</small><input disabled={!canWrite} name="secret" type="password" dir="ltr" autoComplete="new-password" placeholder={payment.secret_configured ? "••••••••••••••••" : "Merchant"} /></label>
        <div className="integration-flow"><b>جریان پرداخت</b><ol><li>ساخت تراکنش امن</li><li>انتقال مشتری به درگاه</li><li>بازگشت و تأیید مبلغ سفارش</li></ol></div>
        <footer><p>در صورت غیرفعال‌بودن، سفارش آنلاین وارد مرحله پرداخت نمی‌شود.</p><button disabled={!canWrite || busy === "payment"}>{busy === "payment" ? "در حال ذخیره…" : "ذخیره تنظیمات درگاه"}</button></footer>
      </fieldset></form>}
      {active==="torob"&&<form onChange={()=>setDirty(true)} onSubmit={event => void save(event, "torob")} className="integration-card integration-card-wide"><fieldset className="service-fields" disabled={!!busy}>
        <header><span><Link2 /></span><div><p>کانال فروش و همگام‌سازی</p><h3>اتصال رسمی ترب</h3></div><label className="integration-switch"><input disabled={!canWrite} type="checkbox" checked={torob.enabled} onChange={event => update("torob", { enabled: event.target.checked })} /><i /><b>{torob.enabled ? "فعال" : "غیرفعال"}</b></label></header>
        <div className="integration-status"><span data-ready={torob.secret_configured}><CheckCircle2 />{torob.secret_configured ? "کلیدهای محرمانه ثبت شده‌اند" : "کلید خروجی هنوز ثبت نشده"}</span><small>Product API و رهگیری سفارش بدون کلید خروجی کار می‌کنند؛ Webhook و Shop API کلید جدا دارند.</small></div>
        <div className="integration-fields-grid">
          <label>نشانی کامل فروشگاه<input required={torob.enabled} readOnly={!canWrite} dir="ltr" value={torob.config.store_url || ""} onChange={event => config("torob", "store_url", event.target.value.trim())} placeholder="https://shop.example.com" /></label>
          <label>دامنه ثبت‌شده در ترب<input readOnly={!canWrite} dir="ltr" value={torob.config.domain || ""} onChange={event => config("torob", "domain", event.target.value.trim())} placeholder="shop.example.com" /></label>
        </div>
        <div className="integration-options">
          {[["product_api_enabled", "Product API v3"], ["webhook_enabled", "Webhook سریع محصولات"], ["shop_api_enabled", "Shop API پنل ترب"], ["order_tracking_enabled", "رهگیری سفارش‌های ترب"]].map(([key, title]) => <label key={key}><input disabled={!canWrite} type="checkbox" checked={torob.config[key] === "true"} onChange={event => config("torob", key, String(event.target.checked))} /><span>{title}</span></label>)}
        </div>
        <div className="integration-fields-grid">
          <label>توکن Webhook جدید<small>از پشتیبانی ترب دریافت می‌شود؛ برای حفظ مقدار فعلی خالی بگذارید.</small><input disabled={!canWrite} name="webhook_token" type="password" dir="ltr" autoComplete="new-password" placeholder="Webhook Bearer token" /></label>
          <label>توکن Shop API جدید<small>در صفحه API access پنل ترب ساخته می‌شود و فقط یک بار نمایش داده می‌شود.</small><input disabled={!canWrite} name="shop_api_token" type="password" dir="ltr" autoComplete="new-password" placeholder="Shop API Bearer token" /></label>
        </div>
        <div className="integration-flow"><b>آدرس‌هایی که باید به ترب بدهید</b><ol><li dir="ltr">/torob_api/v3/products</li><li dir="ltr">/torob/v1/orders</li><li>Webhook تغییرات محصول به‌صورت صف و دسته‌های حداکثر ۱۰۰تایی ارسال می‌شود.</li></ol></div>
        <footer><p>قیمت داخلی ریال است و در مرز ترب به تومان تبدیل می‌شود. رهگیری سفارش فقط برای سفارش‌های دارای torob_clid فعال است.</p><button disabled={!canWrite || busy === "torob"}>{busy === "torob" ? "در حال ذخیره…" : "ذخیره تنظیمات ترب"}</button></footer>
      </fieldset></form>}
      {active==="basalam"&&<form onChange={()=>setDirty(true)} onSubmit={event=>void save(event,"basalam")} className="integration-card integration-card-wide basalam-card"><fieldset className="service-fields" disabled={!!busy}>
        <header><span><Store /></span><div><p>بازارگاه و کانال فروش</p><h3>اتصال رسمی باسلام</h3></div><label className="integration-switch"><input disabled={!canWrite} type="checkbox" checked={basalam.enabled} onChange={event=>update("basalam",{enabled:event.target.checked})}/><i/><b>{basalam.enabled?"فعال":"غیرفعال"}</b></label></header>
        <div className="integration-status"><span data-ready={Boolean(basalamStatus?.connected)}><CheckCircle2 />{basalamStatus?.connected?`متصل به ${basalamStatus.vendor_title||"غرفه باسلام"}`:"اتصال OAuth برقرار نشده"}</span><small>{basalamStatus?.reconnect_needed?"توکن منقضی شده یا به‌زودی منقضی می‌شود؛ اتصال را تجدید کنید.":basalamStatus?.vendor_identifier?`شناسه غرفه: ${basalamStatus.vendor_identifier}`:"Client را ذخیره و اتصال را تأیید کنید."}</small></div>
        <div className="integration-fields-grid">
          <label>Client ID<input required={basalam.enabled} readOnly={!canWrite} dir="ltr" value={basalam.config.client_id||""} onChange={event=>config("basalam","client_id",event.target.value.trim())} placeholder="Basalam Client ID"/></label>
          <label>Client Secret جدید<small>{basalam.secret_configured?"برای حفظ مقدار فعلی خالی بگذارید.":"از پنل توسعه‌دهندگان باسلام دریافت می‌شود."}</small><input disabled={!canWrite} name="client_secret" type="password" dir="ltr" autoComplete="new-password" placeholder={basalam.secret_configured?"••••••••••••••••":"Client Secret"}/></label>
          <label>OAuth Callback URL<input required={basalam.enabled} readOnly={!canWrite} dir="ltr" value={basalam.config.redirect_uri||""} onChange={event=>config("basalam","redirect_uri",event.target.value.trim())} placeholder="https://example.com/api/v1/integrations/basalam/callback"/></label>
          <label>Webhook URL<input required={basalam.enabled&&basalam.config.webhook_enabled==="true"} readOnly={!canWrite} dir="ltr" value={basalam.config.webhook_url||""} onChange={event=>config("basalam","webhook_url",event.target.value.trim())} placeholder="https://example.com/api/v1/integrations/basalam/webhook"/></label>
          <label>مبدأ عمومی تصاویر<input required={basalam.enabled} readOnly={!canWrite} dir="ltr" value={basalam.config.media_origin||""} onChange={event=>config("basalam","media_origin",event.target.value.trim())} placeholder="https://api.example.com"/><small>نشانی‌های نسبی رسانه فقط از همین مبدأ خوانده می‌شوند.</small></label>
        </div>
        <div className="integration-options">
          {[["product_sync_enabled","محصول، قیمت و موجودی"],["order_sync_enabled","سفارش‌ها و مرسوله‌ها"],["webhook_enabled","Webhook رخدادها"]].map(([key,title])=><label key={key}><input disabled={!canWrite} type="checkbox" checked={basalam.config[key]==="true"} onChange={event=>config("basalam",key,String(event.target.checked))}/><span>{title}</span></label>)}
        </div>
        <div className="integration-fields-grid integration-fields-grid-3">
          <label>تقسیم‌کننده قیمت<input inputMode="numeric" readOnly={!canWrite} dir="ltr" value={basalam.config.price_divisor||"1"} onChange={event=>config("basalam","price_divisor",event.target.value)}/></label>
          <label>زمان آماده‌سازی پیش‌فرض<input inputMode="numeric" readOnly={!canWrite} dir="ltr" value={basalam.config.preparation_days||"2"} onChange={event=>config("basalam","preparation_days",event.target.value)}/></label>
          <label>وزن بسته پیش‌فرض (گرم)<input inputMode="numeric" readOnly={!canWrite} dir="ltr" value={basalam.config.package_weight_grams||"500"} onChange={event=>config("basalam","package_weight_grams",event.target.value)}/></label>
        </div>
        <div className="basalam-metrics"><span><small>در صف</small><b>{(basalamStatus?.pending_jobs||0).toLocaleString("fa-IR")}</b></span><span data-warning={(basalamStatus?.failed_jobs||0)>0}><small>ناموفق</small><b>{(basalamStatus?.failed_jobs||0).toLocaleString("fa-IR")}</b></span><span><small>مرسوله واردشده</small><b>{(basalamStatus?.imported_parcels||0).toLocaleString("fa-IR")}</b></span></div>
        <div className="basalam-actions"><button type="button" disabled={!canWrite||busy==="basalam"} onClick={()=>void basalamAction("connect")}><Link2/>اتصال به باسلام</button><button type="button" disabled={!canWrite||!basalamStatus?.connected||busy==="basalam"} onClick={()=>void basalamAction("webhook")}><CheckCircle2/>ثبت Webhook</button><button type="button" disabled={!canWrite||!basalamStatus?.connected||busy==="basalam"} onClick={()=>void basalamAction("sync")}><RefreshCw/>همگام‌سازی کامل</button><button type="button" className="secondary" disabled={busy==="basalam"} onClick={()=>void loadBasalamStatus()}><RefreshCw/>به‌روزرسانی وضعیت</button></div>
        <footer><p>فروشگاه منبع اصلی محصول، قیمت و موجودی است؛ سفارش و مرسوله از باسلام دریافت می‌شود.</p><button disabled={!canWrite||busy==="basalam"}>{busy==="basalam"?"در حال انجام…":"ذخیره تنظیمات باسلام"}</button></footer>
      </fieldset></form>}
    </div>}
    {loaded&&active==="basalam"&&<BasalamWorkspace enabled={basalam.enabled}/>}
    {active==="mapping"&&<ExternalCatalogKey />}
  </section>;
}
