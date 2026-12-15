"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { BarChart3, Boxes, PackageSearch, ShoppingCart, Tags, Upload, RotateCcw, MessageSquareText, FileText, UsersRound, Menu, X, ArrowUpLeft, Settings2, History } from "lucide-react";
import {NavigationGuards,mayLeave,useHistoryGuard} from "./admin-navigation-guard";
import { adminNavigation, adminReturnPath, groups, allowedSections, type AdminKey } from "@/lib/admin-navigation";
import { api, APIError, storefrontAuth } from "@/lib/api";
import {AdminDraftProvider} from "./admin-draft-recovery";
import {AdminTaskSearch} from "./admin-task-search";
import { LogOut, ChevronLeft, PanelsTopLeft, Truck, ShieldCheck, ScanSearch, Store } from "lucide-react";

const StorefrontContext=createContext<string|undefined>(undefined);
export function useAdminStorefront(){return useContext(StorefrontContext)}

const PermissionContext = createContext<string[]>([]);
export function useAdminPermissions() { return useContext(PermissionContext); }

const icons = {
  seo: ScanSearch,
  "theme-content": PanelsTopLeft,
  history: History, customers: UsersRound, dashboard: BarChart3, orders: ShoppingCart, products: PackageSearch, inventory: Boxes,
  promotions: Tags, returns: RotateCcw, reviews: MessageSquareText, content: FileText,
  access: ShieldCheck, imports: Upload, settings: Settings2, store: Truck,
} satisfies Record<keyof typeof adminNavigation, typeof Settings2>;

const navigation = (Object.keys(adminNavigation) as AdminKey[]).map(key => ({
  ...adminNavigation[key], key, href: key === "dashboard" ? "/admin" : `/admin/${key}`, icon: icons[key],
}));

