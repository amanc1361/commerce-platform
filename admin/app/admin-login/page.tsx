import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginMethods } from "./login-methods";
import styles from "./login.module.css";
import Link from "next/link";
import { Box, ArrowLeft } from "lucide-react";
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
    <main id="main" className={`admin-login-page ${styles.page}`}>
      <div className={styles.frame}>
        <aside className={styles.photo} aria-label="فروشگاه">
          <div className={styles.brand}><Box size={22} aria-hidden="true"/>{profile?.name || "مدیریت فروشگاه"}</div>
          <Link href={process.env.ADMIN_STOREFRONT_URL || "/admin"} className={styles.storeLink}>بازگشت به فروشگاه <ArrowLeft size={16}/></Link>
        </aside>
        <section className={styles.panel} aria-labelledby="admin-login-title">
          <h1 id="admin-login-title">ورود به پنل مدیریت</h1>
          <Suspense fallback={<p role="status">در حال آماده‌سازی فرم ورود…</p>}>
            <LoginMethods destination={destination}/>
          </Suspense>
        </section>
      </div>
    </main>
  );
}
