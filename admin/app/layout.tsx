import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./commerce.css";
import "./admin-imports.css";
import "./admin-analytics.css";
import "./admin-layout.css";
import "./promotions.css";
import "./after-sales.css";
import "./reviews.css";
import "./catalog-experience.css";
import "./storefront-refinement.css";
import "./content-management.css";
import "./hero-management.css";
import "./category-admin.css";
import "./admin-brands.css";
import "./campaign-hero.css";
import "./wishlist.css";
import "./admin-integrations.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
  title: { default: "دایسون‌کالا | فروشگاه تخصصی لوازم خانگی", template: "%s | دایسون‌کالا" },
  description: "تجربه‌ای مطمئن و حرفه‌ای برای انتخاب و خرید لوازم خانگی در ایران.",
  openGraph: { locale: "fa_IR", type: "website", siteName: "دایسون‌کالا" },
};

export const viewport: Viewport = { themeColor: "#142139", colorScheme: "light" };
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fa-IR" dir="rtl">
      <body><a className="skip" href="#main">رفتن به محتوای اصلی</a>{children}</body>
    </html>
  );
}