export function AdminShell({ children, storeName, storefrontHref, customerDestination }: {
  children: ReactNode;
  storeName: string;
  storefrontHref?: string;
  customerDestination: string;
}) {
  const pathname = usePathname();
  const [guards]=useState(()=>new Map<symbol,{dirty:boolean;busy:boolean}>());
  useHistoryGuard(guards);
  function guard(event:{preventDefault:()=>void}){
    if(!mayLeave(guards)){event.preventDefault();return false}
    setMenuOpen(false);
    return true;
  }
  useEffect(()=>{
    function warn(event:BeforeUnloadEvent){
      if(guards.size){event.preventDefault();event.returnValue=""}
    }
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[guards]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  useEffect(() => setMenuOpen(false), [pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const button=document.querySelector<HTMLButtonElement>(".admin-menu-button");
    document.querySelector<HTMLButtonElement>(".admin-close")?.focus();
    const media=matchMedia("(min-width:901px)");
    const reset=()=>{if(media.matches)setMenuOpen(false)};
    media.addEventListener("change",reset);
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      media.removeEventListener("change",reset);
      window.removeEventListener("keydown",closeOnEscape);
      button?.focus({preventScroll:true});
    };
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
        location.replace(`/admin-login?return=${encodeURIComponent(adminReturnPath(location.pathname+location.search))}`);
      } else if (error instanceof APIError && error.status === 403) {
        location.replace(customerDestination);
      } else {
        setPermissionState("error");
      }
    });
    return () => controller.abort();
  }, [customerDestination]);
  const router=useRouter();
  const permitted=allowedSections(permissions);
  const available=permitted.map(key=>navigation.find(item=>item.key===key)!);
  const first=available[0]?.href;
  const redirectHome=pathname==="/admin" && !!first && first!=="/admin";
  useEffect(()=>{
    if(redirectHome && first)router.replace(first);
  },[redirectHome,first,router]);
  const area=useSearchParams().get("area");
  const storeEditor=pathname==="/admin/store" && ["images","menu","announcement"].includes(area||"") && permissions.includes("content.read");
  const activeHref = pathname === "/admin/content" || storeEditor ? "/admin/theme-content" : pathname;
  const route = navigation.find((item) => item.href === pathname) ?? navigation.find(item => item.key === "dashboard")!;

  const current=storeEditor?adminNavigation["theme-content"]:route;
  const groupTitle=groups.find(group=>group.keys.includes(activeHref==="/admin/theme-content"?"theme-content":route.key))?.label;
  useEffect(() => {
    if (permissionState === "ready" && available.length === 0) {
      location.replace(customerDestination);
    }
  }, [permissionState, available.length, customerDestination]);

  if (permissionState === "error") {
    return <main id="main"><p role="alert">بررسی دسترسی انجام نشد. <button onClick={() => location.reload()}>تلاش دوباره</button></p></main>;
  }
  if (permissionState !== "ready" || available.length === 0 || redirectHome)
    return <main id="main" role="status">در حال باز کردن پنل مدیریت…</main>;

  async function logout() {
    if(!mayLeave(guards))return;
    setLeaving(true);
    setLogoutError("");
    try {
      await storefrontAuth.logout();
      guards.clear();
      sessionStorage.removeItem("commerce_access");
      location.replace("/admin-login");
    } catch {
      setLeaving(false);
      setLogoutError("خروج انجام نشد. دوباره تلاش کنید.");
    }
  }

  return (
    <div className="admin-shell work-panel">
      {menuOpen && <button className="admin-backdrop" aria-label="بستن فهرست" onClick={() => setMenuOpen(false)} />}
      <aside id="admin-sidebar" className={menuOpen ? "admin-sidebar is-open" : "admin-sidebar"} aria-label="ناوبری مدیریت">
        <div className="admin-brand">
          <Link href="/admin" onNavigate={guard}><span className="admin-brand-mark" aria-hidden="true"><Store size={22}/></span><span>{storeName}<small>پنل مدیریت</small></span></Link>
          <button className="admin-close" aria-label="بستن فهرست" onClick={() => setMenuOpen(false)}><X size={20} /></button>
        </div>
        <nav aria-label="بخش‌های پنل مدیریت">
          {groups.filter(group => available.some(item => group.keys.includes(item.key))).map(group => <div className="admin-nav-group" key={group.label}>
            <p>{group.label}</p>
            {group.keys.map(key => available.find(item => item.key === key)).filter(item => item !== undefined).map(({ href, label, icon: Icon }) =>
              <Link key={href} href={href} className={activeHref === href ? "active" : undefined}
                aria-current={activeHref === href ? "page" : undefined} onNavigate={guard}>
                <Icon size={17} aria-hidden="true"/><span>{label}</span>
              </Link>)}
          </div>)}
        </nav>
        {storefrontHref && <Link className="admin-store-link" href={storefrontHref} target="_blank" rel="noopener noreferrer"><ArrowUpLeft size={17} aria-hidden="true" /> مشاهده فروشگاه</Link>}
      </aside>
      <div className="admin-workspace" inert={menuOpen}>
        <header className="admin-topbar">
          <button className="admin-menu-button" aria-label="باز کردن فهرست مدیریت" aria-controls="admin-sidebar" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}><Menu size={21} /></button>
          <div className="admin-topbar-title"><span><span className="admin-store-title">{groupTitle}</span><ChevronLeft size={14} aria-hidden="true"/>{current.label}</span></div>
          <AdminTaskSearch permissions={permissions} guard={guard}/>
          <button className="admin-logout" type="button" disabled={leaving} onClick={() => void logout()}><LogOut size={16} aria-hidden="true"/>{leaving ? "در حال خروج…" : "خروج"}</button>
        </header>
        <main id="main" className="admin-main">
          {logoutError && <p role="alert">{logoutError}</p>}
          {pathname !== "/admin" && pathname !== "/admin/products" && (pathname !== "/admin/orders" || !permitted.includes("orders")) &&
            <div className="admin-page-heading"><div><h1>{current.label}</h1></div></div>}
          <div className="admin-page-content"><NavigationGuards.Provider value={guards}><PermissionContext.Provider value={permissions}><StorefrontContext.Provider value={storefrontHref}><AdminDraftProvider permissions={permissions}>
            {available.some(item => item.key === route.key) ? children :
             <div className="content-admin-card"><p>این بخش در دسترسی حساب شما نیست.</p>{available[0] && <Link href={available[0].href}>ورود به {available[0].label}</Link>}</div>}
          </AdminDraftProvider></StorefrontContext.Provider></PermissionContext.Provider></NavigationGuards.Provider></div>
        </main>
      </div>
    </div>
  );
}
