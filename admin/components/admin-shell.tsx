"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Boxes, PackageSearch, ShoppingCart, Tags, Upload, RotateCcw, MessageSquareText, FileText, UsersRound, Menu, X, ArrowUpLeft, Settings2, History } from "lucide-react";
import { adminNavigation } from "@/lib/admin-navigation";
import { api, APIError, storefrontAuth } from "@/lib/api";
import { LogOut, ChevronLeft } from "lucide-react";

const PermissionContext = createContext<string[]>([]);
export function useAdminPermissions() { return useContext(PermissionContext); }

const required = {
  seo: ["catalog.read","content.read"],
  builder: ["content.read"],
  history: [], dashboard: ["analytics.read"], customers: ["customers.read"], orders: ["orders.read"],
  inventory: ["catalog.read"], products: ["catalog.read"], promotions: ["promotions.read"],
  returns: ["returns.read"], reviews: ["reviews.read"], content: ["content.read"],
  imports: ["imports.read"], access: ["users.read","roles.read"], settings: ["settings.read"],
  store: ["settings.read"], appearance: ["settings.write"],
} satisfies Record<keyof typeof adminNavigation,string[]>;

const icons = {
  seo: FileText,
  builder: Settings2,
  history: History, customers: UsersRound, dashboard: BarChart3, orders: ShoppingCart, products: PackageSearch, inventory: Boxes,
  promotions: Tags, returns: RotateCcw, reviews: MessageSquareText, content: FileText,
  access: UsersRound, imports: Upload, settings: Settings2, store: Settings2, appearance: Settings2,
} satisfies Record<keyof typeof adminNavigation, typeof Settings2>;

const navigation = (Object.keys(adminNavigation) as Array<keyof typeof adminNavigation>).map(key => ({
  ...adminNavigation[key], key, href: key === "dashboard" ? "/admin" : `/admin/${key}`, icon: icons[key],
}));

const groups = [
  { label: "عملیات فروش", keys: ["dashboard", "orders", "inventory", "returns","customers"] },
  { label: "کاتالوگ و محتوا", keys: ["products", "builder", "seo", "promotions", "reviews", "content", "imports"] },
  { label: "مدیریت و تنظیمات", keys: ["store", "appearance", "settings", "access", "history"] },
];

export function AdminShell({ children, storeName, storefrontHref, customerDestination }: {
  children: ReactNode;
  storeName: string;
  storefrontHref?: string;
  customerDestination: string;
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
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (error instanceof APIError && error.status === 401) {
        location.replace(`/admin-login?return=${encodeURIComponent(location.pathname)}`);
      } else if (error instanceof APIError && error.status === 403) {
        location.replace(customerDestination);
      } else {
        setPermissionState("error");
      }
    });
    return () => controller.abort();
  }, [customerDestination]);
  const hasAdminPage = navigation.some(item => item.key !== "history" && (item.key==="seo" ? required[item.key].some(code => permissions.includes(code)) : required[item.key].every(code => permissions.includes(code))));
  const available = navigation.filter(item => item.key === "history" ? hasAdminPage : (item.key==="seo" ? required[item.key].some(code => permissions.includes(code)) : required[item.key].every(code => permissions.includes(code))));
  const current = navigation.find((item) => item.href === pathname) ?? navigation.find(item => item.key === "dashboard")!;

  useEffect(() => {
    if (permissionState === "ready" && available.length === 0) {
      location.replace(customerDestination);
    }
  }, [permissionState, available.length, customerDestination]);

  if (permissionState === "error") {
    return <main id="main"><p role="alert">بررسی دسترسی انجام نشد. <button onClick={() => location.reload()}>تلاش دوباره</button></p></main>;
  }
  if (permissionState !== "ready" || available.length === 0) return null;

  async function logout() {
    setLeaving(true);
    setLogoutError("");
    try {
      await storefrontAuth.logout();
      sessionStorage.removeItem("commerce_access");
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
            {available.some(item => item.key === current.key) ? children :
             <div className="content-admin-card"><p>این بخش در دسترسی حساب شما نیست.</p>{available[0] && <Link href={available[0].href}>ورود به {available[0].label}</Link>}</div>}
          </PermissionContext.Provider></div>
        </main>
      </div>
    </div>
  );
}
