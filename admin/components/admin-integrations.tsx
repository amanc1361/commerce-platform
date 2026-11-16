"use client";

import { FormEvent, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { CheckCircle2, CreditCard, KeyRound, MessageSquareText, ShieldCheck } from "lucide-react";

type Integration = { kind: "sms" | "payment"; provider: string; enabled: boolean; config: Record<string, string>; secret_configured: boolean };

const empty: Record<Integration["kind"], Integration> = {
  sms: { kind: "sms", provider: "kavenegar", enabled: false, config: { template: "dysonkala-login", parameter: "Code" }, secret_configured: false },
  payment: { kind: "payment", provider: "zibal", enabled: false, config: {}, secret_configured: false },
};

export function AdminIntegrations() {
  const [settings, setSettings] = useState(empty);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<Integration["kind"]>();

  useEffect(() => { void api<Integration[]>("/admin/settings/integrations").then(items => setSettings(current => ({ ...current, ...Object.fromEntries(items.map(item => [item.kind, item])) }))).catch(error => setMessage(error instanceof Error ? error.message : "دریافت تنظیمات انجام نشد.")); }, []);

  function update(kind: Integration["kind"], patch: Partial<Integration>) { setSettings(current => ({ ...current, [kind]: { ...current[kind], ...patch } })); }
  function config(kind: Integration["kind"], key: string, value: string) { update(kind, { config: { ...settings[kind].config, [key]: value } }); }
  async function save(event: FormEvent<HTMLFormElement>, kind: Integration["kind"]) {
    event.preventDefault(); setBusy(kind); setMessage(""); const element = event.currentTarget;
    const form = new FormData(element); const secret = String(form.get("secret") || "").trim();
    try {
      const result = await api<Integration>(`/admin/settings/integrations/${kind}`, { method: "PUT", body: JSON.stringify({ provider: settings[kind].provider, enabled: settings[kind].enabled, config: settings[kind].config, secret }) });
      update(kind, result); element.reset(); setMessage(kind === "sms" ? "تنظیمات ارسال رمز یک‌بارمصرف ذخیره شد." : "تنظیمات درگاه پرداخت ذخیره شد.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "ذخیره تنظیمات انجام نشد."); } finally { setBusy(undefined); }
  }

  const sms = settings.sms, payment = settings.payment;
  return <section className="admin-integrations">
    <div className="admin-section-title"><div><span>اتصال سرویس‌ها</span><h2>پرداخت و پیامک</h2><p>درگاه فروشگاه و ارسال رمز ورود را بدون تغییر فایل‌های سرور مدیریت کنید.</p></div><ShieldCheck aria-hidden="true" /></div>
    <div className="integration-security"><KeyRound /><div><b>کلیدها محرمانه می‌مانند</b><p>مقدار کلید ذخیره‌شده نمایش داده نمی‌شود. برای حفظ کلید فعلی، فیلد کلید جدید را خالی بگذارید.</p></div></div>
    <p className="admin-message" role="status">{message}</p>
    <div className="integration-grid">
      <form onSubmit={event => void save(event, "sms")} className="integration-card">
        <header><span><MessageSquareText /></span><div><p>ورود کاربران</p><h3>سامانه پیامک و OTP</h3></div><label className="integration-switch"><input type="checkbox" checked={sms.enabled} onChange={event => update("sms", { enabled: event.target.checked })} /><i /><b>{sms.enabled ? "فعال" : "غیرفعال"}</b></label></header>
        <div className="integration-status"><span data-ready={sms.secret_configured}><CheckCircle2 />{sms.secret_configured ? "کلید سرویس ثبت شده" : "کلید سرویس ثبت نشده"}</span><small>رمز ورود ۶ رقمی از الگوی انتخابی ارسال می‌شود.</small></div>
        <label>ارائه‌دهنده<select value={sms.provider} onChange={event => update("sms", { provider: event.target.value })}><option value="kavenegar">کاوه‌نگار</option><option value="smsir">SMS.ir</option></select></label>
        {sms.provider === "kavenegar" ? <label>نام الگوی Verify Lookup<input dir="ltr" value={sms.config.template || ""} onChange={event => config("sms", "template", event.target.value)} placeholder="dysonkala-login" /></label> : <><label>شناسه قالب<input inputMode="numeric" dir="ltr" value={sms.config.template_id || ""} onChange={event => config("sms", "template_id", event.target.value)} placeholder="123456" /></label><label>نام پارامتر کد<input dir="ltr" value={sms.config.parameter || "Code"} onChange={event => config("sms", "parameter", event.target.value)} placeholder="Code" /></label></>}
        <label>کلید API جدید<small>{sms.secret_configured ? "فقط برای تعویض کلید وارد کنید." : "کلید API پنل پیامکی را وارد کنید."}</small><input name="secret" type="password" dir="ltr" autoComplete="new-password" placeholder={sms.secret_configured ? "••••••••••••••••" : "API key"} /></label>
        <footer><p>قبل از فعال‌سازی، قالب سرویس باید تأیید و نام پارامتر آن دقیق باشد.</p><button disabled={busy === "sms"}>{busy === "sms" ? "در حال ذخیره…" : "ذخیره تنظیمات پیامک"}</button></footer>
      </form>
      <form onSubmit={event => void save(event, "payment")} className="integration-card">
        <header><span><CreditCard /></span><div><p>تسویه سفارش</p><h3>درگاه پرداخت آنلاین</h3></div><label className="integration-switch"><input type="checkbox" checked={payment.enabled} onChange={event => update("payment", { enabled: event.target.checked })} /><i /><b>{payment.enabled ? "فعال" : "غیرفعال"}</b></label></header>
        <div className="integration-status"><span data-ready={payment.secret_configured}><CheckCircle2 />{payment.secret_configured ? "شناسه درگاه ثبت شده" : "شناسه درگاه ثبت نشده"}</span><small>مبلغ سفارش با واحد ریال برای درگاه ارسال می‌شود.</small></div>
        <label>درگاه<select value={payment.provider} onChange={event => update("payment", { provider: event.target.value })}><option value="zibal">زیبال</option></select></label>
        <label>Merchant جدید<small>{payment.secret_configured ? "برای حفظ Merchant فعلی این فیلد را خالی بگذارید." : "Merchant دریافتی از پنل زیبال را وارد کنید."}</small><input name="secret" type="password" dir="ltr" autoComplete="new-password" placeholder={payment.secret_configured ? "••••••••••••••••" : "Merchant"} /></label>
        <div className="integration-flow"><b>جریان پرداخت</b><ol><li>ساخت تراکنش امن</li><li>انتقال مشتری به درگاه</li><li>بازگشت و تأیید مبلغ سفارش</li></ol></div>
        <footer><p>در صورت غیرفعال‌بودن، سفارش آنلاین وارد مرحله پرداخت نمی‌شود.</p><button disabled={busy === "payment"}>{busy === "payment" ? "در حال ذخیره…" : "ذخیره تنظیمات درگاه"}</button></footer>
      </form>
    </div>
  </section>;
}
