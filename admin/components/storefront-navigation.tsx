"use client";

import {useGuardedNavigation,useNavigationGuard} from "./admin-navigation-guard";
import type {StorefrontFeatures} from "./use-storefront-features";
import Link from "next/link";
import {useAdminPermissions} from "./admin-shell";

const areas = [
  ["theme", "تصاویر و متن قالب", "/admin/theme-content"],
  ["pages", "صفحات ثابت", "/admin/content?area=pages"],
  ["rows", "مجموعه‌های محصول", "/admin/content?area=rows"],
  ["redirects", "انتقال نشانی‌ها", "/admin/content?area=redirects"],
  ["showcase", "اسلایدهای مستقل", "/admin/content?area=showcase"],
  ["images", "لوگو و اینماد", "/admin/store?area=images"],
  ["menu", "منو و تماس", "/admin/store?area=menu"],
  ["announcement", "اطلاعیه", "/admin/store?area=announcement"],
] as const;

function inactive(id:string,features:StorefrontFeatures){
  return (id==="rows"||id==="showcase"||id==="menu"||id==="announcement")&&features[id]===false;
}

export function StorefrontSettingsLinks({features}:{features:StorefrontFeatures}){
  const guard=useGuardedNavigation();
  return <nav aria-label="تنظیمات مرتبط">
    {areas.filter(([id,,href])=>href.startsWith("/admin/store?")&&!inactive(id,features))
      .map(([id,label,href])=><Link key={id} href={href} prefetch={false} onNavigate={guard}>{label}</Link>)}
    <Link href="/admin/settings" prefetch={false} onNavigate={guard}>پرداخت و پیامک</Link>
  </nav>;
}

export function StorefrontNavigation({active,features,dirty=false,busy=false}:{
  active:string; features:StorefrontFeatures; dirty?:boolean; busy?:boolean;
}) {
  useNavigationGuard(dirty,busy);
  const guard=useGuardedNavigation();
  const permissions=useAdminPermissions();
  const secondary = [];
  const archived=inactive(active,features);
  const primary = [];
  if(permissions.includes("settings.read")&&!permissions.includes("content.read")){
    primary.push(<Link key="store" href="/admin/store" prefetch={false} onNavigate={guard}>مشخصات و ارسال</Link>);
  }
  for(const [id,label,href] of areas){
      if(!permissions.includes(href.startsWith("/admin/store?") ? "settings.read" : "content.read"))continue;
      const hidden=inactive(id,features);
      const link=id===active ? <span key={id} aria-current="page">{label}</span> : <Link key={id} href={href} prefetch={false} onNavigate={guard}>{label}</Link>;
      if(hidden)secondary.push(link);
      else primary.push(link);
  }
  return <nav aria-label="ویرایش فروشگاه">
    <div className="storefront-tasks">{primary}</div>
    {secondary.length>0 && <details className="storefront-secondary" open={archived}>
      <summary>بخش‌های غیرفعال در قالب فعلی</summary>
      <p>{archived?"قالب فعلی این بخش را نمایش نمی‌دهد. تغییرات فقط برای قالب‌هایی ذخیره می‌شوند که از این بخش استفاده می‌کنند.":"اطلاعات این بخش‌ها محفوظ است. ویرایش آن‌ها ظاهر قالب فعلی را تغییر نمی‌دهد."}</p>
      <div className="storefront-tasks">{secondary}</div>
    </details>}
  </nav>;
}
