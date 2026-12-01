"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { toLatinDigits } from "@/lib/format";
import { storefrontAuth } from "@/lib/api";

function localReturn(value: string | null) {
  if (!value?.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u0020]/.test(value)) return null;
  return new URL(value, location.origin).origin === location.origin ? value : null;
}

export function OTPForm({ onLogin, redirectTo }: { onLogin?: () => void; redirectTo?: string }) {
  const search = useSearchParams();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(0);
  const remaining = Math.max(0, Math.ceil((resendAt - now) / 1000));

  useEffect(() => {
    if (!resendAt) return;
    const timer = window.setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= resendAt) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendAt]);

  async function request() {
    setBusy(true);
    setError(false);
    setMessage("");
    try {
      const challenge = await storefrontAuth.requestOTP(toLatinDigits(phone));
      const time = Date.now();
      setNow(time);
      setResendAt(time + (challenge.resend_after ?? 60) * 1000);
      setCode("");
      setStep("code");
      setMessage(challenge.development_code ? `کد محیط توسعه: ${challenge.development_code}` : "کد ورود برای شما ارسال شد.");
    } catch (cause) {
      setError(true);
      setMessage(cause instanceof Error ? cause.message : "ارسال کد انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (step === "phone") {
      await request();
      return;
    }
    setBusy(true);
    setError(false);
    setMessage("");
    try {
      const session = await storefrontAuth.verifyOTP(toLatinDigits(phone), toLatinDigits(code));
      sessionStorage.setItem("commerce_customer_access", session.access_token);
      const target = localReturn(redirectTo ?? search.get("return"));
      if(session.guest_cart_merged && (!target || ["/cart","/checkout"].includes(target)) && !redirectTo) location.href="/cart?merged=1";
      else if (target) location.href = target;
      else if (onLogin) onLogin();
      else location.reload();
    } catch (cause) {
      setError(true);
      setMessage(cause instanceof Error ? cause.message : "ورود انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="otp-card" onSubmit={submit} aria-busy={busy}>
    {step === "phone" ? <>
      <label htmlFor="phone">شماره موبایل</label>
      <input id="phone" type="tel" dir="ltr" autoComplete="tel" placeholder="09123456789"
        value={phone} required disabled={busy} onChange={event => setPhone(event.target.value)}/>
    </> : <>
      <div className="otp-destination">
        <bdi dir="ltr">{phone}</bdi>
        <button type="button" className="back-link" disabled={busy} onClick={() => {
          setCode(""); setMessage(""); setError(false); setStep("phone");
        }}><ArrowRight size={14} aria-hidden="true"/> اصلاح شماره</button>
      </div>
      <label htmlFor="code">کد شش‌رقمی</label>
      <input key="verification" id="code" className="otp-code-input" inputMode="numeric" autoComplete="one-time-code"
        dir="ltr" maxLength={6} minLength={6} required disabled={busy} autoFocus
        placeholder="• • • • • •" value={code}
        onChange={event => setCode(toLatinDigits(event.target.value).replace(/\D/g, ""))}/>
    </>}
    <button className="otp-submit" type="submit" disabled={busy || (step === "code" && code.length !== 6)}>
      {busy ? "در حال انجام…" : step === "phone" ? "دریافت کد ورود" : "تأیید و ورود"}
      {!busy && <ArrowLeft size={17} aria-hidden="true"/>}
    </button>
    {step === "code" && <button className="back-link otp-resend" type="button" disabled={busy || remaining > 0} onClick={() => void request()}>
      {remaining > 0 ? `ارسال مجدد تا ${remaining.toLocaleString("fa-IR")} ثانیه` : "ارسال دوباره کد"}
    </button>}
    <p className="otp-feedback" data-error={error || undefined} role="status">{message}</p>
  </form>;
}
