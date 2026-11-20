"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Boxes, PackageSearch, ShoppingCart, Tags, Upload, RotateCcw, MessageSquareText, FileText, UsersRound, Menu, X, ArrowUpLeft, Settings2 } from "lucide-react";
import { adminNavigation } from "@/lib/admin-navigation";
import { api, storefrontAuth } from "@/lib/api";
import { LogOut, ChevronLeft } from "lucide-react";

const PermissionContext = createContext<string[]>([]);
export function useAdminPermissions() { return useContext(PermissionContext); }

const required = {
  dashboard: ["analytics.read"], customers: ["customers.read"], orders: ["orders.read"],
  inventory: ["catalog.read"], products: ["catalog.read"], promotions: ["promotions.read"],
  returns: ["returns.read"], reviews: ["reviews.read"], content: ["content.read"],
  imports: ["imports.read"], access: ["users.read","roles.read"], settings: ["settings.read"],
  store: ["settings.read"], appearance: ["settings.write"],
} satisfies Record<keyof typeof adminNavigation,string[]>;

const icons = {
  customers: UsersRound, dashboard: BarChart3, orders: ShoppingCart, products: PackageSearch, inventory: Boxes,
  promotions: Tags, returns: RotateCcw, reviews: MessageSquareText, content: FileText,
  access: UsersRound, imports: Upload, settings: Settings2, store: Settings2, appearance: Settings2,
} satisfies Record<keyof typeof adminNavigation, typeof Settings2>;

const navigation = (Object.keys(adminNavigation) as Array<keyof typeof adminNavigation>).map(key => ({
  ...adminNavigation[key], key, href: key === "dashboard" ? "/admin" : `/admin/${key}`, icon: icons[key],
}));

const groups = [
  { label: "عملیات فروش", keys: ["dashboard", "orders", "inventory", "returns","customers"] },
  { label: "کاتالوگ و محتوا", keys: ["products", "promotions", "reviews", "content", "imports"] },
  { label: "مدیریت و تنظیمات", keys: ["store", "appearance", "settings", "access"] },
];

export function AdminShell({ children, storeName, storefrontHref }: {
  children: ReactNode;
  storeName: string;
  storefrontHref?: string;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  useEffect(() => setMenuOpen(false), [pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [menuOpen]);
  const [permissions,setPermissions] = useState<string[]>([]);
  const [permissionState,setPermissionState] = useState("loading");
  useEffect(() => {
    const controller = new AbortController();
    api<string[]>("/admin/permissions",{signal:controller.signal}).then(items => {
      if (!controller.signal.aborted) { setPermissions(items ?? []); setPermissionState("ready"); }
    }).catch(() => { if (!controller.signal.aborted) setPermissionState("error"); });
    return () => controller.abort();
  }, []);
  const available = navigation.filter(item => required[item.key].every(code => permissions.includes(code)));
  const current = navigation.find((item) => item.href === pathname) ?? navigation[0];

  async function logout() {
    setLeaving(true);
    setLogoutError("");
    try {
      await storefrontAuth.logout();
      sessionStorage.removeItem("dysonkala_access");
      location.replace("/admin-login");
    } catch {
      setLeaving(false);
      setLogoutError("خروج انجام نشد. دوباره تلاش کنید.");
    }
  }

  return (
    <div className="admin-shell">
      {menuOpen && <button className="admin-backdrop" aria-label="بستن فهرست" onClick={() => setMenuOpen(false)} />}
      <aside id="admin-sidebar" className={menuOpen ? "admin-sidebar is-open" : "admin-sidebar"} aria-label="ناوبری مدیریت">
        <div className="admin-brand">
          <Link href="/admin" onClick={() => setMenuOpen(false)}><span className="admin-brand-mark" aria-hidden="true"><i /><i /><i /></span><span>{storeName}<small>پنل مدیریت</small></span></Link>
          <button className="admin-close" aria-label="بستن فهرست" onClick={() => setMenuOpen(false)}><X size={20} /></button>
        </div>
        <nav aria-label="بخش‌های پنل مدیریت">
          {groups.filter(group => available.some(item => group.keys.includes(item.key))).map(group => <div className="admin-nav-group" key={group.label}>
            <p>{group.label}</p>
            {available.filter(item => group.keys.includes(item.key)).map(({ href, label, icon: Icon }) =>
              <Link key={href} href={href} className={pathname === href ? "active" : undefined}
                aria-current={pathname === href ? "page" : undefined} onClick={() => setMenuOpen(false)}>
                <Icon size={17} aria-hidden="true"/><span>{label}</span>
              </Link>)}
          </div>)}
        </nav>
        {storefrontHref && <Link className="admin-store-link" href={storefrontHref}><ArrowUpLeft size={17} aria-hidden="true" /> مشاهده فروشگاه</Link>}
      </aside>
      <div className="admin-workspace">
        <header className="admin-topbar">
          <button className="admin-menu-button" aria-label="باز کردن فهرست مدیریت" aria-controls="admin-sidebar" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}><Menu size={21} /></button>
          <div className="admin-topbar-title"><span>{storeName}<ChevronLeft size={14} aria-hidden="true"/>{current.label}</span><small>{current.description}</small></div>
          <button className="admin-logout" type="button" disabled={leaving} onClick={() => void logout()}><LogOut size={16} aria-hidden="true"/>{leaving ? "در حال خروج…" : "خروج"}</button>
        </header>
        <main id="main" className="admin-main">
          {logoutError && <p role="alert">{logoutError}</p>}
          {pathname !== "/admin" && pathname !== "/admin/products" &&
            <div className="admin-page-heading"><div><h1>{current.label}</h1><span>{current.description}</span></div></div>}
          <div className="admin-page-content"><PermissionContext.Provider value={permissions}>
            {permissionState === "loading" ? <p role="status">در حال دریافت فضای کاری…</p> :
             permissionState === "error" ? <p role="alert">مجوزها دریافت نشد. <button onClick={() => location.reload()}>تلاش دوباره</button></p> :
             available.some(item => item.key === current.key) ? children :
             <div className="content-admin-card"><p>این بخش در دسترسی حساب شما نیست.</p>{available[0] && <Link href={available[0].href}>ورود به {available[0].label}</Link>}</div>}
          </PermissionContext.Provider></div>
        </main>
      </div>
    </div>
  );
}
