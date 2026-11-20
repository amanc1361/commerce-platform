import type { Metadata } from "next";
import { Suspense } from "react";
import { OTPForm } from "@/components/otp-form";
import { Box, ShieldCheck } from "lucide-react";
import { getStoreProfile } from "@/lib/store-profile";

export const metadata: Metadata = {
  title: "ورود به پنل مدیریت",
  robots: { index: false, follow: false },
};

export default async function AdminLoginPage({ searchParams }: {
  searchParams: Promise<{ return?: string | string[] }>;
}) {
  const target = (await searchParams).return;
  const profile = await getStoreProfile();
  const destination = typeof target === "string" && /^\/admin(?:\/[a-z0-9-]+)?$/.test(target)
    ? target
    : "/admin";

  return (
    <main id="main" className="admin-login-page">
      <section className="admin-login-brand" aria-label="فروشگاه">
        <div className="admin-login-identity">
          <span className="admin-login-mark"><Box size={24} aria-hidden="true"/></span>
          <strong>{profile?.name || "مدیریت فروشگاه"}</strong>
        </div>
        <div className="admin-login-art" aria-hidden="true"><i/><i/><i/><i/></div>
        <div className="admin-login-caption">فضای مدیریت فروشگاه</div>
      </section>
      <section className="admin-login-workspace" aria-labelledby="admin-login-title">
        <div className="admin-login-card">
          <span className="admin-login-card-icon"><ShieldCheck size={23} aria-hidden="true"/></span>
          <h1 id="admin-login-title">ورود به پنل مدیریت</h1>
          <p>کد یک‌بارمصرف به شماره موبایل حساب مدیریتی ارسال می‌شود.</p>
          <Suspense fallback={<p role="status">در حال آماده‌سازی فرم ورود…</p>}>
            <OTPForm redirectTo={destination}/>
          </Suspense>
        </div>
      </section>
    </main>
  );
}
