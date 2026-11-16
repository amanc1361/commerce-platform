"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Boxes, PackageSearch, ShoppingCart, Tags, Upload, RotateCcw, MessageSquareText, FileText, UsersRound, Menu, X, ArrowUpLeft, Settings2 } from "lucide-react";

const navigation = [
  { href: "/admin", label: "داشبورد", description: "نمای کلی فروشگاه", icon: BarChart3 },
  { href: "/admin/orders", label: "سفارش‌ها", description: "پیگیری و ارسال", icon: ShoppingCart },
  { href: "/admin/products", label: "محصولات", description: "کاتالوگ و قیمت", icon: PackageSearch },
  { href: "/admin/inventory", label: "موجودی", description: "انبار و گردش کالا", icon: Boxes },
  { href: "/admin/promotions", label: "تخفیف‌ها", description: "کمپین و کد تخفیف", icon: Tags },
  { href: "/admin/returns", label: "مرجوعی‌ها", description: "درخواست و بازپرداخت", icon: RotateCcw },
  { href: "/admin/reviews", label: "نقد و امتیاز", description: "بررسی نظرها", icon: MessageSquareText },
  { href: "/admin/content", label: "مدیریت محتوا", description: "صفحات و مجموعه‌ها", icon: FileText },
  { href: "/admin/access", label: "کاربران و دسترسی", description: "حساب‌ها و نقش‌ها", icon: UsersRound },
  { href: "/admin/imports", label: "ایمپورت داده", description: "ورود گروهی داده", icon: Upload },
  { href: "/admin/settings", label: "تنظیمات سرویس‌ها", description: "پرداخت و پیامک", icon: Settings2 },
];

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [pathname]);
  const current = navigation.find((item) => item.href === pathname) ?? navigation[0];

  return (
    <div className="admin-shell">
      {menuOpen && <button className="admin-backdrop" aria-label="بستن فهرست" onClick={() => setMenuOpen(false)} />}
      <aside className={menuOpen ? "admin-sidebar is-open" : "admin-sidebar"} aria-label="ناوبری مدیریت">
        <div className="admin-brand">
          <Link href="/admin" onClick={() => setMenuOpen(false)}><span className="admin-brand-mark" aria-hidden="true"><i /><i /><i /></span><span>دایسون‌کالا<small>پنل مدیریت</small></span></Link>
          <button className="admin-close" aria-label="بستن فهرست" onClick={() => setMenuOpen(false)}><X size={20} /></button>
        </div>
        <p className="admin-nav-label">فضای کار</p>
        <nav aria-label="بخش‌های پنل مدیریت">
          {navigation.map(({ href, label, icon: Icon }) => <Link key={href} href={href} className={pathname === href ? "active" : undefined} aria-current={pathname === href ? "page" : undefined} onClick={() => setMenuOpen(false)}><Icon size={18} aria-hidden="true" /><span>{label}</span></Link>)}
        </nav>
        <Link className="admin-store-link" href="/"><ArrowUpLeft size={17} aria-hidden="true" /> مشاهده فروشگاه</Link>
      </aside>
      <div className="admin-workspace">
        <header className="admin-topbar">
          <button className="admin-menu-button" aria-label="باز کردن فهرست مدیریت" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}><Menu size={21} /></button>
          <div className="admin-topbar-title"><span>مدیریت فروشگاه <b>/</b> {current.label}</span><small>دایسون‌کالا</small></div>
          <Link href="/account">حساب کاربری</Link>
        </header>
        <main id="main" className="admin-main">
          <div className="admin-page-heading"><div><p>مدیریت فروشگاه / {current.label}</p><h1>{current.label}</h1><span>{current.description}</span></div></div>
          <div className="admin-page-content">{children}</div>
        </main>
      </div>
    </div>
  );
}
