import { notFound } from "next/navigation";
import { AdminClient } from "@/components/admin-client";
import { AdminOrders } from "@/components/admin-orders";
import { AdminInventory } from "@/components/admin-inventory";
import { AdminPromotions } from "@/components/admin-promotions";
import { AdminReturns } from "@/components/admin-returns";
import { AdminReviews } from "@/components/admin-reviews";
import { AdminContent } from "@/components/admin-content";
import { AdminAccess } from "@/components/admin-access";
import { AdminImports } from "@/components/admin-imports";
import { AdminIntegrations } from "@/components/admin-integrations";

const sections = {
  orders: { title: "سفارش‌ها", component: AdminOrders },
  inventory: { title: "موجودی", component: AdminInventory },
  promotions: { title: "تخفیف‌ها", component: AdminPromotions },
  returns: { title: "مرجوعی‌ها", component: AdminReturns },
  reviews: { title: "نقد و امتیاز", component: AdminReviews },
  products: { title: "محصولات", component: AdminClient },
  content: { title: "مدیریت محتوا", component: AdminContent },
  access: { title: "کاربران و دسترسی", component: AdminAccess },
  imports: { title: "ایمپورت داده", component: AdminImports },
  settings: { title: "تنظیمات سرویس‌ها", component: AdminIntegrations },
} as const;

export function generateStaticParams() {
  return Object.keys(sections).map((section) => ({ section }));
}

export async function generateMetadata({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  return { title: section in sections ? sections[section as keyof typeof sections].title : "مدیریت", robots: { index: false, follow: false } };
}

export default async function AdminSectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!(section in sections)) notFound();
  const Component = sections[section as keyof typeof sections].component;
  return <Component />;
}
